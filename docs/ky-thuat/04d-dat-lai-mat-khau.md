# 04d – Quên mật khẩu, kiểm link và đặt mật khẩu mới

Phiếu: [4d](../quy-trinh/phieu/4d-dat-lai-mat-khau.md). Đọc trước: [04c1](04c1-yeu-cau-dang-ky.md), [04c2](04c2-hoan-tat-dang-ky.md), [bản đồ học](README.md).
Spec: [quên mật khẩu](../api/xac-thuc/quen-mat-khau.md); [kiểm link](../api/xac-thuc/kiem-link-dat-lai.md); [đặt mật khẩu mới](../api/xac-thuc/dat-lai-mat-khau.md).

## 0. Tóm tắt trong 3 dòng
- Chức năng làm ba API đặt lại mật khẩu. API xin link trả `202`. API kiểm link chỉ đọc. API hoàn tất đổi mật khẩu và tự đăng nhập.
- Kỹ thuật chính gồm hàng đợi outbox (bảng lưu việc gửi email), đóng băng AES-256-GCM và `pg_advisory_xact_lock`. Luồng còn dùng `UPDATE` có điều kiện, HIBP và `link-ip` 30 lần/phút.
- Bước hoàn tất chạy trong một transaction (giao dịch cơ sở dữ liệu). API đổi mật khẩu, vô hiệu link, thu hồi phiên cũ, mở khóa, hủy email chờ gửi và tạo phiên mới cùng lúc.

## 1. Chức năng này làm gì (nghiệp vụ)

### Ví dụ xuyên suốt
Lúc `10:00`, Lộc (`loc@example.com`) đang đăng nhập trên laptop (IP 1) và điện thoại (IP 2). Lộc gõ sai mật khẩu 5 lần ở IP 1 nên bị khóa 15 phút (`423`).

Lúc `10:05`, Lộc mở trang Quên mật khẩu trên máy thứ ba (IP 3). Lộc vượt xác nhận chống bot Turnstile rồi gửi email. API trả `202` rỗng dù email có tài khoản hay chưa (FR-10, UC-03 – Use Case ca sử dụng 03, TC-47).

Tiến trình nền (worker) lấy dòng `ResetPassword` (ưu tiên 1) trong bảng `email_outbox`. Worker tạo link `https://learnops.test/reset-password?token=pr_...` hạn 30 phút (tới `10:35`). Thư gửi theo ngôn ngữ `users.ui_language` (BR-29).

Lúc `10:06`, Lộc xin thêm link L2. Link cũ L1 lập tức chết (`410`). Link mới L2 sống tới `10:36`.

Lúc `10:07`, Lộc xin lần thứ ba tạo link L3 làm L2 chết ngay; L3 sống tới `10:37`. Tới lần thứ tư lúc `10:08`, API vẫn trả `202` nhưng không xếp thêm thư (BR-24).

Lúc `10:10`, bộ quét liên kết của hộp thư và trình duyệt cùng mở L3. API kiểm link trả `200` kèm email che `lo***@example.com` và hạn `10:37`. Thao tác này không làm mất link (TC-49).

Cũng lúc `10:10`, Lộc gửi mật khẩu mới kèm token L3. Mật khẩu dài 8 đến 128 ký tự và chưa lộ trên HIBP (kho mật khẩu bị rò rỉ). API trả `200` kèm token mới để tự đăng nhập ở IP 3. Hai phiên ở IP 1 và IP 2 bị thu hồi ngay. Khóa `423` ở IP 1 cũng được xóa (TC-48, TC-03d).

### Các quy tắc nghiệp vụ chính
- **Chặn dò email bằng `202` giống hệt (FR-10, BR-24, TC-47).** Phản hồi giống nhau cho email có thật, không có thật và vượt hạn mức. Quy tắc này ngăn kẻ xấu dò xem email nào đã đăng ký.
- **Tính chung BR-24 với đăng ký (BR-24).** Mỗi email tối đa 3 lần/giờ. Mỗi IP gộp mạng IPv6 `/64` tối đa 10 lần/giờ. Cách này chặn spam hộp thư và chặn lách hạn mức bằng cách gửi xen kẽ.
- **Tách riêng 30 email đặt lại mỗi ngày (BR-29, TC-134).** Mỗi ngày UTC có 100 email; đăng ký chỉ được dùng 70. Tháng có 3.000 email; 100 email cuối dành cho đặt lại và cảnh báo bảo mật. Khi hết 100/100, API trả `429 email_quota_exhausted` kèm `Retry-After`. Người quên mật khẩu nhờ vậy không bị kẹt khi đăng ký tăng đột biến.
- **Vẫn gửi link cho tài khoản `PendingDeletion` (FR-09, quyết định Lộc duyệt 22/12/2026).** Chủ tài khoản chờ xóa cần đăng nhập lại trong 7 ngày để hủy xóa. Chặn đặt lại mật khẩu sẽ khiến họ mất quyền hủy.
- **Link mới vô hiệu mọi link đặt lại cũ.** Chỉ link mới nhất còn sống. Quy tắc này thu hẹp rủi ro nếu thư cũ lọt vào tay người khác.
- **Giới hạn `link-ip` 30 lần/phút (BR-40, TC-151).** Giới hạn tính theo IP gộp IPv6 `/64`, dùng chung cho 5 API link, mã và token hoàn tất (completion token). Cơ chế này cản kẻ xấu thử token hàng loạt.
- **Kiểm độ dài và HIBP (BR-01, BR-03, TC-152).** Mật khẩu phải dài 8 đến 128 ký tự. API dùng k-anonymity (chỉ gửi 5 ký tự đầu băm SHA-1 – Secure Hash Algorithm 1). Nếu HIBP lỗi, API cho qua (fail open) kèm log cảnh báo để không chặn người dùng.
- **Bắt buộc Turnstile khi xin link (BR-46).** Thiếu hoặc sai token bị trả `403`. Nếu Turnstile lỗi hoặc quá 3 giây, API cho qua kèm log cảnh báo. Quy tắc này chặn bot đốt hết 30 email đặt lại mỗi ngày.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  participant B as BFF
  participant A as API
  participant D as PostgreSQL
  participant T as Turnstile
  participant W as EmailDispatcher
  participant H as HIBP
  B->>A: POST /api/auth/password-reset (email, turnstileToken)
  A->>T: Kiểm token Turnstile (tối đa 3 giây)
  A->>D: Đọc hạn mức email BR-29
  A->>D: BEGIN; advisory lock theo email; kiểm BR-24; nếu có user thì ghi email_outbox; COMMIT
  A-->>B: 202 rỗng (giống hệt mọi email)
  W->>D: Nhận dòng email_outbox (status = sending, claimed_until)
  W->>D: BEGIN; HoldClaimAsync; advisory lock theo user_id; hết hạn link cũ; thêm one_time_tokens; COMMIT
  W->>W: Mã hóa nội dung AES-256-GCM và gửi email
  B->>A: GET /api/auth/password-reset/links/{token}
  A->>D: Đọc one_time_tokens + users theo SHA-256 (chỉ đọc)
  A-->>B: 200 email đã che + expiresAt / 410 link_expired
  B->>A: POST /api/auth/password-reset/complete (token, password, userAgent)
  A->>D: Đọc token + user theo SHA-256 (tìm trước HIBP)
  A->>H: Gửi 5 ký tự đầu SHA-1 (tối đa 3 giây)
  A->>A: Băm mật khẩu PBKDF2 ngoài transaction
  A->>D: BEGIN; UPDATE used_at; UPDATE users; thu hồi sessions; vô hiệu refresh_tokens; xóa login_lockouts; hết hạn link khác; hủy email chờ gửi; tạo session mới; COMMIT
  A-->>B: 200 LoginResponse (tự đăng nhập)
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | Endpoint | Kiểm IP khác null, kiểm email (tối đa 254 ký tự), gọi service | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs:15-55` | Thiếu IP trả `500 internal_error`; email sai trả `400 validation_failed` |
| 2 | Service | Chuẩn hóa IPv4-mapped, kiểm Turnstile bắt buộc | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:34-39` | Token thiếu hoặc sai trả `403 turnstile_required`; dịch vụ lỗi thì cho qua kèm log |
| 3 | Service | Kiểm hạn mức ngày/tháng BR-29 cho `EmailKind.ResetPassword` | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:41-48` | Hết 100/100: trả `429 email_quota_exhausted` kèm `Retry-After` |
| 4 | Service | Khóa `pg_advisory_xact_lock` chung với đăng ký, kiểm BR-24, xếp outbox (`payload = null`) | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:50-79` | Vượt 3/giờ/email, 10/giờ/IP hoặc thiếu user: vẫn trả `202` rỗng |
| 5 | Composer | Khóa `HoldClaimAsync`, khóa theo `user_id`, vô hiệu link cũ, chèn `one_time_tokens` hạn 30 phút | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs:36-69` | Mất quyền giữ việc: rollback và ném `EmailClaimLostException`, không gửi thư |
| 6 | Endpoint | Gắn `Referrer-Policy: no-referrer`, giới hạn `link-ip` 30 lần/phút, kiểm link chỉ đọc | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs:57-81` | Quá 30/phút trả `429 rate_limited`; link sai, hết hạn hoặc đã dùng trả `410 link_expired` |
| 7 | Service | Tìm token hợp lệ trước khi gọi HIBP để chặn token rác | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:115-149` | Mật khẩu lộ trả `400 password_pwned`, link chưa bị tiêu thụ |
| 8 | Service | Băm PBKDF2 ngoài transaction để không giữ khóa DB lâu | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:152-162` | Giảm tối đa thời gian giữ khóa dòng ở transaction kế |
| 9 | Service | Một transaction: cập nhật `used_at`, `users`, thu hồi `sessions`, vô hiệu `refresh_tokens`, xóa `login_lockouts`, hết hạn token khác, hủy email đặt lại `queued`/`deferred`, tạo session mới | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:164-223` | Bất kỳ bước nào lỗi (kể cả tạo phiên): rollback toàn bộ, giữ mật khẩu cũ, link và email chờ gửi |

### Các nhánh lỗi chính
- Thiếu `X-LearnOps-Client-IP` trên cả 3 API. Trả `500 internal_error` kèm log cảnh báo; người dùng thấy lỗi hệ thống.
- Email rỗng, sai dạng hoặc dài hơn 254 ký tự. Trả `400 validation_failed` (`errors.email`); form báo lỗi tại ô email.
- Token Turnstile thiếu hoặc sai. Trả `403 turnstile_required`, không ghi outbox; trình duyệt hiện thử thách chống bot (BR-46).
- Hết phần 30 email đặt lại (100/100 email/ngày UTC). Trả `429 email_quota_exhausted` kèm `Retry-After`; trình duyệt báo thử lại sau (BR-29).
- Quá 30 request/phút mỗi IP khi trộn 5 API link. Trả `429 rate_limited` kèm `Retry-After`; trình duyệt báo thử lại sau (BR-40, TC-151).
- Thiếu `token` hoặc mật khẩu dưới 8, trên 128 ký tự. Trả `400 validation_failed`, link chưa mất; form báo lỗi nhập liệu (BR-01, TC-152).
- Token không có, hết hạn 30 phút, đã dùng hoặc bị link mới thay. Trả `410 link_expired` trước khi gọi HIBP; trình duyệt hiện nút xin link mới (TC-49).
- Mật khẩu nằm trong danh sách lộ HIBP. Trả `400 password_pwned`, link chưa mất; trình duyệt yêu cầu chọn mật khẩu khác (BR-03).

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetPolicy.cs` | Chứa các hằng số: tiền tố `pr_`, 32 byte ngẫu nhiên, hạn 30 phút, tối đa 200 ký tự, phạm vi khóa | 1 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetModels.cs` | Khai báo record request, response và result wrapper cho 3 API | 2 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEmailTexts.cs` | Lớp neo tài nguyên chuỗi email song ngữ (kèm `.resx` và `.en.resx`) | 3 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs` | Composer tạo link đặt lại lúc gửi, kiểm `HoldClaimAsync`, vô hiệu link cũ rồi lưu hash mới | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs` | Xử lý 3 nghiệp vụ: yêu cầu link, kiểm link chỉ đọc, đặt mật khẩu mới trong một transaction | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs` | Ánh xạ 3 route, kiểm IP, validate đầu vào, gắn `Referrer-Policy` và `link-ip` | 6 |
| `apps/api/tests/LearnOps.Api.Tests/PasswordResetTests.cs` | Bộ 25 test tích hợp trên Postgres riêng, gồm tranh chấp, rollback, hủy email chờ gửi, gửi lại ADR-0008, mốc biên | 7 |

### File của phiếu trước đã sửa
- `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:84`, `108-137`. Tách `internal static IsWithinBr24Async` để đăng ký và đặt lại dùng chung câu đếm BR-24 (3/giờ/email, 10/giờ/IP `/64`).
- `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx:138-140` và `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.en.resx:138-140`. Thêm khóa `password_reset.token_required` cho lỗi thiếu token ở API hoàn tất đặt lại.
- `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:44-45`. Đăng ký DI (Dependency Injection – tiêm phụ thuộc) cho `PasswordResetService` và `ResetPasswordEmail`.
- `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailOutbox.cs:21-25` và `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs:45-54`. Thêm hợp đồng `CancelPendingAsync` để hủy email `queued`/`deferred` cùng loại trong transaction hiện tại mà không phá ranh giới module ADR-0001.
- `apps/api/src/LearnOps.Api/Program.cs:10`, `54`. Gắn route `app.MapPasswordResetEndpoints()` vào ứng dụng (ngoài mục 5 ban đầu của phiếu, đã ghi nhận ở mục 9 của phiếu).

## 4. Các kỹ thuật dùng

### 4.1 Khóa advisory dùng chung phạm vi và hàm đếm BR-24 với đăng ký
- **Là gì:** Advisory lock là khóa theo một con số tự chọn trong PostgreSQL. Giống hai quầy dùng chung chìa khóa tủ hồ sơ, `SignupService` và `PasswordResetService` cùng khóa `signup-outbox:{email}`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:84`, `108-137` và `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:50-58`. Cả hai gọi `SignupService.IsWithinBr24Async` để đếm bảng `email_outbox`.
- **Vì sao cần:** Chặn kẻ xấu gửi xen kẽ yêu cầu đăng ký và đặt lại để lách BR-24. Trần là 3 email/giờ mỗi email và 10 email/giờ mỗi IP `/64`.
- **Ví dụ có số:** Email đã có 2 dòng lúc `09:01` và `09:30`. Hai request (1 đăng ký, 1 đặt lại) đến cùng lúc `10:00`. Request sau chờ khóa rồi thấy đủ 3 dòng nên dừng, vẫn trả `202`. Tới `10:02` (quá 61 phút), dòng cũ rơi khỏi cửa sổ nên gửi lại được.
- **Nếu bỏ đi thì hỏng gì:** Hai request song song cùng đếm thấy 2 dòng rồi cùng ghi thành 4, vượt BR-24.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Sao chép câu SQL đếm sang `PasswordResetService` | Không sửa `SignupService.cs` | Trùng logic, dễ lệch khi đổi cửa sổ hoặc danh sách `EmailKind` | Dễ sinh lỗi lệch giữa hai luồng |
  | Dùng bảng bộ đếm riêng | Không quét `email_outbox` | Thêm bảng, migration và việc dọn dữ liệu | Quá tay ở tải dưới 1 QPS (Queries Per Second – số truy vấn mỗi giây) |

- **Có tối ưu hơn được không:** Khi bảng `email_outbox` đạt hàng triệu dòng, thêm index GiST `inet_ops` cho `request_ip`. Toán tử `<<=` khi đó không phải quét toàn bảng.

### 4.2 Sinh token lúc gửi, giữ `HoldClaimAsync`, vô hiệu link cũ và đóng băng nội dung (ADR-0008)
- **Là gì:** Thợ in đóng dấu tem ngay trước khi gửi bưu điện rồi niêm phong bản sao phòng thất lạc. API chỉ ghi `payload = null` vào outbox; worker mới sinh token khi gửi. Nội dung email được mã hóa AES-256-GCM (mã hóa đối xứng có xác thực) vào cột `content_sealed` trước khi giao nhà cung cấp.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs:36-69`, `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetPolicy.cs:6-11`. Worker nằm ở `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:170-185` và hằng số ở `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailPolicy.cs:25-57`.
- **Vì sao cần:** Cơ sở dữ liệu không giữ token gốc trước khi gửi. Hạn 30 phút luôn tính đủ từ lúc thư rời máy chủ (BR-29). Chỉ link mới nhất còn sống để giảm bề mặt tấn công. Gửi lại không sinh token mới làm hỏng link cũ (ADR-0008).
- **Ví dụ có số:** Worker A nhận thư lúc `10:05` (`claimed_until = 10:07`), tạo L1 hạn `10:35` rồi đứt mạng sau gửi. Sau `10:07:01`, worker B giải mã `content_sealed` và gửi lại đúng L1 với khóa `outbox/{id}`. Nếu Lộc xin L2 lúc `10:06`, composer đặt `expires_at = 10:06` cho L1.
- **Nếu bỏ đi thì hỏng gì:** Nếu bỏ `HoldClaimAsync`, worker A tỉnh dậy sau 2 phút sẽ vô hiệu link B vừa gửi. Thử ngược 4 đã chứng minh test đỏ với 2 dòng token và link cũ bị đổi hạn.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Giữ link đặt lại cũ như luồng đăng ký | Email đến trễ vẫn bấm được | Nhiều link sống cùng lúc cho thao tác chiếm quyền | Rủi ro chiếm quyền cao hơn đăng ký |
  | Bỏ `HoldClaimAsync` trong composer | Bớt 1 câu `SELECT ... FOR UPDATE` | Worker cũ tỉnh dậy ghi đè token mới | Phá bất biến ADR-0008 |

- **Có tối ưu hơn được không:** Ở quy mô dưới 1 QPS, khóa dòng outbox theo `id` tốn dưới 1 ms. Hệ thống chưa cần tối ưu thêm.

### 4.3 `UPDATE` có điều kiện `used_at IS NULL` và thứ tự khóa `sessions` rồi `refresh_tokens`
- **Là gì:** Cơ chế này giống thẻ cào chỉ bấm lỗ được một lần tại quầy. API gộp điều kiện `used_at IS NULL AND expires_at > now` thẳng vào câu `ExecuteUpdateAsync`. Tiếp đó API thu hồi `sessions` trước rồi mới đánh dấu `refresh_tokens`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:168-201`.
- **Vì sao cần:** Chặn hai request song song cùng tiêu thụ một link (TC-48). Giữ thứ tự khóa `sessions` rồi `refresh_tokens` giống `SessionService` để tránh deadlock (kẹt khóa chéo) khi đua với làm mới token hoặc đăng xuất.
- **Ví dụ có số:** Lúc `10:10`, hai request gửi cùng token L3. PostgreSQL khóa dòng để bên thắng cập nhật được `1` dòng và trả `200`. Bên thua nhận `0` dòng, rollback rồi trả `410 link_expired`.
- **Nếu bỏ đi thì hỏng gì:** Bỏ điều kiện `used_at IS NULL` làm cả hai request đều trả `200` (thử ngược 2). Đảo thứ tự khóa có thể gây deadlock khi trùng lúc đăng xuất hoặc làm mới token. Bỏ thu hồi `sessions` làm access token cũ vẫn gọi API được tối đa 5 phút (thử ngược 1).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đọc `used_at == null` ở C# rồi mới `UPDATE` | Dễ đọc | Hai request cùng đọc `null` và cùng đổi mật khẩu | Lỗi tranh chấp check-then-act |
  | Chỉ đánh dấu `refresh_tokens`, giữ `sessions` | Ít hơn 1 câu SQL | Access token cũ sống thêm tới 5 phút | Trái ADR-0003 (kiểm `sessions.revoked_at` mỗi request) |

- **Có tối ưu hơn được không:** Một transaction ngắn trong PostgreSQL đủ rõ ràng và dễ kiểm thử. Không cần chuyển logic vào stored procedure.

### 4.4 Kiểm token trước HIBP, băm PBKDF2 ngoài transaction và gom mọi ghi DB vào một transaction
- **Là gì:** Giống đầu bếp sơ chế nguyên liệu xong mới bật bếp nấu một mạch. API kiểm token trước khi gọi HIBP rồi chạy PBKDF2 (hàm băm mật khẩu chậm) ngoài transaction. Mọi câu ghi DB cuối cùng gom vào một transaction duy nhất, gồm cả hủy email đặt lại chờ gửi.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:122-223`. Bước hủy `email_outbox` gọi hàm mới của `Platform` là `IEmailOutbox.CancelPendingAsync` (`apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailOutbox.cs:21-25`), cài bằng `ExecuteUpdateAsync` có kiểu ở `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs:45-54` và chạy chung transaction của `DbContext` scoped (dòng `219`). Cách này giữ ranh giới module ADR-0001 mà không viết SQL thuần hay chuỗi tên trạng thái trong `Accounts`.
- **Vì sao cần:** Tránh gửi token rác ra HIBP và không giữ khóa DB khi chờ mạng. Tài khoản không rơi vào trạng thái nửa vời nếu tạo phiên lỗi (TC-48). Hủy dòng `queued` và `deferred` ngăn phát hành link mới sau khi mật khẩu đã đổi.
- **Khoảng hở còn lại:** API không đụng dòng `sending` vì worker đang giữ quyền xử lý. Composer đã có `HoldClaimAsync` và vô hiệu token cũ. Dù vậy, vẫn còn khoảng hở nhỏ nếu worker đã nhận việc trước lúc commit nhưng chưa sinh token.
- **Ví dụ có số:** Gửi token giả trả `410` với `0` lượt gọi HIBP. Lúc `10:05`, link L1 đã gửi; lúc `10:06`, Lộc xin thêm email thứ hai còn ở `queued`. Lúc `10:10`, Lộc hoàn tất bằng L1 nên email thứ hai chuyển thành `expired` và xóa `content_sealed`. Worker chạy sau đó gửi `0` email và tạo `0` token mới. Nếu `INSERT INTO sessions` lỗi, API trả `500` và rollback toàn bộ. Mật khẩu cũ, phiên cũ, link và email `queued` đều giữ nguyên.
- **Nếu bỏ đi thì hỏng gì:** Tạo phiên sau khi commit để lại mật khẩu đã đổi nhưng link mất và không tự đăng nhập. Bỏ hủy `email_outbox` khiến worker gửi thêm link mới sau khi mật khẩu đã đổi.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gọi `sessions.CreateAsync` sau `CommitAsync` | Transaction đóng sớm hơn vài ms | Tạo phiên lỗi để lại trạng thái nửa vời | Trái spec yêu cầu một transaction |
  | Băm mật khẩu trong transaction | Viết tuyến tính | Giữ khóa DB lâu gấp nhiều lần khi PBKDF2 chạy | Tăng tranh chấp kết nối DB |

- **Có tối ưu hơn được không:** Không. Đây là điểm cân bằng tốt giữa độ an toàn giao dịch và thời gian giữ khóa.

### 4.5 Xóa toàn bộ `login_lockouts` theo email thay vì chỉ một IP
- **Là gì:** Giống đổi ổ khóa nhà xong tháo luôn chốt kẹt ở cả cửa trước lẫn cửa sau. Khi đặt lại thành công, API xóa mọi dòng trong bảng `login_lockouts` khớp `email`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:204-206`.
- **Vì sao cần:** Người dùng hay bị khóa ở laptop rồi bấm link đặt lại trên điện thoại (IP khác). Họ cần đăng nhập lại ngay trên laptop sau khi đổi mật khẩu (TC-03d, TC-48).
- **Ví dụ có số:** Lúc `10:00`, `loc@example.com` sai 5 lần ở IP 1 và IP 2 nên bị khóa tới `10:15`. Lúc `10:10`, Lộc đặt lại mật khẩu từ IP 3. Ngay sau đó, cả IP 1 và IP 2 đăng nhập mật khẩu mới được `200`, còn mật khẩu cũ trả `401`.
- **Nếu bỏ đi thì hỏng gì:** Chỉ xóa theo IP hoàn tất khiến người dùng quay về laptop vẫn dính mã `423` tới `10:15`. Thử ngược 5 đã chứng minh test đỏ khi nhận `Locked` thay vì `Unauthorized`.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gọi `LoginLockoutService.ResetAsync(email, ip)` | Tái dùng hàm sẵn có | Chỉ mở khóa đúng IP hoàn tất, IP cũ vẫn kẹt | Lệch spec mở khóa đăng nhập của email |

- **Có tối ưu hơn được không:** Cột `email` đứng đầu khóa chính `(email, ip)` của `login_lockouts`. PostgreSQL dùng sẵn index này nên không cần index phụ.

### 4.6 Che token trên đường dẫn log, gắn `Referrer-Policy: no-referrer` và giới hạn `link-ip` 30 lần/phút
- **Là gì:** Giống phong bì che mật mã khi qua trạm gác kèm người gác cửa đếm tối đa 30 lượt mỗi phút. API che token trong log bằng `TokenPathMask`, gắn header `Referrer-Policy: no-referrer` và áp policy `link-ip`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs:65`, `81`, `120`. Giới hạn nằm ở `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:14-20`, `71-86`. Regex che log nằm ở `apps/api/src/LearnOps.Api/Common/Logging/SafeJsonFormatter.cs:16`.
- **Vì sao cần:** Ngăn lộ token qua log hoặc header `Referer` (STRIDE – mô hình phân loại mối đe dọa – I5, TC-161). Cản kẻ xấu dò token bằng cách gọi liên tục 5 API link, mã và token hoàn tất (BR-40, TC-151).
- **Ví dụ có số:** Một IP gọi trộn 5 API đủ 30 lần trong 1 phút đều không bị `429`. Lần thứ 31 trả `429 rate_limited` kèm `Retry-After`, còn IP khác vẫn dùng bình thường. Log khi gọi GET chỉ ghi `/api/auth/password-reset/links/***`.
- **Nếu bỏ đi thì hỏng gì:** Bỏ che log thì bất kỳ ai đọc log đều lấy được link đặt lại mật khẩu. Bỏ `no-referrer` có thể làm lộ token khi trang tải tài nguyên ngoài. Bỏ `link-ip` cho phép bot gọi DB liên tục không bị chặn.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Chỉ dùng `TokenPathMask`, bỏ `no-referrer` | Bớt 1 header | Token vẫn có thể rò qua trình duyệt khi chuyển trang | Hở kênh rò thứ hai (TC-161) |
  | Đặt giới hạn 30 lần/phút riêng từng API | Dễ cấu hình | Kẻ xấu cộng dồn tới 150 lần/phút qua 5 API | Trái BR-40 yêu cầu tính chung |

- **Có tối ưu hơn được không:** Khi chạy từ 2 bản API trở lên, bộ đếm RAM sẽ sai (N bản × 30 lần/phút). Lúc đó cần chuyển bộ đếm sang Redis hoặc bảng đếm chung trong PostgreSQL.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Hãy xét tình huống kẻ tấn công xả yêu cầu xen kẽ đăng ký và đặt lại cùng lúc sự cố mạng xảy ra. Turnstile chặn bot ngay ở cửa trước, còn `pg_advisory_xact_lock` dùng chung phạm vi khóa ép các yêu cầu hợp lệ phải đếm đúng BR-24. Phản hồi `202` giống hệt giúp kẻ tấn công không biết email nào tồn tại hay đã vượt ngưỡng. Khi worker A nhận dòng outbox nhưng mạng đứt sau lúc gửi, `content_sealed` giữ nguyên link cũ để worker B gửi lại cùng khóa `outbox/{id}`. Nếu worker A chỉ treo quá 2 phút rồi tỉnh dậy trễ, `HoldClaimAsync` chặn A kịp thời trước khi nó làm hỏng link mới của B. Lúc người dùng mở link từ email, `Referrer-Policy: no-referrer` và `TokenPathMask` chặn rò token, còn `link-ip` giới hạn tốc độ thử. Cuối cùng khi người dùng gửi mật khẩu mới, bước tìm token trước HIBP tiết kiệm lượt gọi ngoài. Nếu hai request cùng link đua nhau hoặc DB lỗi lúc tạo phiên, `UPDATE` có điều kiện và transaction duy nhất bảo đảm chỉ một bên thắng hoặc rollback sạch. Xóa `login_lockouts` theo email cùng lúc thu hồi mọi `sessions` cũ giúp chủ tài khoản đăng nhập lại trên laptop mà đá văng thiết bị lạ.

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Triệu chứng thật | Nguyên nhân | Cách sửa | Cách phòng và test giữ |
|---|---|---|---|---|
| Test sau gửi nhầm email thừa trên DB chung của class | `TC48` và `Yeu_cau_2_link_lien_tiep` đỏ `Expected: 1, Actual: 2` khi chạy cả class `PasswordResetTests` | Ba test trước (`BR24_*`, `Turnstile_*`) để sót dòng `email_outbox` trạng thái `Queued` trên DB chung mà không gọi worker | Chuyển các dòng `Queued` chỉ dùng để đếm sang `Expired` ngay sau assert; cấp `clock` và `sender` riêng cho `TC134` | Test không gửi mail trên DB chung phải dọn dòng `Queued`; `RequestAndDispatchResetAsync` luôn kiểm `countBefore + 1` (22/22 test, cả bộ 336/336 xanh 2 lần) |
| Trích dẫn ở tài liệu cũ bị lệch sau khi sửa code chung | 14 trích dẫn trong `04a`, `04b`, `04c1` lệch dòng | Tách `IsWithinBr24Async` trong `SignupService.cs` nhưng ban đầu chỉ chạy `kiem-trich-dan.py` cho riêng `04d` | Chạy `kiem-trich-dan.py --sua` cho toàn bộ `docs/ky-thuat/*.md` và soát tay lại chỗ code đổi | Luôn chạy `kiem-trich-dan.py` không truyền tên file để quét toàn bộ tài liệu sau mỗi phiếu |
| Token không `Trim` khoảng trắng đầu/cuối | Gửi token đúng kèm khoảng trắng ở `POST /api/auth/password-reset/complete` trả `410 link_expired` | `PasswordResetEndpoints` chỉ kiểm `IsNullOrWhiteSpace` rồi truyền thẳng `request.Token` chưa `Trim()` vào `CompleteAsync` | `Trim()` token trước khi validate và truyền xuống `CompleteAsync` (và `CheckLinkAsync`) | Mọi chuỗi người dùng nhập/copy đều `Trim()` ở endpoint; test `Token_kem_khoang_trang_dau_cuoi_van_dat_lai_mat_khau_duoc_200` |
| Ví dụ xuyên suốt tự mâu thuẫn | Mục 1 viết `10:07` xin lần 3 (L3 làm L2 chết) nhưng `10:10` lại dùng L2 được `200` | Ghép thêm lần 3 minh họa BR-24 nhưng quên cập nhật link và mốc hạn ở các đoạn sau | Thống nhất dùng L3 (hạn `10:37`) cho mốc `10:10` ở mục 1 và mục 4.3 | Rà lại dòng thời gian ví dụ từ đầu tới cuối sau mỗi lần thêm tình huống |
| Hoàn tất vẫn để email đặt lại chờ gửi phát hành link mới | Đổi mật khẩu bằng L1 xong, worker chạy sau vẫn gửi thêm email đặt lại còn nằm ở `queued`/`deferred` (phát hiện ở review của agy) | `CompleteAsync` chỉ vô hiệu `one_time_tokens`, chưa hủy dòng `email_outbox` `ResetPassword` chờ gửi | Trong cùng transaction `CompleteAsync` (trước `sessions.CreateAsync`), chuyển dòng `ResetPassword` ở `queued`/`deferred` sang `expired` và xóa `content_sealed`; không đụng `sending` (ghi rõ khoảng hở nhỏ) | Khi một thao tác làm vô hiệu token, xét cả việc còn chờ trong outbox sẽ sinh token mới; test `Hoan_tat_dat_lai_huy_email_dat_lai_cho_gui_Queued_va_Deferred_worker_khong_gui_them` và `Hoan_tat_dat_lai_khong_huy_email_cua_user_khac_loai_khac_hoac_dang_gui` |

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Trả `404`, header hoặc body khác nhau cho email không tồn tại | Lộ email nào đã đăng ký LearnOps (TC-47) | `TC47_Email_co_va_khong_co_tai_khoan_phan_hoi_giong_het_chi_email_co_nhan_link` |
| Chặn tài khoản `PendingDeletion` đặt lại mật khẩu | Chủ tài khoản chờ xóa mất đường đăng nhập để hủy xóa (FR-09) | `Tai_khoan_PendingDeletion_van_gui_link_va_dat_lai_mat_khau_duoc` |
| Thiếu điều kiện `used_at IS NULL` khi đánh dấu token | Hai request song song cùng link đều trả `200` | `Hai_request_dat_mat_khau_cung_link_cung_luc_dung_1_lan_200_1_lan_410` |
| Đánh dấu `used_at` trước khi kiểm độ dài mật khẩu hoặc HIBP | Mật khẩu ngắn hoặc bị lộ vẫn làm mất link (TC-152) | `TC152_Mat_khau_7_129_tra_400_khong_dung_link_8_128_tra_200` và `HIBP_lo_tra_400_khong_dung_link_HIBP_loi_cho_qua_va_token_sai_410_truoc_HIBP` |
| Vô hiệu `refresh_tokens` sau khi gọi `sessions.CreateAsync` | Tự vô hiệu luôn refresh token của phiên vừa tạo | `TC48_Dat_mat_khau_moi_thu_hoi_moi_phien_cu_mo_khoa_tu_dang_nhap_va_link_dung_lai_410` |
| Xóa `login_lockouts` theo `(email, ip)` thay vì chỉ `email` | Người dùng đặt lại ở IP 3 về IP 1 vẫn bị `423` (TC-03d) | `TC03d_Sau_khi_dat_lai_dang_nhap_tu_IP_bi_khoa_bang_mat_khau_moi_200_mat_khau_cu_401` |
| Bỏ `HoldClaimAsync` trong `ResetPasswordEmail.ComposeAsync` | Worker cũ tỉnh dậy trễ vô hiệu link mới mà worker mới vừa gửi | `Mat_quyen_giu_viec_truoc_khi_composer_vao_transaction_khong_tao_token_khong_vo_hieu_token_cu_va_khong_gui` |
| Để sót dòng `Queued` trên DB dùng chung của class test | Test sau gửi nhầm email thừa và đỏ chập chờn | `RequestAndDispatchResetAsync` (`Assert.Equal(countBefore + 1, sender.Sent.Count)`) |

## 8. Câu hỏi tự kiểm

1. **Vì sao `POST /api/auth/password-reset` trả `202` rỗng cả khi vượt BR-24 hoặc email không tồn tại?**
   <details><summary>Đáp án</summary>Cách này giấu việc email đã đăng ký tài khoản hay chưa. Nó cũng giấu số email đặt lại đã gửi trong giờ (FR-10, BR-24, TC-47).</details>
2. **Vì sao link đặt lại mới (L2) phải vô hiệu link cũ (L1), khác với luồng đăng ký?**
   <details><summary>Đáp án</summary>Đặt lại mật khẩu có thể chiếm quyền tài khoản đang hoạt động. Giữ duy nhất link mới nhất giúp giảm rủi ro lộ link trong hộp thư.</details>
3. **Tại sao phải kiểm `one_time_tokens` còn hạn trước khi gọi HIBP ở bước hoàn tất?**
   <details><summary>Đáp án</summary>Tránh biến endpoint thành bàn đạp gửi request rác ra HIBP. Token giả cũng nhận ngay `410` mà không tốn độ trễ mạng.</details>
4. **Chuyện gì xảy ra nếu bỏ `HoldClaimAsync` trong `ResetPasswordEmail.ComposeAsync`?**
   <details><summary>Đáp án</summary>Worker A treo quá 2 phút sẽ tỉnh dậy sau khi worker B gửi link B. A sẽ vô hiệu link B và chèn link A không bao giờ được gửi.</details>
5. **Vì sao phải gọi `sessions.CreateAsync` trong cùng transaction sau khi thu hồi `sessions` và `refresh_tokens` cũ?**
   <details><summary>Đáp án</summary>Đánh dấu cũ trước giúp không tự vô hiệu phiên mới. Cùng transaction giúp mọi thay đổi rollback sạch nếu tạo phiên lỗi.</details>
6. **Vì sao lại xóa `login_lockouts` theo email thay vì theo IP hoàn tất đặt lại?**
   <details><summary>Đáp án</summary>Người dùng có thể bị khóa ở mạng A nhưng mở link ở mạng B. Xóa theo email giúp họ đăng nhập lại ngay từ mạng A (TC-03d).</details>
7. **(Phỏng vấn) Nếu API chạy nhiều bản song song và tải tăng 100 lần, phần nào cần đổi trước?**
   <details><summary>Đáp án</summary>Đổi giới hạn `link-ip` trong RAM trước vì N bản sẽ cho N × 30 lần/phút. Cần chuyển sang Redis hoặc bảng chung; khóa PostgreSQL và `UPDATE` có điều kiện vẫn đúng. Sau đó thêm index GiST `inet_ops` cho `email_outbox.request_ip`. Cần tính thêm cache phiên để câu kiểm `sessions.revoked_at` không làm nghẽn DB.</details>

## 9. Tài liệu tham khảo
- [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- [OWASP Authentication Cheat Sheet – Account Enumeration](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#authentication-and-error-messages)
- [PostgreSQL Documentation – Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [HIBP Pwned Passwords Range API](https://haveibeenpwned.com/API/v3#PwnedPasswords)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [MDN (Mozilla Developer Network) – Referrer-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Referrer-Policy)
- Tài liệu nội bộ: [spec quên mật khẩu](../api/xac-thuc/quen-mat-khau.md); [spec kiểm link](../api/xac-thuc/kiem-link-dat-lai.md); [spec đặt mật khẩu mới](../api/xac-thuc/dat-lai-mat-khau.md).
- Quyết định kiến trúc: [ADR-0003 đăng nhập BFF](../adr/0003-dang-nhap-bff.md); [ADR-0008 giữ nội dung email khi gửi lại](../adr/0008-giu-noi-dung-email-khi-gui-lai.md).
