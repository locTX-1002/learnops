# 04b – Đăng nhập bằng email và mật khẩu

Phiếu: `docs/quy-trinh/phieu/4b-dang-nhap.md` · PR: (nhánh `feat/api-login`, chưa gộp) · Spec: `docs/api/xac-thuc/dang-nhap.md` · Đọc trước: [bản đồ học](README.md)

Tài liệu này giải thích cách API `POST /api/auth/login` kiểm tra người dùng, chống dò mật khẩu, chống lộ email và tạo phiên mới bằng dịch vụ của [phiếu 4a](04a-phien-va-token.md). Đọc xong bạn sẽ trả lời được luồng đi từng bước, file nào làm việc gì, vì sao chọn từng kỹ thuật và các lỗi thật đã gặp khi review/test phiếu 4b.

## 0. Tóm tắt trong 3 dòng
`POST /api/auth/login` kiểm lần lượt: giới hạn IP (20 lần/phút) → dữ liệu đầu vào → khóa email + IP → Turnstile (nếu đã sai từ 3 lần) → mật khẩu (kèm băm giả nếu không thấy email), đúng thì xóa khóa và tạo phiên trong cùng transaction.
Kỹ thuật chính gồm `PasswordHasher<User>` (PBKDF2 kèm rehash có điều kiện CAS), băm giả, khóa theo `(email, ip)` với UPSERT nguyên tử `ON CONFLICT ... RETURNING`, rate limiter fixed window trong RAM, gộp IPv6 `/64` và Turnstile fail open.
Điều quan trọng nhất cần nhớ: mọi lớp phòng thủ nối tiếp nhau để kẻ xấu không dò được mật khẩu, không khóa oan tài khoản của người khác và không làm tê liệt app khi Cloudflare gặp sự cố.

## 1. Chức năng này làm gì (nghiệp vụ)
Khách nhập email và mật khẩu trên trình duyệt; BFF chuyển tới `POST /api/auth/login` kèm khóa nội bộ và IP thật của khách. API chỉ trả token cho BFF (không bao giờ trả thẳng cho trình duyệt).

**Ví dụ cụ thể từ đầu tới cuối:**
1. **10:00:00:** Lộc đăng nhập từ IP `203.0.113.5` bằng `  LOC@EXAMPLE.COM  ` (sai chữ hoa và dư khoảng trắng). API cắt khoảng trắng hai đầu, so không phân biệt hoa thường nhờ cột `citext` của Postgres (BR-02). Giả sử Lộc gõ sai mật khẩu lần 1 và lần 2: API ghi nhận sai vào bảng `login_lockouts` theo cặp `(loc@example.com, 203.0.113.5)` và trả `401 invalid_credentials`.
2. **10:00:10 (sai lần 3):** Lộc vẫn gõ sai. Bộ đếm thành `3`. API trả `401 invalid_credentials` kèm `turnstileRequired: true` để BFF hiện ô xác nhận chống bot Cloudflare Turnstile.
3. **10:00:20 (lần 4 thiếu token):** Giả sử bot hoặc Lộc gửi tiếp mà không có token Turnstile (hoặc token sai). API trả `403 turnstile_required`, **không** kiểm mật khẩu và **không** tăng bộ đếm (vẫn là `3`).
4. **10:00:30 (sai lần 4 và 5, có token hợp lệ):** Đúng token nhưng sai mật khẩu. Lần 4 bộ đếm thành `4`, lần 5 thành `5` và API đặt `locked_until = 10:15:30` (15 phút sau). Lần thứ 5 vẫn trả `401` kèm `turnstileRequired: true`.
5. **10:00:40 (lần 6 dù đúng mật khẩu):** Bị chặn `423 locked` kèm `retryAfterSeconds` (tối đa `900` giây khi vừa khóa). Lúc **10:15:29** (còn 1 giây) vẫn trả `423`.
6. **10:01:00 (đổi sang IP khác):** Lộc chuyển sang mạng 4G (`198.51.100.8`) gõ đúng mật khẩu thì vào được ngay (`200`), vì khóa chỉ áp dụng cho cặp email + IP cũ.
7. **10:15:31 (hết 15 phút khóa ở IP cũ):** Lộc gõ đúng mật khẩu thì vào được `200`, dòng khóa bị xóa, phiên mới được tạo. Nếu lúc đó Lộc gõ sai thì bộ đếm bắt đầu lại từ `1` (không đòi Turnstile).
8. **Trường hợp IPv6:** Nếu kẻ xấu sai 5 lần từ `2001:db8:1:1::10`, khi đổi sang `2001:db8:1:1::99` vẫn bị khóa `423` (vì cùng dải `/64`), còn `2001:db8:1:2::10` là mạng khác nên không bị chung khóa. Bảng `sessions.ip` vẫn lưu IP đầy đủ.

**Các quy tắc nghiệp vụ chính và vì sao cần chúng:**
- **Giới hạn 20 lần/phút mỗi IP, đếm cả request lỗi 400 (BR-40, TC-107):** Chặn bot dội request rác làm quá tải DB và CPU trước khi băm mật khẩu.
- **Khóa theo cặp `(email, ip)` sau 5 lần sai trong 15 phút (FR-01, TC-03a/b/c):** Chống kẻ xấu cố tình gõ sai để khóa tài khoản của người khác từ xa (STRIDE D2).
- **Turnstile từ lần sai thứ 3 và fail open khi Cloudflare lỗi (BR-46, TC-133d/e/f/g):** Cản bot tự động thử mật khẩu; nhưng nếu Cloudflare chậm hơn 3 giây hoặc lỗi mạng thì tạm cho qua để không khóa người dùng thật.
- **Email chưa đăng ký vẫn đếm khóa, vẫn băm giả và trả cùng thông báo (STRIDE I2, TC-132, TC-160):** Chống kẻ xấu dò xem email nào đã có tài khoản trên LearnOps qua nội dung lỗi hoặc thời gian phản hồi.
- **Gộp IPv6 theo dải `/64` (ADR-0004, TC-110):** Chống kẻ xấu dùng IPv6 đổi 64 bit cuối để né khóa và giới hạn tần suất.
- **Thiếu IP thật thì trả `500`, không dùng IP giả:** Chống việc gộp nhầm tất cả người dùng vào chung một khóa (một người sai 5 lần làm cả hệ thống bị khóa).
- **Không ghi email, mật khẩu, token Turnstile, secret hay IP đầy đủ vào log (NFR-07):** Chống lộ thông tin cá nhân và bí mật qua file log.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  actor K as Khách
  participant B as Trình duyệt
  participant F as BFF
  participant R as RateLimiter (login-ip)
  participant E as LoginEndpoints
  participant S as LoginService
  participant L as LoginLockoutService
  participant T as TurnstileVerifier
  participant D as PostgreSQL

  K->>B: Nhập email và mật khẩu
  B->>F: POST /login (+ token Turnstile nếu có)
  F->>R: POST /api/auth/login kèm khóa nội bộ và IP thật
  Note over R: Gộp IPv6 /64, giới hạn 20 lần/phút
  alt IP quá 20 lần/phút
    R-->>F: 429 rate_limited kèm Retry-After
    F-->>B: Báo đợi N giây rồi thử lại
  else Còn lượt (hoặc thiếu IP)
    R->>E: Chuyển vào endpoint
    alt Thiếu IP thật
      E-->>F: 500 internal_error kèm log cảnh báo
    else Dữ liệu sai dạng (email hoặc mật khẩu)
      E-->>F: 400 validation_failed (không chạm DB, không tăng đếm)
    else Dữ liệu hợp lệ
      E->>S: Gọi LoginAsync
      S->>L: GetStateAsync (email, IP /64)
      L->>D: SELECT login_lockouts
      alt Đang khóa (locked_until > now)
        S-->>F: 423 locked kèm retryAfterSeconds
      else Chưa khóa (hết 15 phút coi như 0)
        opt failed_count từ 3 trở lên
          S->>T: VerifyAsync (timeout 3 giây)
          alt Failed (thiếu, quá dài hoặc sai token)
            S-->>F: 403 turnstile_required (không tăng đếm)
          else Unavailable (lỗi mạng, IO, HTTP khác 200, JSON hỏng, internal-error)
            Note over T: Ghi log cảnh báo và tạm cho qua
          end
        end
        S->>D: SELECT users WHERE email = @email
        alt Không có user hoặc password_hash là null
          Note over S: Chạy VerifyHashedPassword trên hash giả
          S->>L: RecordFailureAsync (UPSERT nguyên tử)
          S-->>F: 401 invalid_credentials (+ turnstileRequired nếu từ 3)
        else Có password_hash
          Note over S: Chạy VerifyHashedPassword (PBKDF2)
          alt Sai mật khẩu
            S->>L: RecordFailureAsync (UPSERT nguyên tử)
            S-->>F: 401 invalid_credentials (+ turnstileRequired nếu từ 3)
          else Đúng mật khẩu
            opt SuccessRehashNeeded
              S->>D: UPDATE users SET password_hash WHERE password_hash vẫn là bản cũ (CAS)
            end
            S->>D: BEGIN rồi tạo phiên (sessions.ip đầy đủ) và xóa dòng khóa rồi COMMIT
            S-->>F: 200 kèm cặp token và thông tin user
          end
        end
      end
    end
  end
```

Bảng từng bước:

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `InternalKeyMiddleware` | Xác thực khóa nội bộ, bỏ `X-Forwarded-For`, đọc `X-LearnOps-Client-IP` và bỏ `ScopeId` của IPv6 | `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:32-34`, `43`, `52-68` | Thiếu/sai khóa trả `401 internal_key_invalid`; IP hỏng thì để `RemoteIpAddress = null` |
| 2 | `WriteRateLimit` | Policy `login-ip`: chuẩn hóa IPv6 `/64`, tối đa 20 request/phút/IP | `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:14-19`, `37-52`, `51-62` | Vượt 20 lần/phút trả `429 rate_limited`, header `Retry-After` và `retryAfterSeconds`; thiếu IP thì cho qua để bước 3 trả 500 |
| 3 | `LoginEndpoints` | Kiểm `RemoteIpAddress != null`; cắt khoảng trắng email, kiểm dữ liệu vào (email <= 254: hằng `MaxEmailLength` dùng chung với đăng ký; mật khẩu <= 128) | `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginEndpoints.cs:10-11`, `23-39`, `62-104` | Thiếu IP trả `500 internal_error` kèm log cảnh báo; dữ liệu sai trả `400 validation_failed`, không tăng bộ đếm |
| 4 | `LoginLockoutService` | Đọc `login_lockouts` theo `(email, IP /64)`; nếu `locked_until > now` tính `retryAfterSeconds` làm tròn lên | `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs:25-54` | Đang khóa trả `423 locked` ngay ở `LoginService.cs:48-51`, không kiểm Turnstile hay mật khẩu |
| 5 | `TurnstileVerifier` | Nếu `failed_count >= 3`, kiểm token (`<= 2048` ký tự), gọi Cloudflare với timeout 3 giây | `LoginService.cs:53-60`, `TurnstileVerifier.cs:17-84`, `86-126` | `Failed` trả `403 turnstile_required` không tăng đếm; `Unavailable` ghi log và tạm cho qua |
| 6 | `LoginService` | Đọc `users` theo email (`citext`); không có hoặc `password_hash` null thì băm với hash giả | `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:13-28`, `62-72` | Luôn ghi nhận sai qua `RecordFailureAsync` và trả `401 invalid_credentials` như sai mật khẩu |
| 7 | `LoginService` | Kiểm mật khẩu bằng `PasswordHasher<User>`; sai thì ghi lần sai, đúng mà `SuccessRehashNeeded` thì rehash có điều kiện CAS | `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:74-88` | Sai mật khẩu tăng đếm bằng `UPSERT` (`LoginLockoutService.cs:60-88`); rehash trượt CAS thì giữ nguyên mật khẩu mới |
| 8 | `LoginService` + `SessionService` | Trong cùng transaction: gọi `sessions.CreateAsync` (lưu IP đầy đủ) và `lockouts.ResetAsync`, rồi commit | `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs:91-94`, `LoginLockoutService.cs:90-96` | Tạo phiên lỗi thì transaction rollback, bộ đếm khóa vẫn giữ nguyên |

**Các nhánh lỗi chính:**
- Quá 20 lần/phút trên 1 IP (hoặc dải IPv6 `/64`) → `429 rate_limited` + `Retry-After` → người dùng chờ đúng số giây rồi thử lại.
- Thiếu IP thật do BFF gửi lỗi → `500 internal_error` → không đọc DB, ghi log cảnh báo.
- Email rỗng/sai dạng/quá 254 ký tự, mật khẩu rỗng/quá 128 ký tự → `400 validation_failed` kèm lỗi từng trường theo ngôn ngữ `Accept-Language` → không tăng bộ đếm.
- Cặp email + IP đang trong 15 phút khóa → `423 locked` + `retryAfterSeconds` → người dùng thấy thông báo tạm khóa và thời gian chờ.
- Đã sai từ 3 lần mà thiếu/rỗng/quá 2048 ký tự/sai token Turnstile → `403 turnstile_required` → BFF hiện ô Turnstile để gửi lại, không tăng bộ đếm.
- Sai email, tài khoản chưa có mật khẩu hoặc sai mật khẩu → `401 invalid_credentials` (kèm `turnstileRequired: true` nếu sau lần này bộ đếm từ 3 trở lên) → người dùng thấy thông báo chung không lộ email tồn tại.

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs` | Chuẩn hóa IPv4/IPv4-mapped và gộp IPv6 về đầu dải `/64` | 1 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/ITurnstileVerifier.cs` | Contract (interface + enum 3 trạng thái) để `Accounts` gọi Turnstile mà không đụng ruột module `Platform` | 2 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileOptions.cs` | Địa chỉ Cloudflare siteverify, timeout 3 giây, giới hạn token 2048 ký tự và hàm kiểm thiếu secret | 3 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileVerifier.cs` | Gọi HTTP tới Cloudflare, bắt lỗi mạng/IO/timeout/JSON hỏng và phân loại `error-codes` | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginModels.cs` | Record request/response và kết quả nội bộ `LoginResult` | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginLockoutService.cs` | Đọc trạng thái khóa, tăng đếm bằng `UPSERT` nguyên tử và xóa khóa khi đăng nhập đúng | 6 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginService.cs` | `DummyPasswordHash` và toàn bộ luồng đăng nhập (khóa, Turnstile, băm giả, rehash CAS, tạo phiên + xóa khóa cùng transaction) | 7 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginEndpoints.cs` | Endpoint `POST /api/auth/login`, kiểm IP, validate đầu vào, map kết quả sang Problem Details | 8 |
| `apps/api/tests/LearnOps.Api.Tests/ClientIpTests.cs` | Unit test chuẩn hóa IPv4, IPv4-mapped và IPv6 `/64` | 9 |
| `apps/api/tests/LearnOps.Api.Tests/TurnstileVerifierTests.cs` | Test bản cài Turnstile với handler giả (đủ nhánh lỗi mạng, `HttpIOException`, `internal-error`, secret sai, timeout, thiếu biến) | 10 |
| `apps/api/tests/LearnOps.Api.Tests/LoginTests.cs` | Bộ test tích hợp trên Postgres thật cho toàn bộ luồng đăng nhập, khóa, song song, băm giả, rehash CAS, song ngữ, ẩn bí mật trong log | 11 |

**File của phiếu trước đã sửa (và lý do):**
- `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:14-19`, `37-100`: thêm policy `login-ip` (20 lần/phút/IP) và dùng lại `OnRejected` trả `retryAfterSeconds`.
- `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:52-68`: bỏ `ScopeId` của IPv6 (ví dụ `%1`) để không lỗi khi ghi cột `inet` của `sessions`.
- `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs:15`, `13`, `16`: thêm 3 mã `invalid_credentials`, `turnstile_required`, `locked`.
- `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs:14`, `41-92`: thêm trường mở rộng `turnstileRequired` và `retryAfterSeconds` (4c2 thêm `attemptsLeft` cùng cách).
- `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx` và `ErrorTexts.en.resx`: thêm chuỗi tiêu đề/chi tiết cho 3 mã mới, thêm lỗi theo trường `login.*` song ngữ và đồng bộ lại 4 tiêu đề cũ cho khớp spec.
- `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:21-24`: đăng ký `IPasswordHasher<User>`, `DummyPasswordHash`, `LoginLockoutService`, `LoginService`.
- `apps/api/src/LearnOps.Api/Modules/Platform/PlatformSetup.cs:56-60`, `74-78`: đăng ký `TurnstileOptions` (validate lúc khởi động) và `HttpClient` cho `ITurnstileVerifier`.
- `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:246-261`: bỏ ký tự `\0` trong `NormalizeUserAgent` trước khi cắt 400 ký tự.
- `apps/api/src/LearnOps.Api/Program.cs:52`: gọi `app.MapLoginEndpoints()`.
- `.env.example`: thêm biến `Turnstile__SecretKey` kèm khóa test của Cloudflare.

## 4. Các kỹ thuật dùng

### 4.1 `PasswordHasher<User>` (PBKDF2) và rehash có điều kiện CAS
- **Là gì:** Thay vì băm nhanh 1 lần như SHA-256, `PasswordHasher<User>` (định dạng `IdentityV3` trên .NET 10) dùng PBKDF2-HMAC-SHA512 kèm salt ngẫu nhiên 128 bit và lặp 100.000 vòng. Hai người đặt cùng mật khẩu vẫn ra hash khác nhau, còn việc lặp làm mỗi lần kiểm chậm vài chục ms để cản dò brute-force khi lộ DB. Khi gặp hash cũ (như `IdentityV2`), nó trả `SuccessRehashNeeded` để băm lại ngay lúc người dùng đăng nhập đúng. Lệnh ghi lại luôn kèm điều kiện hash trong DB vẫn là hash lúc đọc (CAS).
- **Dùng ở đâu:** đăng ký tại `AccountsSetup.cs:21`; kiểm mật khẩu và rehash CAS tại `LoginService.cs:74-88` (điều kiện `u.PasswordHash == user.PasswordHash` ở dòng `86`).
- **Vì sao cần:** Đáp ứng BR-01 và ADR-0003. Nếu bỏ điều kiện CAS, một người đăng nhập bằng mật khẩu cũ đúng lúc mật khẩu vừa bị đổi ở nơi khác có thể ghi đè hash cũ lên hash mới.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | SHA-256 trần | Cực nhanh | Lộ DB là dò từ điển/rainbow table trong tích tắc | Mất an toàn nghiêm trọng |
  | Thêm thư viện Argon2 ngoài | Chống tấn công GPU tốt hơn nữa | Phải thêm package mới, tốn RAM hơn trên gói free | Phiếu không thêm package mới; PBKDF2 mặc định đủ chuẩn |

- **Có tối ưu hơn được không:** Khi có ngân sách server RAM lớn hơn và muốn kháng GPU mạnh hơn, có thể chuyển sang Argon2id (tận dụng chính cơ chế `SuccessRehashNeeded` để nâng cấp dần mà không bắt người dùng đổi mật khẩu).

### 4.2 Băm mật khẩu giả (dummy hash) chống lộ email qua thời gian
- **Là gì:** Khi khởi động API, hệ thống băm sẵn 1 chuỗi ngẫu nhiên bằng đúng `IPasswordHasher<User>` thật. Khi email không có tài khoản hoặc tài khoản chưa đặt mật khẩu (tài khoản chỉ dùng OAuth đợt sau), API vẫn chạy `VerifyHashedPassword` với hash giả này rồi luôn coi là sai.
- **Dùng ở đâu:** `DummyPasswordHash` tại `LoginService.cs:13-28`, đăng ký singleton tại `AccountsSetup.cs:22`, gọi tại `LoginService.cs:66-72`.
- **Vì sao cần:** Đáp ứng STRIDE I2, NFR-02, TC-132 và TC-160. Nếu bỏ bước băm giả, email chưa đăng ký trả `401` sau vài ms còn email có thật mất vài chục ms, kẻ xấu bấm giờ là biết email nào tồn tại.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Trả 401 ngay khi `user == null` | Đỡ tốn CPU | Lộ email qua thời gian phản hồi | Trái STRIDE I2 và TC-160 |
  | `Task.Delay` cố định (vd 50 ms) | Dễ viết | Lệch với tốc độ CPU thực tế của máy chạy | Kẻ xấu vẫn phân biệt được khi tải CPU thay đổi |

- **Có tối ưu hơn được không:** Đủ tốt. Tốn thêm 1 lần PBKDF2 cho email không tồn tại nhưng đã có giới hạn IP 20 lần/phút chặn trước nên không gây nghẽn CPU.

### 4.3 Khóa theo cặp email + IP thay vì khóa cả tài khoản
- **Là gì:** Bộ đếm sai được lưu trong `login_lockouts` theo cặp `(email, ip)`. Sai 5 lần liên tiếp từ cùng một IP thì lần 6 trả `423 locked` trong 15 phút (kể cả gõ đúng mật khẩu), còn IP khác vẫn vào được bình thường.
- **Dùng ở đâu:** `LoginLockoutService.cs:25-54` (kiểm khóa), `90-96` (xóa khi đúng), gọi tại `LoginService.cs:48-51`.
- **Vì sao cần:** Đáp ứng FR-01, TC-03a/b/c, TC-132 và STRIDE D2. Nếu khóa thẳng theo tài khoản, bất kỳ ai biết email của bạn cũng gõ sai 5 lần để chặn bạn đăng nhập; đồng thời không khóa được email chưa có tài khoản nên bị lộ tồn tại.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Khóa thẳng trên bảng `users` (mặc định ASP.NET Core Identity) | Ngăn cả botnet dùng nhiều IP | Bị tấn công khóa oan tài khoản nạn nhân và làm lộ email | Trái FR-01 và TC-03b/TC-132 |

- **Có tối ưu hơn được không:** Đánh đổi đã chấp nhận là kẻ xấu có rất nhiều IP vẫn thử được nhiều lần. Bù lại đã có Turnstile từ lần sai thứ 3, gộp IPv6 `/64` và kiểm mật khẩu lộ (HIBP) khi đặt mật khẩu. Khi lên quy mô lớn hơn có thể thêm cảnh báo đăng nhập bất thường qua email.

### 4.4 UPSERT nguyên tử `ON CONFLICT ... RETURNING` và đánh đổi kiểm-rồi-làm
- **Là gì:** Thay vì đọc dòng `login_lockouts` lên RAM rồi cộng 1 và `SaveChanges`, code gói cả bước kiểm hết hạn khóa, tăng bộ đếm, đặt `locked_until` ở lần 5 và trả kết quả vào **đúng 1 câu SQL** `INSERT ... ON CONFLICT (email, ip) DO UPDATE ... RETURNING`. Postgres tự tuần tự hóa trên khóa chính `(email, ip)`.
- **Dùng ở đâu:** `RecordFailureAsync` tại `LoginLockoutService.cs:60-88` (giữ nguyên `locked_until` cũ khi đang khóa tại dòng `78`).
- **Vì sao cần:** Khi 10 request sai bay vào cùng lúc, cách đọc-rồi-ghi sẽ nổ lỗi trùng khóa chính hoặc mất lần đếm (đọc cùng giá trị cũ rồi ghi đè nhau).
- **Đánh đổi kiểm-rồi-làm (check-then-act):** Bước đọc khóa (`LoginService.cs:47`) và bước tăng đếm (`LoginService.cs:70`, `77`) tách rời để không phải giữ khóa DB trong lúc chạy PBKDF2 hay gọi Turnstile qua mạng. Nếu 10 request sai xuất phát cùng mili-giây từ trạng thái 0, cả 10 có thể cùng lọt qua bước kiểm khóa rồi lần lượt ghi vào `UPSERT` (cùng trả 401 và `failed_count = 10`). Với giới hạn 20 lần/phút chặn trần, đánh đổi này chấp nhận được.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Load entity rồi `SaveChanges` | Thuần EF Core, không viết SQL | Mất lần đếm và lỗi trùng PK khi song song | Đã xác nhận lỗi khi thử ngược |
  | Giữ `SELECT ... FOR UPDATE` xuyên suốt lúc băm và gọi Turnstile | Chặn ngay từ request thứ 6 dù song song | Giữ kết nối DB mở rất lâu khi mạng Turnstile chậm | Dễ cạn pool kết nối DB |

- **Có tối ưu hơn được không:** Không cần đổi ở tải hiện tại.

### 4.5 Rate limiter fixed window theo IP (trong RAM)
- **Là gì:** Chia thời gian thành từng ô cố định 1 phút; mỗi IP tối đa 20 request đăng nhập (tính cả request 400). Quá 20 lần thì middleware chặn ngay với `429 rate_limited`, header `Retry-After` và `retryAfterSeconds`, không chạm DB hay chạy PBKDF2.
- **Dùng ở đâu:** policy `login-ip` tại `WriteRateLimit.cs:14-19`, `37-52`, `51-62`; gắn lên endpoint tại `LoginEndpoints.cs:59`.
- **Vì sao cần:** Đáp ứng BR-40, BR-47 và TC-107 bằng middleware có sẵn của ASP.NET Core, không thêm chi phí Redis.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Sliding window | Chặn đều hơn ở ranh giới phút | Phức tạp và tốn RAM hơn một chút | Ở tải nhỏ, fixed window đã đủ; vẫn còn khóa 5 lần trong DB |
  | Lưu bộ đếm trong Redis | Đúng khi chạy nhiều bản API và khi restart | Tốn tiền và thêm hạ tầng | Trái ngân sách 0 đồng (ADR-0001) |
  | Lưu bộ đếm trong Postgres | Không mất khi restart | Ghi DB cho cả request rác | Quá tốn ghi so với lợi ích |

- **Có tối ưu hơn được không:** Khi chạy từ 2 bản API trở lên, bộ đếm trong RAM sẽ sai đầu tiên (2 bản cho thử gấp đôi). Lúc đó mới chuyển kho đếm sang Redis hoặc bảng Postgres dùng chung. Ngoài ra ranh giới phút cho phép tối đa 40 request trong 2 giây liên tiếp (20 cuối phút trước + 20 đầu phút sau); nếu bị lợi dụng thực tế thì đổi sang `SlidingWindowRateLimiter` có sẵn của .NET.

### 4.6 Gộp IPv6 theo dải `/64` và bỏ `ScopeId`
- **Là gì:** Nhà mạng thường cấp cho mỗi máy/mạng IPv6 cả dải `/64`. `ClientIp.ToLimitKey` giữ nguyên IPv4 (đưa IPv4-mapped `::ffff:a.b.c.d` về IPv4), còn IPv6 thì xóa 64 bit cuối về `0` (vd `2001:db8:1:1::10` và `2001:db8:1:1::99` cùng thành `2001:db8:1:1::`). Ngoài ra ở biên `InternalKeyMiddleware.ParseIp`, địa chỉ IPv6 có `%scope` (vd `%1`) được dựng lại từ mảng bytes để bỏ `ScopeId` trước khi đi sâu vào app.
- **Dùng ở đâu:** `ClientIp.cs:9-29`; `WriteRateLimit.cs:46`; `LoginLockoutService.cs:28`, `63`, `92`; `InternalKeyMiddleware.cs:52-68`. Riêng `sessions.ip` vẫn nhận IP đầy đủ (`LoginService.cs:92`).
- **Vì sao cần:** Đáp ứng ADR-0004, BR-40 và TC-110. Nếu dùng đủ 128 bit, kẻ xấu đổi đuôi IPv6 mỗi request là né sạch khóa và rate limit; còn nếu giữ `ScopeId`, Npgsql có thể lỗi khi ghi vào cột `inet`.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Dùng nguyên IPv6 128 bit | Không gộp nhầm người chung mạng | Kẻ xấu tự đổi suffix vô hạn lần để né khóa | Phá toàn bộ tác dụng khóa và rate limit |
  | Bỏ `ScopeId` rải rác ở từng service | Chỗ nào cần mới xử lý | Dễ quên ở chỗ mới viết thêm | Phải chuẩn hóa một lần ngay ở middleware |

- **Có tối ưu hơn được không:** Nhiều máy trong cùng gia đình dùng chung `/64` sẽ dùng chung hạn mức 20 lần/phút; ở quy mô 50 tài khoản điều này hiếm xảy ra.

### 4.7 Turnstile sau 3 lần sai, phân loại `error-codes` và fail open
- **Là gì:** Từ lần sai thứ 3, API gọi Cloudflare `siteverify` (timeout 3 giây). Nếu token rỗng/dài quá 2048 ký tự thì trả `Failed` ngay, không gọi mạng. Kết quả chia 3 trạng thái: `Passed`, `Failed` (trả `403`, không tăng đếm) và `Unavailable` (cho qua và ghi log). Khi Cloudflare trả HTTP 200 kèm `success: false`, hàm `ClassifyFailure` đọc `error-codes`: lỗi `missing-input-secret`/`invalid-input-secret` trả `Unavailable` + `LogError`; lỗi `internal-error` trả `Unavailable` + `LogWarning`; các mã khác (`invalid-input-response`, `timeout-or-duplicate`...) mới trả `Failed`.
- **Dùng ở đâu:** contract `ITurnstileVerifier.cs:5-16`; cài đặt `TurnstileVerifier.cs:17-84`, `86-126`; options `TurnstileOptions.cs:8-17`; gọi tại `LoginService.cs:53-60`.
- **Vì sao cần:** Đáp ứng BR-46 và STRIDE D4. Nếu fail closed (lỗi Cloudflare là chặn), bất kỳ sự cố mạng hay lỗi phía Cloudflare nào cũng làm toàn bộ người dùng không đăng nhập được. Khi Turnstile tạm ngừng, vẫn còn rate limit 20 lần/phút và khóa 5 lần/15 phút giữ hệ thống.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Fail closed (lỗi là chặn 403/500) | Không bao giờ bỏ qua CAPTCHA | Cloudflare chập chờn là app ngừng đăng nhập | Trái BR-46 |
  | Chỉ nhìn `success`, bỏ qua `error-codes` | Code ngắn hơn vài dòng | Coi lỗi phía Cloudflare hoặc sai secret là lỗi bot của người dùng | Khóa nhầm người dùng thật |

- **Có tối ưu hơn được không:** Hiện chưa giới hạn kích thước body phản hồi từ Cloudflare khi đọc stream vào `JsonDocument.ParseAsync` (`TurnstileVerifier.cs:49`) và chưa có cảnh báo tự động khi xuất hiện `LogError` cấu hình secret; đã ghi nhận để làm ở phiếu hardening sau (`docs/quy-trinh/phieu/4b-dang-nhap.md` mục 10).

## 5. Các kỹ thuật kết hợp với nhau thế nào
Các lớp phòng thủ mắc nối theo đúng thứ tự chi phí tăng dần:
- **Có PBKDF2 mà không có rate limit IP:** bot dội request sai song song làm CPU đầy 100%.
- **Có rate limit IP mà không gộp IPv6 `/64`:** kẻ xấu đổi 64 bit cuối IPv6 là né sạch cả rate limit lẫn khóa 5 lần.
- **Có khóa 5 lần mà không có UPSERT nguyên tử:** nhiều request song song cùng lúc làm mất lần đếm, thử được quá 5 lần.
- **Có thông báo lỗi giống nhau mà bỏ băm giả:** đo thời gian phản hồi vẫn lộ email nào đã đăng ký.
- **Có Turnstile mà lỗi là chặn (fail closed):** Cloudflare trục trặc làm hỏng luôn luồng đăng nhập của người dùng thật.
- **Có `ResetAsync` nhưng đặt ngoài transaction tạo phiên:** nếu `sessions.CreateAsync` lỗi (vd do ký tự `\0` trong `User-Agent`), request trả 500 nhưng bộ đếm khóa đã lỡ bị xóa mất.

## 6. Lỗi đã gặp và đã sửa trong lúc làm
Đủ 9 dòng của phiếu 4b từ bảng "Nhật ký sửa lỗi" trong [`AGENTS.md`](../../AGENTS.md), cộng thêm lỗi transaction/byte `\0` từ review độc lập của agy (mục 10 #2 của phiếu 4b):

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| Đăng nhập bằng mật khẩu cũ lúc đang đổi mật khẩu có thể ghi đè hash mới | Câu `UPDATE` rehash ban đầu chỉ lọc theo `u.Id` mà không kiểm hash trong DB còn như lúc đọc không | Review độc lập phiếu 4b | Thêm điều kiện CAS `u.PasswordHash == user.PasswordHash` tại `LoginService.cs:86` | `Rehash_khong_ghi_de_khi_hash_trong_DB_da_doi_giua_luc_doc_va_rehash` (`LoginTests.cs:843`) |
| Mất kết nối giữa lúc đọc phản hồi Turnstile làm API trả 500 thay vì cho qua | .NET 8+ ném `HttpIOException` (lớp con của `IOException`), không phải `HttpRequestException`, nên rơi ra ngoài khối `try/catch` | Review code nhánh fail open | Bắt thêm `catch (IOException)` tại `TurnstileVerifier.cs:74-78` | `Loi_HttpIOException_tra_Unavailable_va_ghi_canh_bao` (`TurnstileVerifierTests.cs:202`) |
| Cloudflare trả `success: false` kèm `internal-error` bị coi là bot (`403`) | Code cũ chỉ đọc cờ `success`, bỏ qua mảng `error-codes` của Cloudflare | Soát lại tài liệu mã lỗi Cloudflare | Thêm `ClassifyFailure` tại `TurnstileVerifier.cs:86-126`: `internal-error` trả `Unavailable` + `LogWarning`; lỗi secret trả `Unavailable` + `LogError` | `Success_false_internal_error_tra_Unavailable_va_ghi_canh_bao` (`TurnstileVerifierTests.cs:77`), `Success_false_loi_cau_hinh_secret_tra_Unavailable_va_ghi_LogError` (`TurnstileVerifierTests.cs:95`) |
| IPv6 có `%scope` từ BFF có thể làm lỗi ghi cột `inet` | `IPAddress.TryParse` giữ nguyên `ScopeId` trên địa chỉ IPv6 (vd `%1`) | Review độc lập (mục #12) | Dựng lại `new IPAddress(ip.GetAddressBytes())` khi `ScopeId != 0` tại `InternalKeyMiddleware.cs:65-67` | `Dang_nhap_bang_IPv6_co_scope_id_bo_scope_va_luu_sessions_ip_khong_loi` (`LoginTests.cs:120`) |
| Test vẫn xanh dù đổi thời gian khóa 15 phút thành 1 phút | Test cũ chỉ kiểm `retryAfterSeconds` nằm trong `1..900` thay vì đúng `900`, và thiếu mốc `14 phút 59 giây` | Thử ngược (mutation test) bằng cách đổi hằng số khóa | Kiểm đúng `900` và kiểm thêm mốc `14 phút 59 giây` vẫn `423` | `TC03a_b_c_Sai_5_lan_khoa_15_phut_IP_khac_vao_duoc_va_het_15_phut_mo_khoa` (`LoginTests.cs:414`, mốc 900 và 14m59s) |
| Test của class dùng chung host đỏ khi đổi thứ tự chạy | Trạng thái giả (Turnstile, đồng hồ, hasher) dùng chung giữa các test trong `LoginApiHost` không được đặt lại | Chạy test với thứ tự khác nhau | Đặt lại `Clock`, `Turnstile`, `Hasher` ngay trong constructor `LoginTests` (`LoginTests.cs:41-49`) | Toàn bộ các test trong `LoginTests` dùng chung `LoginApiHost` (`LoginTests.cs:1014`) |
| Chạy đủ bộ test thì 2/3 lần đỏ `53300` (hết kết nối Postgres) | Các test email tạo DB riêng qua `CreateSeparateDatabaseAsync` nhưng pool kết nối Npgsql của DB đó không được đóng sau khi test xong | Chạy đủ bộ `dotnet test` nhiều lần liền | Gọi `DatabaseFixture.ReleasePool` (`DatabaseFixture.cs:64`) ở `DisposeAsync` của `EmailDispatcherTests.cs:60`. *Lưu ý thực trạng:* `EmailEndToEndTests.cs:32` tạo DB riêng nhưng hiện chưa gọi `ReleasePool` trong `DisposeAsync` (ghi nhận để biết, không sửa code ở lượt tài liệu này) | Quy tắc chạy `dotnet test` đủ 2 đến 3 lần liền trước khi báo xanh |
| Trích dẫn `file:dòng` trong tài liệu kỹ thuật lệch 1 dòng | Viết tài liệu trước rồi sửa code sau làm xê dịch số dòng | Soát lại tài liệu sau khi chốt code | Kiểm lại từng dòng thật bằng script trước khi ghi vào tài liệu | Rà lại bằng lệnh kiểm số dòng sau lần sửa cuối |
| Tiêu đề lỗi trong code lệch spec ở 4 mã (`validation_failed`, `unauthenticated`, `rate_limited`, `locked`) | `ErrorTexts.resx` viết từ phiếu nền tảng, chưa đối chiếu lại với các spec API | Đối chiếu spec đăng nhập và `ErrorTexts.resx` (`docs/quy-trinh/phieu-4b-cau-hoi.md` mục 6) | Chốt "một mã một tiêu đề, code theo spec", sửa `ErrorTexts.resx` dòng `15`, `21`, `39`, `63` (và `ErrorTexts.en.resx`), thêm bước kiểm trong `scripts/kiem-api.py` | `scripts/kiem-api.py` chạy trong CI |
| Lỗi tạo phiên vẫn xóa mất bộ đếm khóa; `User-Agent` chứa byte `\0` gây lỗi Postgres `22021` (review độc lập agy #2) | `ResetAsync` chạy ngoài transaction trước `sessions.CreateAsync`, còn `NormalizeUserAgent` chưa lọc `\0` | Review độc lập của agy (`docs/quy-trinh/phieu/4b-dang-nhap.md` mục 10 #2) | Gói `sessions.CreateAsync` và `lockouts.ResetAsync` trong cùng transaction tại `LoginService.cs:91-94`; bỏ `\0` tại `SessionService.cs:254` | `Loi_khi_tao_phien_khong_xoa_bo_dem_khoa` (`LoginTests.cs:184`), `UserAgent_chua_ky_tu_null_duoc_loc_va_khong_loi_500` (`LoginTests.cs:162`) |

**Các điểm đã ghi nhận trong `docs/quy-trinh/phieu-4b-cau-hoi.md`:**
- Lỗi theo trường ở `400 validation_failed` (`login.*`) đã song ngữ `vi`/`en` theo `Accept-Language`.
- `Trim()` email trước rồi mới kiểm tối đa 254 ký tự (`LoginEndpoints.cs:31-32`, `71`).
- Khi nhiều request sai song song chạy vào sau lúc khóa, giữ nguyên mốc `locked_until` ban đầu (`LoginLockoutService.cs:78`), không kéo dài quá 15 phút.
- Khi tự động rehash `password_hash`, hiện chưa cập nhật `users.updated_at` (`LoginService.cs:85-87`).
- Chờ Lộc xác nhận trực tiếp việc fail open khi gặp lỗi cấu hình secret Turnstile (`missing-input-secret` / `invalid-input-secret`).

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Đặt sai ngưỡng khóa (vd 6 thay vì 5) hoặc sai thời gian khóa | Lần 6 gõ đúng vẫn vào được hoặc hết khóa sớm | `TC03a_b_c_Sai_5_lan_khoa_15_phut_IP_khac_vao_duoc_va_het_15_phut_mo_khoa` (`LoginTests.cs:414`) |
| Đọc entity rồi `SaveChanges` thay vì `UPSERT` nguyên tử | Mất lần đếm và lỗi trùng khóa chính khi song song | `Muoi_request_sai_song_song_khong_mat_lan_dem` (`LoginTests.cs:766`) |
| Tăng bộ đếm sai khi trả `403 turnstile_required` | Người dùng quên tích Turnstile tự khóa mình | `TC133e_Sai_lan_3_can_Turnstile_va_lan_4_khong_token_tra_403_khong_tang_dem` (`LoginTests.cs:306`) |
| Bỏ băm giả khi không thấy user hoặc `password_hash` null | Lộ email tồn tại qua thời gian phản hồi | `TC160_Email_khong_ton_tai_va_tai_khoan_khong_co_mat_khau_van_goi_hasher_1_lan` (`LoginTests.cs:542`) |
| Không gộp IPv6 `/64` hoặc quên đưa IPv4-mapped về IPv4 | Đổi suffix IPv6 là né được khóa và rate limit | `TC110_Khoa_IPv6_gop_theo_dai_64` (`LoginTests.cs:576`), `IPv4_va_IPv4_mapped_IPv6_dung_chung_khoa_va_rate_limit` (`LoginTests.cs:671`), `ClientIpTests.cs` |
| Đặt sai hạn mức `login-ip` hoặc quên đếm request `400` | Dội request rác làm quá tải API | `TC107_Qua_20_lan_moi_phut_tu_mot_IP_tra_429_va_IPv6_cung_64_cung_bi_429` (`LoginTests.cs:622`), `TC107_Request_400_cung_bi_dem_vao_gioi_han_20_lan_phut` (`LoginTests.cs:657`) |
| Không chặn timeout 3 giây khi gọi Turnstile | Cloudflare treo làm treo luôn request đăng nhập | `Cham_hon_3_giay_tra_Unavailable_va_khong_cho_het_4_giay` (`TurnstileVerifierTests.cs:129`) |
| Dùng IP giả `0.0.0.0` khi thiếu header IP từ BFF | Một người gõ sai làm khóa cả hệ thống | `Thieu_IP_tra_500_internal_error_va_khong_ghi_login_lockouts` (`LoginTests.cs:749`) |
| Không đặt lại mock/fake giữa các test chung host | Test lúc xanh lúc đỏ theo thứ tự chạy | Constructor `LoginTests` (`LoginTests.cs:41-49`) |
| Tin `X-Forwarded-For` gửi từ ngoài | Kẻ xấu tự bịa IP để né khóa | `TC102_Gui_kem_X_Forwarded_For_gia_van_bi_khoa` (`LoginTests.cs:603`) |

## 8. Câu hỏi tự kiểm

1. **Vì sao không dùng SHA-256 trần để băm mật khẩu mà dùng `PasswordHasher<User>` (PBKDF2)?**
   <details><summary>Đáp án</summary>
   SHA-256 chạy rất nhanh nên khi lộ DB kẻ xấu có thể thử hàng tỷ mật khẩu mỗi giây. PBKDF2 thêm salt ngẫu nhiên 128 bit (hai người trùng mật khẩu vẫn khác hash) và lặp 100.000 vòng để cố ý làm chậm mỗi lần thử brute-force.
   </details>

2. **Chuyện gì xảy ra nếu bỏ bước băm giả khi email không tồn tại?**
   <details><summary>Đáp án</summary>
   Dù trả về cùng thông báo `401`, email không tồn tại sẽ trả nhanh hơn nhiều (không chạy PBKDF2) so với email có thật. Kẻ xấu bấm giờ là dò ra danh sách email đã đăng ký (STRIDE I2).
   </details>

3. **Vì sao khóa theo cặp `(email, ip)` thay vì khóa thẳng tài khoản trên bảng `users`?**
   <details><summary>Đáp án</summary>
   Để kẻ xấu không thể cố ý gõ sai 5 lần nhằm khóa tài khoản của người khác ở mọi mạng (DoS tài khoản), đồng thời email chưa có tài khoản vẫn bị khóa giống hệt nên không làm lộ email tồn tại.
   </details>

4. **Vì sao lệnh rehash mật khẩu phải thêm điều kiện `u.PasswordHash == user.PasswordHash`?**
   <details><summary>Đáp án</summary>
   Đó là cập nhật có điều kiện (CAS). Nếu giữa lúc đọc user và lúc chạy `UPDATE`, người dùng vừa đổi/đặt lại mật khẩu từ thiết bị khác thì hash trong DB đã đổi. Không có điều kiện CAS, luồng đăng nhập bằng mật khẩu cũ sẽ ghi đè hash cũ lên mật khẩu mới.
   </details>

5. **Vì sao Turnstile chọn fail open (lỗi thì cho qua) và vì sao không phải chỗ nào cũng fail open được?**
   <details><summary>Đáp án</summary>
   Ở đăng nhập LearnOps, mục tiêu là không để sự cố của Cloudflare khóa cứng người dùng thật; khi Turnstile lỗi thì rate limit 20 lần/phút và khóa 5 lần/15 phút vẫn hoạt động độc lập. Ngược lại, những chỗ kiểm quyền hay thanh toán không có lớp chặn dự phòng thì phải fail closed.
   </details>

6. **Vì sao phải gộp IPv6 theo `/64` cho khóa và rate limit, nhưng vẫn lưu IP đầy đủ ở `sessions.ip`?**
   <details><summary>Đáp án</summary>
   Một mạng IPv6 thường có cả dải `/64` (rất nhiều địa chỉ) nên không gộp thì dễ bị đổi suffix để né khóa và rate limit. Còn `sessions.ip` phục vụ lịch sử thiết bị/kiểm toán nên cần lưu địa chỉ đầy đủ (đã bỏ `ScopeId`).
   </details>

7. **Trong `TurnstileVerifier`, vì sao phải bắt thêm `IOException` ngoài `HttpRequestException`?**
   <details><summary>Đáp án</summary>
   Trên .NET 8+, lỗi mất kết nối giữa lúc đọc body phản hồi HTTP ném `HttpIOException` (lớp con của `IOException`), không phải `HttpRequestException`. Nếu không bắt `IOException`, API sẽ ném 500 thay vì trả `Unavailable` để fail open.
   </details>

8. **(Phỏng vấn) Nếu tải tăng 100 lần và API chạy 3 bản song song sau load balancer, phần nào của `POST /api/auth/login` sai đầu tiên và bạn sửa thế nào?**
   <details><summary>Đáp án</summary>
   Bộ đếm rate limit `login-ip` nằm trong RAM của từng tiến trình (BR-47) sai đầu tiên: 3 bản nhân 20 lần/phút nghĩa là kẻ xấu có thể thử tới 60 lần/phút nếu load balancer chia đều. Cách sửa là đưa kho đếm ra nơi dùng chung (như Redis, hoặc bảng Postgres dùng `UPSERT` theo ô thời gian nếu muốn tránh thêm dịch vụ). Khóa 5 lần trong `login_lockouts` và `UPSERT` nguyên tử vốn nằm trong Postgres nên vẫn đúng khi chạy nhiều bản. Khi tải rất cao cũng cần đo p95 bước PBKDF2 và kích thước pool DB.
   </details>

## 9. Tài liệu tham khảo
- [Microsoft Learn – Hash passwords in ASP.NET Core (`PasswordHasher<TUser>`)](https://learn.microsoft.com/en-us/aspnet/core/security/data-protection/consumer-apis/password-hashing)
- [Microsoft Learn – Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [PostgreSQL Documentation – `INSERT ... ON CONFLICT ... RETURNING`](https://www.postgresql.org/docs/current/sql-insert.html)
- [Cloudflare Docs – Turnstile Server-side validation (`siteverify`)](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- Tài liệu nội bộ: `docs/api/xac-thuc/dang-nhap.md`, `docs/adr/0003-dang-nhap-bff.md`, `docs/adr/0004-truyen-ip-that.md`, `docs/bao-mat/stride-dang-nhap.md`, `docs/srs.md` (FR-01, BR-01, BR-02, BR-40, BR-46, BR-47).
