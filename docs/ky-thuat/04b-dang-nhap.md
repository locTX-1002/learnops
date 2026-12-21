# 04b – Đăng nhập bằng email và mật khẩu: kỹ thuật dùng

Phiếu: `docs/quy-trinh/phieu/4b-dang-nhap.md` · PR: (chờ mở) · Spec: `docs/api/xac-thuc/dang-nhap.md`

Tài liệu này dành cho người đang học: đọc xong bạn trả lời được code làm gì, vì sao làm vậy, đánh đổi ra sao và nếu bỏ bớt một lớp phòng thủ thì hỏng ở đâu.

## 1. Bài toán
Endpoint `POST /api/auth/login` nhận email + mật khẩu từ BFF, xác minh đúng người rồi tạo phiên mới qua `SessionService.CreateAsync` (phiếu 4a).
Điểm khó nằm ở 4 chỗ: (1) kẻ xấu dò mật khẩu bằng nhiều request song song hoặc nhiều địa chỉ IPv6, (2) không được khóa nhầm cả tài khoản thật hay làm lộ email nào đã đăng ký qua nội dung/thời gian phản hồi, (3) dịch vụ chống bot Turnstile bên ngoài có thể chậm hoặc lỗi, và (4) không được lưu mật khẩu dạng dễ dò hay ghi thông tin nhạy cảm vào log.

## 2. Các kỹ thuật dùng

### 2.1 `PasswordHasher<User>` (PBKDF2, salt ngẫu nhiên, số vòng lặp) và tự động rehash
- **Là gì:** Thay vì băm mật khẩu một lần bằng SHA-256 (máy hiện đại thử hàng tỷ phép mỗi giây), `PasswordHasher<User>` mặc định của ASP.NET Core Identity (định dạng `IdentityV3`) dùng **PBKDF2-HMAC-SHA512** kèm **salt ngẫu nhiên 128 bit** cho từng mật khẩu và lặp **100.000 vòng** (trên .NET 7+/10; bản cũ hơn dùng HMAC-SHA256 và ít vòng hơn). Salt làm hai người đặt cùng mật khẩu vẫn có chuỗi băm khác nhau, còn số vòng lặp cố ý làm mỗi lần kiểm tốn vài chục mili-giây để cản dò mật khẩu khi lộ DB. Khi tiêu chuẩn tăng (hoặc gặp hash cũ kiểu `IdentityV2`), `VerifyHashedPassword` trả `SuccessRehashNeeded` để app băm lại ngay lúc người dùng đăng nhập đúng — gọi là **rehash**.
- **Rehash có điều kiện (CAS — compare-and-swap):** Lệnh `ExecuteUpdateAsync` luôn kèm điều kiện `u.PasswordHash == user.PasswordHash`. Vì sao? Giữa lúc đọc `user` và lúc chạy `UPDATE`, nếu một request khác (đổi/đặt lại mật khẩu ở phiếu 4d/4e, hoặc gỡ mật khẩu sang chỉ OAuth) vừa ghi hash mới vào DB, câu `UPDATE` không có điều kiện CAS sẽ ghi đè hash của mật khẩu **cũ** lên mật khẩu **mới**. Nhờ so khớp giá trị hash lúc đọc, nếu DB đã đổi thì câu `UPDATE` khớp 0 dòng và giữ nguyên mật khẩu mới.
- **Dùng ở đâu trong code:**
  - Đăng ký `IPasswordHasher<User>` mặc định: `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:15`
  - Kiểm mật khẩu và nhánh tự động rehash có điều kiện CAS bằng `ExecuteUpdateAsync`: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:74-88` (điều kiện CAS tại dòng `85-87`)
- **Vì sao chọn:** Đáp ứng **BR-01**, **ADR-0003** (dùng `PasswordHasher` có sẵn của `Microsoft.Extensions.Identity.Core`, không cần thêm package mới hay bảng `AspNet*`). Rehash tự động giúp nâng cấp bảo mật mật khẩu cũ mà không ép người dùng đổi mật khẩu.
- **Đánh đổi:** Tốn CPU hơn so với SHA-256 trần — đó chính là mục đích bảo vệ; vì vậy giới hạn IP 20 lần/phút (mục 2.5) phải chạy *trước* và giới hạn mật khẩu tối đa 128 ký tự (`LoginEndpoints.cs:11`) để tránh DoS CPU (STRIDE D3).
- **Phương án đã loại:** SHA-256 trần (lộ DB là dò từ điển/rainbow table cực nhanh); thêm package Argon2 ngoài (trái nguyên tắc không thêm package của phiếu).

### 2.2 Băm mật khẩu giả (dummy hash) chống lộ email qua thời gian phản hồi
- **Là gì:** Nếu email không tồn tại mà API trả 401 ngay sau 2 ms, còn email có tồn tại phải chạy PBKDF2 mất ~50 ms rồi mới trả 401, kẻ tấn công chỉ cần bấm giờ là biết email nào đã đăng ký. Cách chặn là lúc khởi động API tạo sẵn một **hash giả** (băm một chuỗi ngẫu nhiên bằng đúng `IPasswordHasher<User>` thật); khi không tìm thấy tài khoản hoặc tài khoản chưa có `password_hash` (tài khoản chỉ dùng OAuth ở đợt 2), API vẫn gọi `VerifyHashedPassword` trên hash giả rồi luôn coi là sai.
- **Dùng ở đâu trong code:**
  - Tính hash giả đúng 1 lần khi khởi động (singleton): `apps/api/src/LearnOps.Api/Modules/Accounts/Login/DummyPasswordHash` tại `LoginService.cs:13-28`, đăng ký tại `AccountsSetup.cs:16`
  - Gọi băm giả khi `user?.PasswordHash is null`: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:66-72`
- **Vì sao chọn:** Đáp ứng **STRIDE I2**, **NFR-02**, **TC-132**, **TC-160** (kết hợp với việc trả cùng mã lỗi, cùng `title`/`detail`, cùng tập trường JSON và vẫn ghi `login_lockouts` cho email chưa tồn tại).
- **Đánh đổi:** Tốn thêm 1 lần tính PBKDF2 cho mỗi request sai email không tồn tại; chấp nhận được vì đã có rate limiter 20 lần/phút mỗi IP chặn trước.
- **Phương án đã loại:** Bỏ qua bước băm khi `user == null` (lộ email qua độ trễ mạng/thời gian xử lý); `Task.Delay` cố định (dễ lệch so với tốc độ CPU thực tế).

### 2.3 Khóa theo cặp email + IP thay vì khóa cả tài khoản
- **Là gì:** Thay vì sai 5 lần là khóa hẳn tài khoản (người dùng thật ở máy/mạng khác cũng bị văng ra), LearnOps lưu bộ đếm trong bảng `login_lockouts` theo khóa chính `(email, ip)`. Sai 5 lần liên tiếp thì lần 6 trả `423 locked` trong 15 phút (kể cả gõ đúng mật khẩu); hết 15 phút bộ đếm về 0. Email chưa có tài khoản vẫn tạo dòng và bị khóa giống hệt.
- **Dùng ở đâu trong code:**
  - Kiểm trạng thái khóa và tính `retryAfterSeconds` làm tròn lên: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs:25-54`
  - Xóa bộ đếm khi đăng nhập đúng: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs:90-96`
  - Gọi kiểm khóa trước khi kiểm Turnstile/mật khẩu: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:47-51`
- **Vì sao chọn:** Đáp ứng **FR-01**, **TC-03a/b/c**, **TC-132**, **STRIDE D2**: kẻ xấu biết email của bạn không thể cố tình gõ sai 5 lần để khóa tài khoản bạn ở nơi khác.
- **Đánh đổi:** Kẻ tấn công có hàng trăm IP khác nhau vẫn thử dò được một tài khoản (rủi ro đã được Lộc chấp nhận trong `docs/bao-mat/stride-dang-nhap.md`). Bù lại có Turnstile sau 3 lần sai, gộp IPv6 `/64` và kiểm mật khẩu lộ (HIBP) khi đặt mật khẩu.
- **Phương án đã loại:** Khóa theo `user_id` của ASP.NET Core Identity (bị tấn công khóa tài khoản nạn nhân, và không khóa được email chưa tồn tại nên lộ email).

### 2.4 UPSERT nguyên tử `ON CONFLICT ... RETURNING` và đánh đổi kiểm-rồi-làm
- **Là gì:** Nếu code đọc dòng `login_lockouts` lên RAM (`SELECT`), cộng `failed_count += 1` rồi `SaveChanges`, khi 10 request sai chạy song song: chúng cùng thấy chưa có dòng nên cùng `INSERT` (nổ lỗi trùng khóa chính), hoặc cùng thấy `failed_count = 1` nên cùng ghi `2` (mất 8 lần đếm). **UPSERT nguyên tử** gói kiểm tra hết hạn khóa, tăng bộ đếm, đặt `locked_until` ở mốc 5 và trả lại số đếm mới vào **đúng một câu SQL** `INSERT ... ON CONFLICT (email, ip) DO UPDATE ... RETURNING` để PostgreSQL tự tuần tự hóa trên khóa chính `(email, ip)`.
- **Dùng ở đâu trong code:** `RecordFailureAsync` tại `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs:60-88` (dùng `SqlQuery<int>` có tham số hóa, gọi `.ToListAsync()`).
- **Vì sao chọn:** Đảm bảo không mất lần đếm khi request sai chạy song song. Trong nhánh `DO UPDATE`, `locked_until` đã hết hạn thì đếm lại từ 1; đang khóa thì giữ nguyên `locked_until` gốc (không đẩy hạn khóa quá 15 phút vì đợt request song song); vừa chạm 5 thì đặt `locked_until = now + 15 phút`.
- **Đánh đổi (kiểm-rồi-làm / check-then-act):** Bước `GetStateAsync` (dòng `LoginService.cs:47`) và bước `RecordFailureAsync` (dòng `70`, `77`) là hai câu lệnh tách rời. Nếu 10 request sai xuất phát cùng mili-giây khi bộ đếm đang là 0, cả 10 có thể cùng vượt qua bước kiểm khóa rồi mới lần lượt chạy vào `UPSERT` (chấp nhận cả 10 cùng trả 401 và `failed_count = 10`). Với tải `< 1 QPS` và rate limiter 20 lần/phút chặn trần, đánh đổi này chấp nhận được và giúp tránh giữ khóa DB trong lúc chạy PBKDF2 hay gọi Turnstile qua mạng.
- **Phương án đã loại:** Load entity rồi `SaveChanges` (đã thử ngược thấy lỗi PK và mất lần đếm: kỳ vọng 10, thực tế 1); giữ `SELECT ... FOR UPDATE` xuyên suốt khi gọi PBKDF2 + HTTP Turnstile (giữ kết nối DB quá lâu).

### 2.5 Rate limiter fixed window theo IP (trong RAM)
- **Là gì:** **Fixed window** chia thời gian thành từng ô cố định 1 phút (ví dụ 10:00–10:01) và cho mỗi IP tối đa 20 request trong ô đó; tới request thứ 21 thì trả `429 rate_limited` kèm header `Retry-After` và trường `retryAfterSeconds`. Bộ đếm chặn ngay từ middleware, trước khi chạm DB hay chạy băm mật khẩu (đếm cả request sai dạng 400).
- **Dùng ở đâu trong code:**
  - Policy `login-ip` (20 lần/phút, bỏ qua limiter khi thiếu IP để endpoint trả 500): `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:14-48`
  - Gắn `retryAfterSeconds` và header `Retry-After` trong `OnRejected`: `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:51-62`
  - Gắn vào endpoint đăng nhập: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginEndpoints.cs:59`
- **Vì sao chọn:** Đáp ứng **BR-40**, **BR-47**, **TC-107** bằng `RateLimiter` có sẵn trong ASP.NET Core, không cần thêm Redis (giữ ngân sách 0 đồng).
- **Đánh đổi:**
  - *So với sliding window:* fixed window đơn giản và tốn ít RAM hơn, nhưng ở ranh giới phút (ví dụ 10:00:59 gửi 20 lần rồi 10:01:01 gửi 20 lần) kẻ xấu có thể dồn tới 40 request trong ~2 giây. Chấp nhận vì còn khóa email + IP trong DB.
  - *Bộ đếm trong RAM (BR-47):* API khởi động lại hoặc ngủ dậy trên Render (15 phút không request) thì bộ đếm về 0; chỉ đúng khi chạy tối đa 1 bản API (đợt 1). Khóa đăng nhập và hạn mức email nằm trong DB nên không bị mất.
- **Phương án đã loại:** Redis (phát sinh chi phí/vận hành trái ADR-0001); bảng đếm trong Postgres cho mọi request đăng nhập (ghi DB quá nhiều cho request rác).

### 2.6 Gộp địa chỉ IPv6 theo dải `/64`
- **Là gì:** Một máy dùng IPv6 thường được nhà mạng cấp cả dải `/64` (gồm 2⁶⁴ địa chỉ). Nếu tính từng địa chỉ riêng lẻ, kẻ xấu chỉ cần đổi 64 bit cuối (`::1`, `::2`, `::3`...) là né sạch cả khóa 5 lần lẫn rate limiter 20 lần/phút. Hàm `ClientIp.ToLimitKey` đưa IPv4-mapped (`::ffff:a.b.c.d`) về IPv4; với IPv6 thì giữ nguyên 64 bit đầu và xóa 64 bit cuối về `0` (ví dụ `2001:db8:1:1::10` và `2001:db8:1:1::99` đều thành `2001:db8:1:1::`).
- **Dùng ở đâu trong code:**
  - Hàm chuẩn hóa: `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs:9-29`
  - Dùng cho rate limiter: `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:42`
  - Dùng cho `login_lockouts.ip`: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs:28`, `63`, `92`
  - Riêng `sessions.ip` vẫn truyền `clientIp` đầy đủ vào `SessionService.CreateAsync`: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:91` (và `InternalKeyMiddleware.ParseIp` tại `InternalKeyMiddleware.cs:52-68` bỏ `ScopeId` của IPv6 để không lỗi khi ghi cột `inet`).
- **Vì sao chọn:** Đáp ứng **ADR-0004**, **BR-40**, **TC-110**.
- **Đánh đổi:** Nhiều thiết bị trong cùng một mạng gia đình IPv6 chia sẻ chung dải `/64` sẽ tính chung hạn mức 20 lần/phút (và nếu dùng chung email thì chung khóa 15 phút) — hiếm gây ảnh hưởng ở quy mô ≤ 50 tài khoản.
- **Phương án đã loại:** Dùng nguyên địa chỉ IPv6 128 bit (dễ bị né bằng cách đổi suffix ngẫu nhiên).

### 2.7 Turnstile kiểm từ lần sai thứ 3 và fail open khi dịch vụ ngoài lỗi
- **Là gì:** Khi một cặp email + IP đã sai liên tiếp từ 3 lần trở lên, lần đăng nhập tiếp theo bắt buộc phải có token Cloudflare Turnstile hợp lệ. API gửi `secret`, `response`, `remoteip` sang Cloudflare với timeout 3 giây. Kết quả có 3 trạng thái: `Passed`, `Failed` (trả `403 turnstile_required`, **không** tăng bộ đếm, **không** kiểm mật khẩu) và `Unavailable` (lỗi mạng, `IOException` khi đọc stream, quá 3 giây, HTTP khác đúng mã 200, JSON hỏng hoặc thiếu `success` kiểu boolean → **cho qua** và ghi log cảnh báo).
- **Phân loại `error-codes` khi HTTP 200 kèm `success: false`:** Cloudflare không luôn dùng HTTP 5xx khi gặp sự cố nội bộ hoặc cấu hình sai, mà có thể trả HTTP 200 kèm mảng `error-codes`. Hàm `ClassifyFailure` tách 3 nhóm (không ghi secret/token/IP vào log):
  - `missing-input-secret` hoặc `invalid-input-secret` → lỗi cấu hình khóa bí mật → trả `Unavailable` (cho qua) và ghi **`LogError`** để người vận hành phát hiện ngay.
  - `internal-error` → lỗi phía Cloudflare → trả `Unavailable` (fail open theo BR-46) và ghi **`LogWarning`**.
  - Các mã còn lại (`invalid-input-response`, `timeout-or-duplicate`, ...) hoặc không có `error-codes` → trả `Failed` (`403 turnstile_required`).
- **Dùng ở đâu trong code:**
  - Contract ở module `Platform` (để `Accounts` chỉ gọi qua `Contracts`, giữ ranh giới ADR-0001): `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/ITurnstileVerifier.cs:1-16`
  - Cài đặt gọi HTTP + timeout 3 giây + giới hạn token 2048 + `IOException` + chỉ nhận HTTP 200 + phân loại `error-codes`: `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileVerifier.cs:17-126` (riêng `ClassifyFailure` tại `86-126`)
  - Kiểm secret lúc khởi động: `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileOptions.cs:10`, `14-17` và `PlatformSetup.cs:40-43`, `57-61`
  - Bỏ qua kiểm khi `failed_count < 3`, chặn 403 khi `Failed` mà không tăng bộ đếm: `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:53-60`
- **Vì sao chọn fail open (BR-46, STRIDE D4):** Mục tiêu chính của LearnOps là đừng để sự cố của Cloudflare khóa cứng người dùng thật khỏi ứng dụng. Ngay cả khi Turnstile ngừng hoạt động, hai lớp phòng thủ nội tại là **rate limit 20 lần/phút/IP** và **khóa 5 lần/15 phút trong DB** vẫn hoạt động độc lập. Token rỗng/thiếu hoặc dài hơn `2048` ký tự bị trả `Failed` ngay mà không tốn cuộc gọi mạng (`TurnstileVerifier.cs:20-23`).
- **Đánh đổi:** Nếu kẻ xấu bằng cách nào đó gây lỗi mạng giữa API và Cloudflare thì bỏ qua được lớp CAPTCHA; chấp nhận vì vẫn còn giới hạn IP và khóa 5 lần.
- **Phương án đã loại:** Fail closed (Cloudflare chập chờn là không ai đăng nhập được); để trình duyệt tự kiểm rồi báo kết quả về API (giả mạo được).

### 2.8 Thiếu IP thật → trả 500, không dùng IP giả
- **Là gì:** `InternalKeyMiddleware` đã xóa `X-Forwarded-For` và đặt `RemoteIpAddress` từ `X-LearnOps-Client-IP` sau khi xác thực khóa nội bộ. Nếu BFF gửi thiếu hoặc IP hỏng, `RemoteIpAddress` là `null`. Endpoint đăng nhập trả ngay `500 internal_error` kèm log cảnh báo, không đọc DB và không đặt khóa.
- **Dùng ở đâu trong code:** `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:37-40` (bỏ qua limiter cho IP null) và `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginEndpoints.cs:23-29`.
- **Vì sao chọn:** Nếu dùng IP của BFF hoặc IP giả kiểu `0.0.0.0`, mọi người dùng sẽ chung một khóa và một người gõ sai 5 lần là khóa cả hệ thống.

## 3. Các kỹ thuật kết hợp với nhau thế nào

```mermaid
sequenceDiagram
  autonumber
  participant F as BFF
  participant R as RateLimiter (login-ip)
  participant E as LoginEndpoints
  participant S as LoginService
  participant L as LoginLockoutService
  participant T as TurnstileVerifier
  participant D as PostgreSQL

  F->>R: POST /api/auth/login (đã qua InternalKeyMiddleware)
  Note over R: Chuẩn hóa IPv6 /64 (2.6) · 20/phút/IP (2.5)
  alt Quá 20 lần/phút
    R-->>F: 429 rate_limited + Retry-After + retryAfterSeconds
  else Còn lượt (hoặc thiếu IP)
    R->>E: Chuyển vào endpoint
    alt Thiếu IP thật (2.8)
      E-->>F: 500 internal_error + log cảnh báo
    else Dữ liệu sai dạng (email/password)
      E-->>F: 400 validation_failed (không chạm DB, không tăng đếm)
    else Hợp lệ
      E->>S: LoginAsync(...)
      S->>L: GetStateAsync (email citext, IP /64)
      L->>D: SELECT login_lockouts
      alt Đang khóa (locked_until > now)
        S-->>F: 423 locked + retryAfterSeconds
      else Chưa khóa (hết 15p coi như 0)
        opt failed_count >= 3
          S->>T: VerifyAsync (timeout 3s — 2.7)
          alt Failed (thiếu/sai token)
            S-->>F: 403 turnstile_required (không tăng đếm)
          else Unavailable
            Note over T: Ghi log cảnh báo, tạm cho qua (fail open)
          end
        end
        S->>D: SELECT users WHERE email = @email
        alt Không có user hoặc password_hash null
          Note over S: VerifyHashedPassword với hash giả (2.2)
          S->>L: RecordFailureAsync (UPSERT nguyên tử — 2.4)
          S-->>F: 401 invalid_credentials (+ turnstileRequired nếu >= 3)
        else Có password_hash
          Note over S: VerifyHashedPassword (PBKDF2 — 2.1)
          alt Sai mật khẩu
            S->>L: RecordFailureAsync (UPSERT nguyên tử — 2.4)
            S-->>F: 401 invalid_credentials (+ turnstileRequired nếu >= 3)
          else Đúng mật khẩu
            opt SuccessRehashNeeded
              S->>D: UPDATE users SET password_hash = @newHash
            end
            S->>L: ResetAsync (DELETE dòng khóa)
            S->>D: SessionService.CreateAsync (lưu IP đầy đủ)
            S-->>F: 200 + token + thông tin user
          end
        end
      end
    end
  end
```

Thiếu một mắt xích là các lớp kia suy yếu rõ rệt:
- Có PBKDF2 nhưng **không có rate limit** → bot dội request sai song song làm nghẽn CPU (DoS).
- Có rate limit nhưng **không gộp `/64`** → IPv6 đổi suffix mỗi request là vượt cả rate limit lẫn khóa 5 lần.
- Có khóa 5 lần nhưng **không dùng UPSERT nguyên tử** → request song song đè nhau làm mất lần đếm, thử được quá 5 lần.
- Có `401` giống hệt nhau nhưng **bỏ băm giả** → đo thời gian phản hồi vẫn dò được email tồn tại.
- Có Turnstile nhưng **lỗi là chặn (fail closed)** → Cloudflare sự cố làm cả app tê liệt.

## 4. Đi theo code
Đọc theo thứ tự sau để nắm luồng từ ngoài vào trong:
1. `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs`: hàm chuẩn hóa IPv4/IPv6 `/64` dùng chung.
2. `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs`: policy `login-ip` và `OnRejected` trả `retryAfterSeconds`.
3. `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs` & `ApiProblemWriter.cs`: thêm mã lỗi `invalid_credentials`, `turnstile_required`, `locked` và 2 trường mở rộng `turnstileRequired`, `retryAfterSeconds`.
4. `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/ITurnstileVerifier.cs`: contract giữa các module.
5. `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileOptions.cs` & `TurnstileVerifier.cs`: kiểm secret khi khởi động và gọi Cloudflare siteverify.
6. `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs`: đọc trạng thái khóa, UPSERT nguyên tử, xóa khóa.
7. `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs`: `DummyPasswordHash` và toàn bộ luồng nghiệp vụ đăng nhập.
8. `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginModels.cs` & `LoginEndpoints.cs`: kiểm dữ liệu vào, map lỗi sang Problem Details.
9. `apps/api/tests/LearnOps.Api.Tests/LoginTests.cs`, `TurnstileVerifierTests.cs`, `ClientIpTests.cs`: các bài test tương ứng từng quy tắc.

## 5. Lỗi hay gặp

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Đặt sai ngưỡng khóa (vd: 6 thay vì 5) | Sai 5 lần rồi lần 6 gõ đúng mật khẩu vẫn vào được | `TC03a_b_c_Sai_5_lan_khoa_15_phut_IP_khac_vao_duoc_va_het_15_phut_mo_khoa` |
| Load entity rồi `SaveChanges` thay vì UPSERT nguyên tử | Request song song đụng khóa chính PK và mất lần đếm | `Muoi_request_sai_song_song_khong_mat_lan_dem` |
| Tăng bộ đếm sai khi trả `403 turnstile_required` | Người dùng quên tích Turnstile bị tự khóa oan | `TC133e_Sai_lan_3_can_Turnstile_va_lan_4_khong_token_tra_403_khong_tang_dem` |
| Bỏ qua băm giả khi email không tồn tại / chưa có mật khẩu | Lộ email tồn tại qua thời gian phản hồi | `TC160_Email_khong_ton_tai_va_tai_khoan_khong_co_mat_khau_van_goi_hasher_1_lan` |
| Không gộp IPv6 `/64` | Đổi 64 bit cuối là né được khóa 5 lần và giới hạn 20/phút | `TC110_Khoa_IPv6_gop_theo_dai_64`, `TC107_...`, `ClientIpTests` |
| Đặt sai hạn mức `login-ip` (vd: 25 thay vì 20) | Vượt giới hạn BR-40 | `TC107_Qua_20_lan_moi_phut_tu_mot_IP_tra_429_va_IPv6_cung_64_cung_bi_429` |
| Không xử lý timeout 3 giây ở Turnstile | Cloudflare treo làm treo luôn request đăng nhập | `Cham_hon_3_giay_tra_Unavailable_va_khong_cho_het_4_giay` |
| Dùng IP giả `0.0.0.0` khi thiếu `X-LearnOps-Client-IP` | Mọi người bị khóa chung với nhau | `Thieu_IP_tra_500_internal_error_va_khong_ghi_login_lockouts` |
| Ghi đè mật khẩu mới khi rehash đồng thời | Đăng nhập bằng mật khẩu cũ hoàn tất sau ghi đè hash mới | `Rehash_khong_ghi_de_khi_hash_trong_DB_da_doi_giua_luc_doc_va_rehash` |
| Bỏ sót `IOException` hoặc coi `internal-error` của Turnstile là `Failed` | Trả 500 hoặc 403 thay vì fail open theo BR-46 | `Loi_HttpIOException_tra_Unavailable_va_ghi_canh_bao`, `Success_false_internal_error_tra_Unavailable_va_ghi_canh_bao` |
| Ghi email, mật khẩu, token Turnstile, IP đầy đủ hoặc secret vào log | Lộ bí mật qua log (NFR-07) | `AssertLogsDoNotContain(...)` (kiểm email, mật khẩu, token, IP đầy đủ và `ApiFactory.TestTurnstileSecret`) trong `LoginTests.cs` và `AssertLogsClean(...)` trong `TurnstileVerifierTests.cs` |

## 6. Câu hỏi tự kiểm

1. **Vì sao không dùng SHA-256 trần để lưu mật khẩu mà phải dùng `PasswordHasher<User>` (PBKDF2 có salt và nhiều vòng lặp)?**
   <details><summary>Đáp án</summary>
   SHA-256 được thiết kế để cực nhanh nên khi lộ DB, kẻ xấu có thể thử hàng tỷ mật khẩu mỗi giây và đối chiếu bảng băm dựng sẵn (rainbow table). PBKDF2 thêm salt ngẫu nhiên (chặn rainbow table, hai người trùng mật khẩu vẫn khác hash) và lặp nhiều vòng (cố ý làm chậm mỗi lần kiểm để cản dò brute-force).
   </details>

2. **Chuyện gì xảy ra nếu `LoginService` bỏ qua bước băm giả khi không tìm thấy user theo email?**
   <details><summary>Đáp án</summary>
   Dù thông báo trả về giống hệt nhau, email không có tài khoản sẽ phản hồi nhanh hơn hẳn (không chạy PBKDF2) so với email có tài khoản. Kẻ xấu đo thời gian phản hồi nhiều lần là phân biệt được email nào đã đăng ký (lỗ hổng STRIDE I2).
   </details>

3. **Vì sao ta khóa theo cặp `(email, ip)` thay vì khóa thẳng cột `locked_until` trên bảng `users`?**
   <details><summary>Đáp án</summary>
   Hai lý do: (1) nếu khóa cả tài khoản, bất kỳ ai biết email của bạn cũng có thể gõ sai 5 lần để chặn bạn đăng nhập (DoS tài khoản); (2) nếu chỉ khóa được tài khoản có thật trong `users` thì email chưa có tài khoản sẽ không bị khóa và bị lộ sự tồn tại.
   </details>

4. **Vì sao `LoginLockoutService.RecordFailureAsync` dùng `INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING` thay vì đọc lên rồi `SaveChanges`?**
   <details><summary>Đáp án</summary>
   Vì khi nhiều request sai chạy song song, `SELECT` rồi `INSERT`/`UPDATE` tách rời sẽ gây lỗi trùng khóa chính hoặc mất lần đếm (race condition). Câu UPSERT một lần ép PostgreSQL tuần tự hóa cập nhật trên cùng khóa `(email, ip)` và trả về đúng giá trị mới.
   </details>

5. **Tại sao Turnstile được cấu hình fail open (trả `Unavailable` thì cho qua) thay vì fail closed?**
   <details><summary>Đáp án</summary>
   Để sự cố mạng hoặc chậm phía Cloudflare không khóa cứng người dùng thật khỏi ứng dụng. Trong thời gian đó hai lớp bảo vệ nội tại (rate limit 20 lần/phút/IP và khóa 5 lần/15 phút) vẫn hoạt động độc lập.
   </details>

6. **Vì sao phải gộp địa chỉ IPv6 theo dải `/64` cho cả rate limit lẫn `login_lockouts`, nhưng vẫn lưu IP đầy đủ ở `sessions.ip`?**
   <details><summary>Đáp án</summary>
   Một máy/mạng IPv6 dễ đổi 64 bit cuối nên phải gộp `/64` mới chặn được né khóa/rate limit. Còn `sessions.ip` là dữ liệu lịch sử/kiểm toán thiết bị nên cần giữ địa chỉ đầy đủ.
   </details>

7. **(Phỏng vấn) Nếu tải tăng 100 lần và API phải chạy 3 bản song song sau load balancer, phần nào của `POST /api/auth/login` sẽ sai đầu tiên và bạn sửa thế nào?**
   <details><summary>Đáp án</summary>
   Bộ đếm rate limit `login-ip` nằm trong RAM của từng tiến trình (BR-47) sẽ sai đầu tiên: 3 bản × 20 lần/phút = kẻ xấu thử được tới 60 lần/phút nếu load balancer xoay vòng. Cách sửa là chuyển kho đếm sang nơi dùng chung (ví dụ Redis hoặc bảng Postgres có `UPSERT` cửa sổ thời gian — phù hợp quy mô), còn khóa 5 lần trong `login_lockouts` và UPSERT nguyên tử vốn đã ở Postgres nên vẫn đúng. Với tải cao hơn nữa cũng nên tách giới hạn CPU/hàng đợi và đo p95 bước PBKDF2.
   </details>

## 7. Tài liệu tham khảo
- [Microsoft Learn – Hash passwords in ASP.NET Core (`PasswordHasher<TUser>`)](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/password-hashing)
- [Microsoft Learn – Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [PostgreSQL Documentation – `INSERT ... ON CONFLICT ... RETURNING`](https://www.postgresql.org/docs/current/sql-insert.html)
- [Cloudflare Docs – Turnstile Server-side validation (`siteverify`)](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- Tài liệu nội bộ: `docs/api/xac-thuc/dang-nhap.md`, `docs/adr/0003-dang-nhap-bff.md`, `docs/adr/0004-truyen-ip-that.md`, `docs/bao-mat/stride-dang-nhap.md`, `docs/srs.md` (FR-01, BR-01, BR-02, BR-40, BR-46, BR-47).
