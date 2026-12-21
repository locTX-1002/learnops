# 04c1 – Yêu cầu đăng ký và email đăng ký: kỹ thuật dùng

Phiếu: `docs/quy-trinh/phieu/4c1-yeu-cau-dang-ky.md` · PR: (chờ mở) · Spec: `docs/api/xac-thuc/dang-ky.md`

Tài liệu này dành cho người đang học: đọc xong bạn trả lời được code làm gì, vì sao làm vậy, đánh đổi ra sao và nếu bỏ bớt một kỹ thuật thì hỏng ở đâu. Không chép lại spec; spec nói *làm gì*, tài liệu này nói *làm thế nào và vì sao*.

## 1. Bài toán
Endpoint `POST /api/auth/signup` là bước 1 của đăng ký: khách nhập email, API kiểm tra giới hạn rồi xếp email vào hàng đợi `email_outbox`; worker gửi email chứa link (24 giờ) và mã 6 số (15 phút), hoặc email báo "bạn đã có tài khoản".
Khó ở 5 chỗ: (1) chưa được tạo dòng `users` khi chưa chứng minh mở được hộp thư, (2) không được làm lộ email nào đã đăng ký qua nội dung phản hồi hay qua hành vi gửi lại, (3) hai request gửi cùng lúc không được vượt trần 3 email/giờ mỗi email hoặc làm mất bộ đếm sai mã 6 số, (4) DB không được lưu token hay mã gốc, và (5) kẻ xấu spam đăng ký không được đốt sạch hạn mức email miễn phí của người dùng cũ.

## 2. Các kỹ thuật dùng

### 2.1 Xác minh email trước (chưa tạo dòng `users`)
- **Là gì:** Khác với kiểu cũ (tạo tài khoản "chưa xác minh" ngay khi bấm Đăng ký rồi mới gửi mail), LearnOps chỉ ghi một yêu cầu tạm vào bảng `signup_requests` lúc worker gửi thư. Dòng `users` chỉ được tạo ở phiếu 4c2 sau khi người dùng mở link hoặc nhập đúng mã 6 số rồi đặt mật khẩu.
- **Dùng ở đâu trong code:**
  - `SignupService.EnqueueIfWithinBr24Async` chỉ thêm vào `email_outbox`, không thêm `users`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:115-126`
  - `SignupService.RequestSignupAsync` đếm toàn bộ dòng `users` cho trần BR-37 (vì mọi dòng đều là tài khoản thật đã xác minh): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:46-51`
- **Vì sao chọn:** Đáp ứng **FR-01**, **BR-37**, **BR-39**. Không ai tạo trước tài khoản mang email của người khác để chiếm chỗ trong trần 50 tài khoản, và không cần trạng thái "chưa xác minh" hay job dọn tài khoản rác 48 giờ.
- **Đánh đổi:** Phải thêm bảng `signup_requests` và bước 4c2 để chuyển từ yêu cầu tạm sang tài khoản thật.
- **Phương án đã loại:** Tạo `users` ngay với `email_verified_at = null` (bị kẻ xấu chiếm chỗ trần 50 tài khoản và có thể ghi đè mật khẩu của chủ email thật).

### 2.2 Outbox pattern và tạo link/mã ngay lúc gửi (DB không giữ token gốc)
- **Là gì:** Ví dụ đời thường: thay vì viết sẵn mật thư rồi nhét vào hòm thư công cộng chờ bưu tá tới lấy, API chỉ ghi một phiếu yêu cầu ("gửi thư xác minh cho địa chỉ này, bằng tiếng Việt") vào bảng `email_outbox` trong transaction. Khi worker thực sự cầm phiếu đi gửi, *lúc đó* composer mới sinh link ngẫu nhiên và mã 6 số, chỉ lưu bản băm xuống DB rồi đưa thẳng nội dung cho nhà cung cấp email (SMTP/Resend).
- **Dùng ở đâu trong code:**
  - API chỉ xếp `EmailRequest` không có `Payload` (không token, không link, không mã): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:116-123`
  - Worker gọi composer ngay lúc gửi trong `EmailDispatcher.SendAsync`: `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:118-123`
  - Composer `SignupLinkEmail` gọi `SignupRequestFactory.CreateAsync` để tạo token/mã mới và dựng link: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEmails.cs:16-32`
  - Hạn link 24 giờ và hạn mã 15 phút tính từ `now` **lúc gửi**: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:81-82`
- **Vì sao chọn:** Đáp ứng **BR-29**, **TC-106**. Nếu bảng `email_outbox` bị lộ hoặc worker gửi chậm vài phút, kẻ xấu không đọc được link/mã gốc và người dùng vẫn có đủ 24 giờ / 15 phút kể từ lúc email thực sự rời máy chủ. Ngoài ra, nếu đổi tên miền web (`App__PublicUrl`), email đang chờ sẽ tự dùng tên miền mới (ADR-0007).
- **Đánh đổi:** Nếu gửi email bị lỗi mạng rồi worker thử lại, lần soạn sau tạo một dòng `signup_requests` mới (mã lần trước chưa ai nhận nên bị vô hiệu là hợp lý).
- **Phương án đã loại:** Sinh link và mã ngay ở `POST /api/auth/signup` rồi lưu vào `email_outbox.payload` (lộ token trong DB, mất thời gian sống nếu email nằm chờ trong hàng đợi).

### 2.3 Băm SHA-256 cho link dài, nhưng dùng HMAC-SHA256 gắn `id` dòng cho mã 6 số
- **Là gì:** Link token (`sg_` + 32 byte ngẫu nhiên = 256 bit) dài đến mức không thể dò thử được nên băm SHA-256 trần là đủ. Ngược lại, mã 6 số chỉ có **1.000.000** khả năng (`000000`–`999999`): nếu băm SHA-256 trần thì ai lộ DB chỉ cần chạy vòng lặp 1 triệu lần (chưa tới 1 giây) là biết mã gốc! **HMAC-SHA256** trộn thêm khóa bí mật `Auth__CodeHmacKey` (chỉ nằm ở biến môi trường, không ở trong DB) **và** chuỗi `"{id dòng}:{mã}"`, khiến hai dòng trùng mã 6 số vẫn ra hash khác nhau và lộ DB mà thiếu khóa thì không dò được mã.
- **Dùng ở đâu trong code:**
  - Sinh token `sg_` + base64url(32 byte), mã 6 số bằng `RandomNumberGenerator.GetInt32`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCrypto.cs:12-16`
  - Băm token bằng SHA-256, băm mã bằng `HMACSHA256(key, $"{signupRequestId}:{code}")`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCrypto.cs:18-26`
  - Kiểm `Auth__CodeHmacKey` tối thiểu 32 byte base64 khi khởi động (không in giá trị khóa vào lỗi): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupOptions.cs:38-51`
- **Vì sao chọn:** Đáp ứng **BR-45**, **TC-106**. Gắn `id` dòng vào HMAC còn chặn kiểu tấn công chép `code_hash` từ dòng này sang dòng khác trong DB.
- **Đánh đổi:** Phải quản lý thêm một biến bí mật `Auth__CodeHmacKey`; nếu đổi khóa đột ngột thì mọi mã 6 số đang chờ (sống 15 phút) sẽ không kiểm được.
- **Phương án đã loại:** SHA-256 trần cho mã 6 số (dò hết 1 triệu mã trong chớp mắt nếu lộ DB).

### 2.4 Khóa giao dịch `pg_advisory_xact_lock` theo email
- **Là gì:** Hãy tưởng tượng một quầy vé: mỗi email có một ổ khóa riêng mang tên nó. Khi 2 request đăng ký cho cùng email (kể cả `A@example.com` và `a@example.com`) đến cùng lúc, PostgreSQL bắt request thứ 2 xếp hàng chờ ngay ở `pg_advisory_xact_lock` cho tới khi request thứ 1 commit transaction xong. Khóa tự nhả ngay khi transaction commit hoặc rollback nên không bao giờ bị "treo khóa" nếu API sập giữa chừng.
- **Dùng ở đâu trong code:**
  - Tạo khóa 64-bit tách biệt theo `scope` (`signup-outbox` và `signup-request`) và email đã chuyển chữ thường (khớp cột `citext`): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCrypto.cs:32-37`
  - Khóa khi đếm và xếp `email_outbox` (BR-24): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:76-83`
  - Khóa khi đọc dòng cũ, chép bộ đếm, vô hiệu mã cũ và chèn `signup_requests` mới: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:31-35`
- **Vì sao chọn:** Ngăn 2 request cùng email cùng thấy "2 dòng trong giờ" rồi cùng xếp thêm thành **4 dòng** (vượt BR-24 = 3), và ngăn 2 worker chạy gần nhau cùng đọc bộ đếm cũ khi tạo `signup_requests`.
- **Đánh đổi:** Hai thao tác của *cùng* một email chạy tuần tự (không đáng kể). Đếm BR-24 theo **IP** không khóa để đơn giản, nên chấp nhận có thể lệch vài email nếu nhiều email khác nhau từ cùng IP đua đúng cùng mili-giây (vẫn còn rate limit 5 lần/giờ mỗi IP chặn trước).
- **Phương án đã loại:** `SELECT ... FOR UPDATE` (chưa có dòng nào để khóa khi email đăng ký lần đầu); kiểm đếm ngoài transaction (dính race condition, đã chứng minh bằng thử ngược: 3 thành 4).

### 2.5 Chép bộ đếm sai xuyên các lần gửi lại, vô hiệu mã cũ nhưng giữ link cũ
- **Là gì:** Khi người dùng bấm "Gửi lại", nếu ta tạo dòng mới với `code_attempts = 0`, kẻ xấu chỉ cần bấm Gửi lại là được thử mã lại từ đầu không giới hạn! Vì vậy `SignupRequestFactory` luôn đọc dòng `signup_requests` mới nhất của email, **chép** 4 trường đếm/khóa sang dòng mới (nhưng đặt `code_attempts = 0` nếu đã hết khóa và đặt `code_fails_24h = 0`, `code_fails_since = null` nếu đã qua 24 giờ), rồi đặt `code_expires_at = now` cho mọi mã cũ. Riêng `expires_at` (link 24 giờ) **không bị sửa** để link trong email cũ vẫn bấm được nếu email mới đến chậm.
- **Dùng ở đâu trong code:**
  - Đọc dòng mới nhất (sắp theo `CreatedAt` rồi `Id` Version 7 làm tiêu chí phụ khi trùng thời điểm): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:38-42`
  - Vô hiệu mã cũ (`CodeExpiresAt > now` → `now`) mà không chạm `ExpiresAt`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:46-49`
  - Quy tắc chép và reset bộ đếm khi hết hạn khóa / hết cửa sổ 24 giờ: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:94-127`
- **Vì sao chọn:** Đáp ứng **BR-39**, **BR-45** và note của bảng `signup_requests` trong `docs/erd.dbml`.
- **Đánh đổi:** Giữ nhiều dòng `signup_requests` cho cùng email thay vì ghi đè 1 dòng — nhưng nhờ vậy link cũ vẫn còn hạn đủ 24 giờ và job nền (BR-36) sẽ dọn sau khi hết hạn.
- **Phương án đã loại:** Ghi đè dòng cũ (làm hỏng link trong email thứ nhất khi email thứ hai vào spam); không chép bộ đếm (bấm Gửi lại là xóa sạch số lần sai).

### 2.6 Phản hồi giống nhau để không dò email (chống enumeration)
- **Là gì:** Dù email là (1) email mới chưa từng đăng ký, (2) email đã có tài khoản (khác hoa thường như `A@...` vs `a@...`), hay (3) đã vượt giới hạn BR-24 (3/giờ/email hoặc 10/giờ/IP), API đều trả đúng **`202 Accepted`** với cùng 2 trường `{ codeExpiresAt, resendAvailableAt }`. Khi đủ 50 tài khoản (BR-37), API trả **`403 signup_closed`** giống hệt nhau cho mọi email. Thậm chí với email đã có tài khoản, worker **vẫn ghi một dòng `signup_requests`** với `token_hash` và `code_hash` ngẫu nhiên không gửi cho ai để phiếu 4c2 (nhập mã 6 số) phản hồi giống hệt email mới.
- **Dùng ở đâu trong code:**
  - Trả `403 signup_closed` trước khi tra email tồn tại: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:46-51`
  - Vượt BR-24 vẫn trả 202 không xếp email: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:85-109`
  - Trả cùng `SignupResponse` ở cả 3 nhánh: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:62-66`
  - So `users.email` không phân biệt hoa thường (`citext`) và không lọc `status`, chọn `AlreadyRegistered` kèm `UserId`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:111-123`
  - Dòng `signup_requests` giả cho `AlreadyRegistered` (hash từ 32 byte ngẫu nhiên): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:63-68`
  - Email báo đã có tài khoản chỉ chứa link đăng nhập và quên mật khẩu: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEmails.cs:36-61`
- **Vì sao chọn:** Đáp ứng **BR-02**, **BR-20**, **BR-24**, **BR-37**, **BR-45**, **TC-05c**, **TC-79**, **TC-95**.
- **Đánh đổi:** Người dùng gõ nhầm email cũ sẽ thấy màn hình "kiểm tra hộp thư" thay vì báo ngay "email đã tồn tại" — họ sẽ biết khi mở hộp thư. Đổi lại kẻ xấu không quét được danh sách email của người dùng LearnOps.
- **Phương án đã loại:** Trả `409 already_registered` ngay ở `POST /api/auth/signup` (lộ toàn bộ email đã đăng ký).

### 2.7 Hạn mức email dùng chung để dành chỗ cho người đã có tài khoản (`IEmailQuota`)
- **Là gì:** Gói miễn phí Resend chỉ cho **100 email/ngày UTC** và **3.000 email/tháng UTC**. Để tránh bot đăng ký giả đốt sạch hạn mức khiến người dùng cũ không đặt lại được mật khẩu, LearnOps tách riêng **30 email/ngày** cuối và **100 email/tháng** cuối. API chỉ đọc trạng thái này qua contract `IEmailQuota` (nếu loại đăng ký bị chặn thì trả `429 email_quota_exhausted` kèm `Retry-After` tới 00:00 UTC hôm sau hoặc đầu tháng sau), còn `EmailDispatcher` dùng chung đúng hàm tính đó và giữ riêng phần tác dụng phụ `DeferNoticesAsync`.
- **Dùng ở đâu trong code:**
  - Contract chỉ đọc trong `Platform/Contracts` (giữ ranh giới module ADR-0001): `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailQuota.cs:1-20`
  - Cài đặt `EmailQuota.EvaluateAsync` dùng chung: `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs:8-60`
  - `EmailDispatcher` gọi `EmailQuota.EvaluateAsync` rồi mới `DeferNoticesAsync`: `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:86-95`
  - `SignupService` kiểm `quota.IsBlocked(EmailKind.SignupLink)` và ghi log cảnh báo (không ghi email): `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:53-60`
  - `SignupEndpoints` gắn cả header HTTP `Retry-After` lẫn JSON `retryAfterSeconds`: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs:55-58`
- **Vì sao chọn:** Đáp ứng **BR-29**, **BR-44**, **TC-134**. Khi chạm trần đăng ký 70/ngày, người dùng cũ vẫn gửi được `ResetPassword` và cảnh báo bảo mật.
- **Đánh đổi:** `RequestSignupAsync` kiểm `IEmailQuota` không giữ `QuotaLockKey` (tránh chặn lẫn nhau với worker); nếu 2 request đua đúng email thứ 70 thì worker vẫn kiểm lại dưới khóa và chỉ gửi 1 email, email còn lại nằm chờ.
- **Phương án đã loại:** Chép lại logic đếm hạn mức trong module `Accounts` (trùng code và phá ranh giới module ADR-0001); dùng `503` khi hết hạn mức (BFF coi 502/503 là API đang ngủ và tự gửi lại theo BR-43).

### 2.8 Giới hạn IP 5 lần/giờ, gộp IPv6 `/64` và kiểm `request_ip <<= cidr`
- **Là gì:** Ngoài bộ đếm 10 email/giờ theo IP trong DB (BR-24, tính chung với đặt lại mật khẩu), endpoint đăng ký có thêm lớp chắn nhanh trên RAM: tối đa **5 request/giờ mỗi IP** (BR-40). Địa chỉ IPv6 được gộp theo dải `/64` cả trên RAM (`ClientIp.ToLimitKey`) lẫn trong PostgreSQL (`request_ip <<= '2001:db8:1:2::/64'::inet`) để đổi 64 bit cuối không né được giới hạn.
- **Dùng ở đâu trong code:**
  - Policy `signup-ip` (5 lần/giờ, bỏ qua khi thiếu IP để endpoint trả 500): `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:15-19`, `53-67`
  - Gắn policy vào endpoint: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs:61`
  - Đếm `request_ip <<= {networkCidr}::inet` với `/32` cho IPv4 và `/64` cho IPv6: `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:94-103`, `128-133`
- **Vì sao chọn:** Đáp ứng **ADR-0004**, **BR-40**, **BR-47**, **TC-108**, **TC-110**.
- **Đánh đổi:** Bộ đếm `signup-ip` nằm trong RAM nên mất khi API ngủ dậy trên Render (chỉ đúng với tối đa 1 bản API ở đợt 1); bù lại giới hạn BR-24 trong PostgreSQL vẫn bền.

## 3. Các kỹ thuật kết hợp với nhau thế nào

```mermaid
sequenceDiagram
  autonumber
  participant F as BFF
  participant R as RateLimiter (signup-ip)
  participant E as SignupEndpoints
  participant S as SignupService
  participant T as TurnstileVerifier
  participant Q as EmailQuota
  participant D as PostgreSQL
  participant W as EmailDispatcher + Composer

  F->>R: POST /api/auth/signup (X-LearnOps-Client-IP)
  Note over R: Gộp IPv6 /64 (2.8) · 5/giờ/IP
  alt Quá 5 lần/giờ
    R-->>F: 429 rate_limited + Retry-After
  else Còn lượt (hoặc thiếu IP)
    R->>E: Chuyển vào endpoint
    alt Thiếu IP thật
      E-->>F: 500 internal_error + log cảnh báo
    else email/language sai dạng
      E-->>F: 400 validation_failed
    else Hợp lệ
      E->>S: RequestSignupAsync
      S->>T: VerifyAsync (bắt buộc, timeout 3s)
      alt Failed
        S-->>F: 403 turnstile_required
      else Passed hoặc Unavailable (log)
        S->>D: COUNT(*) users
        alt >= Signup__MaxAccounts (2.1)
          S-->>F: 403 signup_closed (giống nhau mọi email)
        else Còn chỗ
          S->>Q: GetStateAsync (chỉ đọc — 2.7)
          alt SignupLink bị chặn (70/100 ngày, 2900/3000 tháng)
            S-->>F: 429 email_quota_exhausted + Retry-After
          else Còn hạn mức
            S->>D: BEGIN + pg_advisory_xact_lock(email) (2.4)
            S->>D: Đếm BR-24 theo email (<=3) & request_ip <<= cidr (<=10)
            opt Chưa vượt BR-24
              S->>D: Tra users.email (citext) -> INSERT email_outbox (payload=null — 2.2)
            end
            S->>D: COMMIT
            S-->>F: 202 { codeExpiresAt, resendAvailableAt } (2.6)
          end
        end
      end
    end
  end

  Note over W,D: Sau khi commit, worker nhận việc và soạn nội dung
  W->>D: BEGIN + pg_advisory_xact_lock(email) (2.4)
  W->>D: Đọc dòng cũ, vô hiệu code_expires_at cũ (giữ expires_at — 2.5)
  W->>D: Sinh token sg_ (SHA-256) + mã 6 số (HMAC id:code — 2.3) hoặc hash ngẫu nhiên (2.6)
  W->>D: INSERT signup_requests + COMMIT
  W->>W: Dựng HTML/text (EmailRenderer) và gửi qua SMTP/Resend
```

Thiếu một kỹ thuật thì các kỹ thuật còn lại không đủ bảo vệ:
- Có phản hồi `202` giống nhau nhưng **không tạo dòng `signup_requests` giả** cho email đã có → bước nhập mã (4c2) làm lộ ngay email đã tồn tại.
- Có khóa `pg_advisory_xact_lock` khi xếp outbox nhưng **không chép bộ đếm** khi gửi lại → bấm Gửi lại là xóa sạch số lần nhập sai mã 6 số.
- Có chép bộ đếm nhưng **vô hiệu luôn `expires_at` của link cũ** → người dùng bấm link trong email thứ nhất (đến chậm) sẽ báo hỏng, trái BR-39.
- Có lưu `code_hash` nhưng **dùng SHA-256 trần hoặc bỏ `id` dòng** → lộ DB là dò ra mã 6 số hoặc tráo hash giữa hai dòng.
- Có hạn mức 100/ngày ở worker nhưng **không có `IEmailQuota` ở API** → vẫn xếp rác vào outbox và không báo `429 email_quota_exhausted` kèm `Retry-After`.

## 4. Đi theo code
Đọc theo thứ tự sau để nắm luồng từ ngoài vào trong:
1. `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailQuota.cs`: contract hỏi hạn mức email giữa các module.
2. `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs` & `EmailDispatcher.cs`: tách logic tính hạn mức chỉ đọc dùng chung.
3. `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailComposer.cs` & `Email/EmailRenderer.cs`: thêm trường nút bấm tùy chọn (`ActionUrl`, `ActionLabel`, `FooterParagraphs`), mã hóa HTML.
4. `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs` & `Common/Errors/ApiError.cs`: policy `signup-ip` và mã lỗi `signup_closed`, `email_quota_exhausted`.
5. `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupPolicy.cs` & `SignupOptions.cs`: hằng số và kiểm `Auth__CodeHmacKey`, `App__PublicUrl`, `Signup__MaxAccounts` khi khởi động.
6. `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCrypto.cs`: sinh token `sg_`, mã 6 số, SHA-256, HMAC gắn `id` dòng, khóa advisory lock 64-bit.
7. `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs`: luồng kiểm Turnstile → BR-37 → BR-29 → BR-24 trong transaction có khóa → xếp outbox.
8. `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs` & `SignupEmails.cs`: tạo `signup_requests` lúc worker gửi, chép bộ đếm, vô hiệu mã cũ, giữ link cũ, dựng email `SignupLink` và `AlreadyRegistered`.
9. `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs` & `Login/LoginEndpoints.cs`: validate đầu vào (dùng lại `LoginEndpoints.IsValidEmail`), gắn header `Retry-After`.
10. `apps/api/tests/LearnOps.Api.Tests/SignupTests.cs` & `SignupOptionsTests.cs`: các bài test tích hợp Postgres thật và kiểm cấu hình khởi động.

## 5. Lỗi hay gặp

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Bỏ `pg_advisory_xact_lock` khi đếm BR-24 | Hai request cùng email chạy song song cùng thấy 2 rồi xếp thành 4 email/giờ | `Hai_request_cung_email_song_song_khi_da_co_2_dong_chi_them_1_dong` |
| Quên chép bộ đếm sai sang dòng `signup_requests` mới | Bấm "Gửi lại" làm reset `code_attempts`, cho dò mã vô hạn | `Gui_lai_vo_hieu_ma_cu_giu_link_cu_va_chep_bo_dem_sang_dong_moi` |
| Vô hiệu nhầm `expires_at` thay vì `code_expires_at` (hoặc quên vô hiệu mã cũ) | Link cũ hỏng trái BR-39, hoặc cả mã cũ lẫn mã mới cùng dùng được | `Gui_lai_vo_hieu_ma_cu_giu_link_cu_va_chep_bo_dem_sang_dong_moi` |
| Quên reset `code_attempts` khi hết khóa / `code_fails_24h` khi quá 24 giờ | Người dùng bị giữ số lần sai cũ mãi sau khi hết phạt | `Dong_cu_het_han_khoa_va_het_cua_so_24h_thi_reset_bo_dem_khi_chep` |
| Băm mã 6 số không gắn `id` dòng (hoặc dùng SHA-256 trần) | Lộ DB dò được mã hoặc tráo `code_hash` giữa các dòng | `TC106_Link_va_ma_chi_tao_luc_gui_DB_chi_luu_hash_va_han_tinh_tu_luc_gui` |
| Không kiểm `IEmailQuota` trước khi xếp hàng | Vẫn xếp email đăng ký khi đã hết 70/100 ngày hoặc 2900/3000 tháng | `TC134_Het_70_email_dang_ky_hom_nay_tra_429_va_retryAfterSeconds_den_00_UTC`, `Het_100_email_hom_nay_tra_429_email_quota_exhausted`, `Het_han_muc_thang_tra_429_retryAfterSeconds_den_dau_thang_sau` |
| Đặt sai trần `signup-ip` (vd: 6 thay vì 5) | Vượt giới hạn BR-40 | `TC108_Cung_IP_qua_5_lan_trong_1_gio_lan_6_tra_429_va_khong_ghi_outbox` |
| Không gộp IPv6 `/64` khi kiểm BR-24 hoặc `signup-ip` | Đổi 64 bit cuối né được cả giới hạn IP trong RAM lẫn DB | `TC110_Da_co_10_dong_outbox_cung_dai_IPv6_64_thi_chan_nhung_dai_khac_van_them_dong`, `TC108_IPv6_cung_dai_64_dung_chung_gioi_han_5_lan_moi_gio` |
| Trả khác JSON giữa email mới, email đã có hoặc đủ chỗ | Kẻ xấu dò được email nào đã có tài khoản | `TC05c_TC79_Email_da_co_tai_khoan_phan_hoi_y_het_email_moi_va_van_ghi_signup_requests_ngau_nhien`, `TC95_Du_cho_MaxAccounts_ca_email_moi_va_email_da_co_deu_403_cung_JSON` |
| Ghi email, link token, mã 6 số, IP đầy đủ hoặc khóa HMAC vào log | Lộ bí mật qua log (NFR-07) | `AssertLogsDoNotContain(...)` trong `SignupTests.cs` và kiểm log trong `TC134` |
| Khởi động được khi thiếu/ngắn `Auth__CodeHmacKey` hoặc URL `http://` ngoài Development | Mã yếu hoặc gửi link đăng ký không mã hóa trên production | `SignupOptionsTests` |

## 6. Câu hỏi tự kiểm

1. **Vì sao LearnOps chưa tạo dòng `users` ngay ở `POST /api/auth/signup`?**
   <details><summary>Đáp án</summary>
   Để người chưa chứng minh mở được hộp thư không thể chiếm email của người khác hoặc chiếm hết trần 50 tài khoản (BR-37, BR-39). Chỉ người mở được link hoặc nhập đúng mã 6 số rồi đặt mật khẩu ở bước 4c2 mới tạo dòng `users`.
   </details>

2. **Tại sao link và mã 6 số không được sinh ngay ở `POST /api/auth/signup` rồi lưu vào `email_outbox.payload`?**
   <details><summary>Đáp án</summary>
   Vì `email_outbox` không được lưu token/mã gốc (nếu lộ bảng outbox là lộ toàn bộ link đăng ký đang chờ), và hạn 24 giờ / 15 phút phải tính từ lúc worker thực sự gửi email chứ không bị hao hụt khi email nằm chờ trong hàng đợi (BR-29).
   </details>

3. **Vì sao link token chỉ cần SHA-256 trần, còn mã 6 số phải dùng HMAC-SHA256 kèm `"{id dòng}:{mã}"`?**
   <details><summary>Đáp án</summary>
   Link token có 256 bit ngẫu nhiên nên không thể dò thử. Mã 6 số chỉ có 1 triệu khả năng: SHA-256 trần bị dò hết chưa tới 1 giây nếu lộ DB. HMAC thêm khóa bí mật phía máy chủ (không nằm trong DB) để chống dò offline, và gắn `id` dòng để không tráo `code_hash` giữa hai yêu cầu đăng ký.
   </details>

4. **Chuyện gì xảy ra nếu bỏ `pg_advisory_xact_lock` trong `SignupService.EnqueueIfWithinBr24Async`?**
   <details><summary>Đáp án</summary>
   Khi đã có 2 dòng trong giờ và 2 request cùng email chạy song song, cả hai cùng đếm thấy 2 (< 3) rồi cùng chèn thêm dòng mới, thành 4 dòng — vượt trần BR-24.
   </details>

5. **Vì sao khi gửi lại email, ta phải chép bộ đếm sai từ dòng trước và vô hiệu mã cũ nhưng KHÔNG vô hiệu link cũ?**
   <details><summary>Đáp án</summary>
   Chép bộ đếm để kẻ xấu không thể bấm Gửi lại nhằm xóa sạch số lần nhập sai mã 6 số. Vô hiệu mã cũ để chỉ mã mới nhất có hiệu lực. Giữ link cũ đủ 24 giờ vì email đến chậm vẫn cần dùng được link trước đó (link nào hoàn tất trước tạo tài khoản, link kia báo đã có tài khoản — BR-39).
   </details>

6. **Vì sao `POST /api/auth/signup` vẫn trả 202 giống hệt nhau và worker vẫn tạo `signup_requests` cho email đã có tài khoản?**
   <details><summary>Đáp án</summary>
   Để kẻ xấu không phân biệt được email nào đã đăng ký: trả 202 giống nhau chặn dò email ở bước 1; ghi dòng `signup_requests` với hash ngẫu nhiên chặn dò email ở bước nhập mã 6 số (4c2 — BR-45).
   </details>

7. **Tại sao lại chừa riêng 30 email/ngày và 100 email/tháng khỏi đăng ký?**
   <details><summary>Đáp án</summary>
   Với gói free 100 email/ngày và 3.000/tháng, nếu kẻ xấu spam đăng ký làm cạn hạn mức thì người dùng thật đã có tài khoản sẽ không nhận được email đặt lại mật khẩu hoặc cảnh báo bảo mật (BR-29).
   </details>

8. **(Phỏng vấn) Nếu tải đăng ký tăng 100 lần và API chạy 4 bản song song, chỗ nào sẽ sai hoặc nghẽn đầu tiên, và bạn cải tiến thế nào?**
   <details><summary>Đáp án</summary>
   Ba điểm: (1) rate limit `signup-ip` nằm trong RAM từng tiến trình sẽ sai trước (4 bản × 5/giờ = 20/giờ) — cần chuyển kho đếm ra Redis hoặc bảng Postgres dùng chung; (2) `COUNT(*) users` và `COUNT(*) email_outbox` không dùng khóa `QuotaLockKey` sẽ gặp race lớn hơn ở mốc 50 user và mốc 70 email/ngày — cần tách bộ đếm tổng hợp (counter row) hoặc Redis, giữ kiểm tra cuối trong transaction ở bước tạo tài khoản; (3) với `request_ip <<= cidr`, khi outbox lớn cần index GiST `inet_ops` thay vì B-tree `(request_ip, created_at)` thông thường để tránh quét bảng.
   </details>

## 7. Tài liệu tham khảo
- [PostgreSQL Documentation – Advisory Locks (`pg_advisory_xact_lock`)](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
- [PostgreSQL Documentation – Network Address Operators (`<<=`)](https://www.postgresql.org/docs/current/functions-net.html)
- [RFC 2104 – HMAC: Keyed-Hashing for Message Authentication](https://datatracker.ietf.org/doc/html/rfc2104)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [OWASP Authentication Cheat Sheet – Account Enumeration](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#authentication-and-error-messages)
- [Microsoft Learn – Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [Microsoft Learn – Options validation in ASP.NET Core (`IStartupValidator`)](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/options#options-validation)
- Tài liệu nội bộ: `docs/api/xac-thuc/dang-ky.md`, `docs/srs.md` (FR-01, UC-01, BR-02, BR-24, BR-29, BR-37, BR-39, BR-40, BR-44, BR-45, BR-46, BR-47, NFR-07), `docs/erd.dbml` (`signup_requests`, `email_outbox`, `users`), `docs/adr/0004-truyen-ip-that.md`, `docs/adr/0006-ha-tang-render.md`, `docs/adr/0007-ten-mien-email.md`.
