# 04d – Quên mật khẩu, kiểm link và đặt mật khẩu mới

Phiếu: [4d](../quy-trinh/phieu/4d-dat-lai-mat-khau.md) · Spec: [quên mật khẩu](../api/xac-thuc/quen-mat-khau.md), [kiểm link](../api/xac-thuc/kiem-link-dat-lai.md), [đặt mật khẩu mới](../api/xac-thuc/dat-lai-mat-khau.md) · Đọc trước: [04c1](04c1-yeu-cau-dang-ky.md), [04c2](04c2-hoan-tat-dang-ky.md), [bản đồ học](README.md)

## 0. Tóm tắt trong 3 dòng
- Cung cấp ba API đặt lại mật khẩu khi người dùng quên mật khẩu: yêu cầu link luôn trả `202`, kiểm link chỉ đọc, và đặt mật khẩu mới tự đăng nhập.
- Bảo vệ toàn bộ luồng bằng hàng đợi outbox (sinh token lúc gửi, nội dung đóng băng AES-256-GCM), `pg_advisory_xact_lock`, `UPDATE` có điều kiện `used_at IS NULL`, kiểm HIBP và `link-ip` 30 lần/phút.
- Thực thi đổi mật khẩu, vô hiệu link, thu hồi mọi phiên cũ, xóa mọi khóa đăng nhập theo email và tạo phiên mới trong cùng một transaction để không bao giờ để lại trạng thái nửa vời.

## 1. Chức năng này làm gì (nghiệp vụ)
- **Ví dụ cụ thể:**
  - Giả sử Lộc dùng `loc@example.com`, đang đăng nhập ở laptop (IP 1) và điện thoại (IP 2), rồi gõ sai mật khẩu 5 lần ở IP 1 lúc `10:00` nên bị khóa 15 phút (mã `423`).
  - Lúc `10:05`, Lộc bấm "Quên mật khẩu" từ máy thứ ba (IP 3) với token Turnstile hợp lệ; API luôn trả `202` rỗng dù email có thật hay không (FR-10, UC-03, TC-47).
  - Worker lấy email `ResetPassword` (ưu tiên 1), sinh link `https://learnops.test/reset-password?token=pr_...` hạn 30 phút (tới `10:35`) và gửi theo ngôn ngữ `users.ui_language` (BR-29).
  - Lộc mở link lúc `10:10` (hoặc bộ quét email mở trước): API trả `200` kèm email che `lo***@example.com` và hạn `10:35`, không làm mất link (TC-49).
  - Nếu Lộc xin thêm link L2 lúc `10:06`, link cũ L1 lập tức hết hạn (`410`) vì đặt lại mật khẩu là thao tác nhạy cảm (quyết định Lộc duyệt 22/12/2026).
  - Lộc gửi mật khẩu mới (8–128 ký tự, chưa lộ trên HIBP) kèm token L2 lúc `10:10`: API trả `200` kèm cặp token mới để tự đăng nhập ở IP 3, đồng thời thu hồi phiên IP 1/IP 2 và xóa khóa đăng nhập ở mọi IP của `loc@example.com` (TC-48, TC-03d).
- **Quy tắc nghiệp vụ chính:**
  - Chặn dò email bằng phản hồi `202` rỗng giống hệt cho cả email có tài khoản, không có tài khoản và email vượt BR-24 (BR-24, TC-47).
  - Giữ riêng 30 email/ngày cho đặt lại mật khẩu và cảnh báo bảo mật sau 70 email đăng ký (tổng 100/ngày UTC), hết mới trả `429 email_quota_exhausted` kèm `Retry-After` (BR-29, TC-134).
  - Tính chung giới hạn 3 lần/giờ mỗi email và 10 lần/giờ mỗi IP (gộp IPv6 `/64`) giữa đăng ký và đặt lại mật khẩu để tránh lách hạn mức (BR-24).
  - Vẫn gửi link đặt lại cho tài khoản `PendingDeletion` để chủ tài khoản có thể đăng nhập lại và hủy yêu cầu xóa (FR-12, quyết định Lộc duyệt 22/12/2026).
  - Áp giới hạn `link-ip` 30 lần/phút mỗi IP (gộp IPv6 `/64`) dùng chung cho cả 5 API dùng link/mã/vé (BR-40, TC-151).
  - Chấp nhận mật khẩu từ 8 đến 128 ký tự và kiểm lộ qua HIBP k-anonymity; HIBP lỗi thì cho qua kèm log cảnh báo (BR-01, BR-03, TC-152).
  - Yêu cầu Turnstile bắt buộc ở bước xin link; Turnstile lỗi thì cho qua kèm log cảnh báo (BR-46).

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
  A->>D: BEGIN; advisory lock theo email; kiểm BR-24 chung đăng ký; nếu có user thì ghi email_outbox; COMMIT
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
  A->>D: BEGIN; UPDATE used_at; UPDATE users; thu hồi sessions; vô hiệu refresh_tokens; xóa login_lockouts; hết hạn link khác; tạo session mới; COMMIT
  A-->>B: 200 LoginResponse (tự đăng nhập)
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | Endpoint | Kiểm IP khác null, validate email (≤ 254 ký tự), gọi service | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs:15-55` | Thiếu IP trả `500 internal_error`; email sai trả `400 validation_failed` |
| 2 | Service | Chuẩn hóa IPv4-mapped, kiểm Turnstile bắt buộc | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:34-39` | Token thiếu/sai trả `403 turnstile_required`; dịch vụ lỗi thì cho qua kèm log |
| 3 | Service | Kiểm hạn mức ngày/tháng BR-29 cho `EmailKind.ResetPassword` | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:41-48` | Chặn ở 100/100: trả `429 email_quota_exhausted` kèm `Retry-After` |
| 4 | Service | Khóa `pg_advisory_xact_lock` chung với đăng ký, kiểm BR-24, xếp outbox (`payload = null`) | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:50-78` | Vượt 3/giờ/email hoặc 10/giờ/IP hoặc email không tồn tại: vẫn trả `202` rỗng |
| 5 | Composer | Khóa `HoldClaimAsync`, khóa theo `user_id`, vô hiệu link cũ, chèn `one_time_tokens` mới hạn 30 phút | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs:36-68` | Mất quyền giữ việc: rollback và ném `EmailClaimLostException`, không gửi email |
| 6 | Endpoint | Gắn `Referrer-Policy: no-referrer`, giới hạn `link-ip` 30 lần/phút, kiểm link chỉ đọc | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs:57-81` | Quá 30/phút trả `429 rate_limited`; link sai/hết hạn/đã dùng trả `410 link_expired` |
| 7 | Service | Tìm token hợp lệ trước khi gọi HIBP để không gọi dịch vụ ngoài cho token rác | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:114-149` | Mật khẩu lộ trả `400 password_pwned`, link chưa bị tiêu thụ |
| 8 | Service | Băm PBKDF2 ngoài transaction để không giữ khóa DB khi tính toán chậm | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:151-162` | Rút ngắn tối đa thời gian giữ khóa dòng ở transaction kế |
| 9 | Service | Một transaction: đánh dấu `used_at`, cập nhật `users`, thu hồi `sessions`, vô hiệu `refresh_tokens`, xóa `login_lockouts`, hết hạn token khác, tạo session mới | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:165-218` | Bất kỳ bước nào lỗi (kể cả tạo phiên): rollback toàn bộ, mật khẩu cũ và link giữ nguyên |

- **Các nhánh lỗi chính:**
  - Thiếu `X-LearnOps-Client-IP` trên cả 3 API → `500 internal_error` kèm log cảnh báo.
  - Email rỗng, sai dạng hoặc dài hơn 254 ký tự → `400 validation_failed` (`errors.email`).
  - Token Turnstile thiếu hoặc sai → `403 turnstile_required`, không ghi outbox (BR-46).
  - Hết phần 30 email đặt lại (đủ 100/100 email/ngày UTC) → `429 email_quota_exhausted` kèm `Retry-After` (BR-29).
  - Quá 30 request/phút mỗi IP (trộn 5 API dùng link/mã/vé) → `429 rate_limited` kèm `Retry-After` (BR-40).
  - Mật khẩu dưới 8 hoặc trên 128 ký tự, hoặc thiếu `token` → `400 validation_failed`, link chưa bị dùng (BR-01).
  - Token không có, hết hạn 30 phút, đã dùng hoặc bị link mới thay thế → `410 link_expired` trước khi gọi HIBP (TC-49).
  - Mật khẩu nằm trong danh sách đã lộ HIBP → `400 password_pwned`, link chưa bị dùng (BR-03).

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetPolicy.cs` | Chứa các hằng số: tiền tố `pr_`, 32 byte ngẫu nhiên, hạn 30 phút, độ dài tối đa 200 ký tự, phạm vi khóa | 1 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetModels.cs` | Khai báo record request, response và result wrapper cho 3 API | 2 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEmailTexts.cs` | Lớp neo tài nguyên chuỗi email song ngữ (kèm `.resx` và `.en.resx`) | 3 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs` | Composer tạo link đặt lại lúc gửi, kiểm `HoldClaimAsync`, vô hiệu link cũ rồi lưu hash link mới | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs` | Xử lý 3 nghiệp vụ: yêu cầu link, kiểm link chỉ đọc, đặt mật khẩu mới trong một transaction | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetEndpoints.cs` | Ánh xạ 3 route, kiểm IP, validate đầu vào, gắn `Referrer-Policy` và `link-ip` | 6 |
| `apps/api/tests/LearnOps.Api.Tests/PasswordResetTests.cs` | Bộ 22 test tích hợp trên Postgres riêng, gồm tranh chấp, rollback, gửi lại ADR-0008, mốc biên | 7 |

- **File của phiếu trước đã sửa (và lý do):**
  - `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:84`, `108-137`: tách hàm `internal static IsWithinBr24Async` để đăng ký và đặt lại dùng chung đúng một câu đếm BR-24 (3/giờ/email, 10/giờ/IP `/64`).
  - `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx:138-140` và `ErrorTexts.en.resx:138-140`: thêm khóa `password_reset.token_required` cho lỗi thiếu token ở API hoàn tất đặt lại.
  - `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:42-43`: đăng ký `PasswordResetService` và `IEmailComposer` (`ResetPasswordEmail`).
  - `apps/api/src/LearnOps.Api/Program.cs:9`, `52`: gắn route `app.MapPasswordResetEndpoints()` (ngoài mục 5 của phiếu, đã ghi lý do ở mục 9 của phiếu).

## 4. Các kỹ thuật dùng

### 4.1 Dùng chung khóa advisory và hàm đếm BR-24 với đăng ký
- **Là gì:** Cả `SignupService` lẫn `PasswordResetService` cùng gọi `pg_advisory_xact_lock` trên khóa `signup-outbox:{email}` và cùng đếm `email_outbox` qua `SignupService.IsWithinBr24Async`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:108-137`, `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:50-58`.
- **Vì sao cần:** Chặn kẻ tấn công gửi xen kẽ 3 yêu cầu đăng ký và 3 yêu cầu đặt lại để lách giới hạn 3 email/giờ mỗi email hoặc 10 email/giờ mỗi IP `/64` (BR-24). Nếu tách hai phạm vi khóa khác nhau, hai request song song (1 đăng ký + 1 đặt lại) sẽ cùng thấy 2 dòng và cùng ghi thành 4.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Sao chép câu SQL đếm sang `PasswordResetService` | Không sửa `SignupService.cs` | Trùng logic, dễ lệch khi đổi cửa sổ thời gian hoặc danh sách `EmailKind` | Dễ phát sinh lỗi lệch giữa hai luồng |
  | Dùng bảng bộ đếm riêng | Không quét `email_outbox` | Thêm bảng và migration, phải dọn thêm | Quá tay ở quy mô `< 1 QPS` và 50 tài khoản |

- **Có tối ưu hơn được không:** Khi `email_outbox` lớn lên hàng triệu dòng, thêm index GiST `inet_ops` cho cột `request_ip` để toán tử `<<=` không quét tuần tự.

### 4.2 Sinh token lúc gửi, giữ `HoldClaimAsync` và vô hiệu link cũ
- **Là gì:** Outbox chỉ ghi `payload = null`; lúc worker gửi mới sinh `pr_` + base64url(32 byte), kiểm quyền giữ dòng `email_outbox` (`FOR UPDATE`), khóa theo `user_id`, đặt `expires_at = now` cho mọi token `reset_password` cũ còn hạn rồi thêm hash SHA-256 mới hạn 30 phút.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/ResetPasswordEmail.cs:36-68`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:170-180`.
- **Vì sao cần:** Đảm bảo DB không giữ token gốc trước khi gửi, hạn 30 phút luôn tính đủ từ lúc rời máy chủ, chỉ link mới nhất dùng được, và worker A bị treo quá 2 phút không thể vô hiệu link B do worker B vừa gửi (ADR-0008, BR-29).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Giữ link đặt lại cũ như luồng đăng ký | Email đến trễ vẫn bấm được | Người dùng có nhiều link sống cùng lúc cho thao tác chiếm quyền tài khoản | Trái quyết định bảo mật 22/12/2026 |
  | Không gọi `HoldClaimAsync` trong composer | Bớt 1 câu `SELECT ... FOR UPDATE` | Worker cũ tỉnh dậy sau 2 phút có thể ghi đè token mới (đã chứng minh bằng thử ngược 4) | Phá bất biến ADR-0008 |

- **Có tối ưu hơn được không:** Ở quy mô `< 1 QPS`, một câu khóa dòng outbox theo `id` chỉ tốn dưới 1 ms; không cần tối ưu thêm.

### 4.3 `UPDATE` có điều kiện `used_at IS NULL` và thứ tự khóa `sessions -> refresh_tokens`
- **Là gì:** Câu lệnh đánh dấu token đã dùng gộp điều kiện `used_at IS NULL AND expires_at > now` vào một `ExecuteUpdateAsync` và kiểm số dòng trả về (`0` thì rollback trả `410`); tiếp theo cập nhật `users`, thu hồi `sessions` trước rồi mới đánh dấu `refresh_tokens`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:168-206`.
- **Vì sao cần:** Chặn hai request đặt mật khẩu dùng cùng một link thắng cả hai (đã chứng minh bằng thử ngược 2: bỏ `used_at IS NULL` làm cả hai trả `200`). Giữ thứ tự khóa `sessions -> refresh_tokens` giống `SessionService` để tránh deadlock khi đua với làm mới token hoặc đăng xuất.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đọc `used_at == null` ở C# rồi mới `UPDATE` | Dễ viết | Hai request song song cùng đọc `null` và cùng đổi mật khẩu 2 lần | Lỗi tranh chấp (check-then-act) |
  | Chỉ cập nhật `refresh_tokens`, không thu hồi `sessions` | Ít hơn 1 câu SQL | Access token cũ vẫn gọi API được tới hết 5 phút | Trái bất biến kiểm `sessions.revoked_at` mỗi request (ADR-0003) |

- **Có tối ưu hơn được không:** Không cần gộp thành stored procedure vì 1 transaction ngắn trong Postgres đã đủ rõ ràng và dễ kiểm thử.

### 4.4 Băm mật khẩu trước transaction và gom mọi ghi DB vào một transaction
- **Là gì:** Gọi `IPwnedPasswordChecker` và `IPasswordHasher.HashPassword` (PBKDF2 chậm có chủ đích) trước khi `BeginTransactionAsync`; sau đó đặt toàn bộ cập nhật token, user, phiên cũ, khóa đăng nhập và `sessions.CreateAsync` chung một transaction.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:145-218`.
- **Vì sao cần:** Tránh giữ khóa dòng DB trong lúc gọi mạng HIBP (tới 3 giây) hoặc chạy PBKDF2, đồng thời bảo đảm nếu tạo phiên mới lỗi thì mật khẩu không đổi, phiên cũ còn và link dùng lại được (đã chứng minh bằng thử ngược 3).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gọi `sessions.CreateAsync` sau `CommitAsync` | Transaction kết thúc sớm hơn vài ms | Tạo phiên lỗi để lại tài khoản đã đổi mật khẩu nhưng link đã mất và không tự đăng nhập được | Sai spec "một transaction" (đã gặp ở 4c2) |
  | Băm mật khẩu trong transaction | Viết gọn theo thứ tự tuyến tính | Giữ transaction mở lâu gấp nhiều lần khi PBKDF2 chạy | Tăng tranh chấp kết nối và thời gian giữ khóa |

- **Có tối ưu hơn được không:** Không; đây đã là điểm cân bằng tốt nhất giữa an toàn giao dịch và thời gian giữ khóa.

### 4.5 Xóa toàn bộ `login_lockouts` của email thay vì chỉ 1 IP
- **Là gì:** Khi đặt lại mật khẩu thành công, chạy `DELETE` lọc theo `x.Email == row.Email` không lọc `ip`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordReset/PasswordResetService.cs:204-206`.
- **Vì sao cần:** Người dùng thường bị khóa ở laptop/mạng công ty rồi bấm link đặt lại trên điện thoại (IP khác). Nếu chỉ xóa khóa theo IP hoàn tất đặt lại, người dùng quay về laptop vẫn bị `423` (TC-03d, TC-48; đã chứng minh bằng thử ngược 5).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gọi `LoginLockoutService.ResetAsync(email, ip)` | Tái sử dụng hàm sẵn có | Chỉ mở khóa đúng IP đang đặt lại, IP cũ vẫn kẹt 15 phút | Lệch spec "mở khóa đăng nhập của email" |

- **Có tối ưu hơn được không:** Bảng `login_lockouts` có cột `email` đứng đầu khóa chính `(email, ip)` nên Postgres dùng index ngay, không cần index phụ.

## 5. Các kỹ thuật kết hợp với nhau thế nào
- Có phản hồi `202` giống hệt nhưng bỏ `pg_advisory_xact_lock` dùng chung với đăng ký → gửi trộn đăng ký + đặt lại sẽ lách ngưỡng BR-24 = 3/giờ.
- Có `UPDATE used_at IS NULL` chống dùng lại link nhưng bỏ thu hồi `sessions` → kẻ cầm cookie cũ vẫn dùng được access token và refresh token sau khi chủ tài khoản đổi mật khẩu.
- Có `content_sealed` (ADR-0008) nhưng bỏ `HoldClaimAsync` trong composer → worker cũ treo quá 2 phút vẫn vô hiệu link mới mà worker mới vừa gửi.
- Có kiểm HIBP fail open nhưng đặt sau bước `UPDATE used_at` → người dùng gõ mật khẩu bị lộ sẽ bị mất luôn link vừa mở.
- Có khóa token trong log bằng `TokenPathMask` (`SafeJsonFormatter.cs:16`) nhưng bỏ `Referrer-Policy: no-referrer` → token vẫn có thể rò qua header `Referer` khi trang tải tài nguyên ngoài (TC-161).

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| `TC48` và `Yeu_cau_2_link_lien_tiep` đỏ `Expected: 1, Actual: 2` khi chạy cả class `PasswordResetTests` | Ba test trước (`BR24_*`, `Turnstile_*`) xếp dòng `email_outbox` ở trạng thái `Queued` trên DB chung của class mà không gửi, khiến `DispatchDueAsync` của test sau gửi nhầm | Chạy `PasswordResetTests` lần đầu (`assert countBefore + 1`) | Đánh dấu `Expired` cho các dòng `Queued` ngay sau khi assert xong trong 3 test đó; cấp `clock`/`sender` riêng cho `TC134` | `PasswordResetTests` (toàn bộ 22/22 test, 2 lần chạy cả bộ 336/336 xanh) |

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Trả `404` hoặc thời gian/header khác nhau cho email không tồn tại | Kẻ xấu dò được email nào đã đăng ký LearnOps (TC-47) | `TC47_Email_co_va_khong_co_tai_khoan_phan_hoi_giong_het_chi_email_co_nhan_link` |
| Quên cho tài khoản `PendingDeletion` đặt lại mật khẩu | Người quên mật khẩu trong 7 ngày chờ xóa không vào hủy được (FR-12) | `Tai_khoan_PendingDeletion_van_gui_link_va_dat_lai_mat_khau_duoc` |
| Vô hiệu `expires_at` của link mới khi đặt điều kiện `used_at IS NULL` sai | Hai request song song cùng link đều trả `200` | `Hai_request_dat_mat_khau_cung_link_cung_luc_dung_1_lan_200_1_lan_410` |
| Đánh dấu `used_at` trước khi kiểm HIBP hoặc validate độ dài mật khẩu | Mật khẩu quá ngắn/bị lộ vẫn làm mất link của người dùng (TC-152) | `TC152_Mat_khau_7_129_tra_400_khong_dung_link_8_128_tra_200`, `HIBP_lo_tra_400_khong_dung_link_HIBP_loi_cho_qua_va_token_sai_410_truoc_HIBP` |
| Đánh dấu `refresh_tokens` sau khi gọi `sessions.CreateAsync` | Tự vô hiệu luôn refresh token của phiên vừa tạo | `TC48_Dat_mat_khau_moi_thu_hoi_moi_phien_cu_mo_khoa_tu_dang_nhap_va_link_dung_lai_410` |
| Quên lọc bỏ `Queued` trên DB dùng chung của class test | Test sau nhận nhầm email cũ và đỏ chập chờn | `RequestAndDispatchResetAsync` (`Assert.Equal(countBefore + 1, sender.Sent.Count)`) |

## 8. Câu hỏi tự kiểm

1. **Vì sao `POST /api/auth/password-reset` trả `202` rỗng cả khi vượt BR-24 hoặc email không tồn tại?**
   <details><summary>Đáp án</summary>Để không lộ email nào đã đăng ký tài khoản hoặc đã nhận bao nhiêu email đặt lại trong giờ (FR-10, BR-24, TC-47).</details>
2. **Vì sao có link đặt lại mới (L2) thì phải làm chết link cũ (L1), khác với luồng đăng ký?**
   <details><summary>Đáp án</summary>Đặt lại mật khẩu là thao tác nhạy cảm có thể chiếm quyền tài khoản đang tồn tại; chỉ giữ duy nhất link mới nhất còn hiệu lực giảm bề mặt lộ link trong hộp thư (quyết định Lộc duyệt 22/12/2026).</details>
3. **Tại sao phải kiểm `one_time_tokens` còn hạn trước khi gọi HIBP ở `POST /password-reset/complete`?**
   <details><summary>Đáp án</summary>Tránh biến endpoint thành bàn đạp gửi hàng loạt request ra HIBP bằng token rác, đồng thời trả ngay `410` nhanh hơn.</details>
4. **Chuyện gì xảy ra nếu bỏ `HoldClaimAsync` trong `ResetPasswordEmail.ComposeAsync`?**
   <details><summary>Đáp án</summary>Worker A bị treo quá 2 phút (khi worker B đã nhận lại việc và gửi link B) sẽ tỉnh dậy, làm hết hạn link B và chèn link A không bao giờ được gửi (đã chứng minh ở thử ngược 4).</details>
5. **Vì sao phải gọi `sessions.CreateAsync` trong cùng transaction sau khi thu hồi `sessions` cũ và đánh dấu `refresh_tokens` cũ?**
   <details><summary>Đáp án</summary>Đánh dấu trước giúp không tự vô hiệu phiên mới; nằm cùng transaction giúp nếu tạo phiên lỗi thì toàn bộ thay đổi mật khẩu, thu hồi phiên và đánh dấu link đều rollback.</details>
6. **Vì sao khi đặt lại mật khẩu xong lại xóa toàn bộ `login_lockouts` theo email thay vì theo IP?**
   <details><summary>Đáp án</summary>Người dùng có thể bị khóa ở mạng A nhưng bấm link đặt lại ở mạng B (IP khác); xóa theo email giúp họ đăng nhập lại ngay từ mạng A (TC-03d).</details>
7. **(Phỏng vấn) Nếu API chạy nhiều bản song song và tải tăng 100 lần, phần nào của đặt lại mật khẩu cần đổi đầu tiên?**
   <details><summary>Đáp án</summary>Giới hạn `link-ip` 30 lần/phút trong RAM sẽ sai ngay (N bản × 30 lần/phút) nên phải chuyển sang Redis hoặc bảng đếm chung; `pg_advisory_xact_lock` và `UPDATE` có điều kiện vẫn đúng vì nằm ở PostgreSQL. Ngoài ra cần thêm index GiST `inet_ops` cho `email_outbox.request_ip` và cân nhắc cache/tách kết nối pool để câu kiểm `sessions.revoked_at` mỗi request không làm nghẽn DB.</details>

## 9. Tài liệu tham khảo
- [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)
- [OWASP Authentication Cheat Sheet – Account Enumeration](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#authentication-and-error-messages)
- [PostgreSQL Documentation – Explicit Locking (`FOR UPDATE`, Advisory Locks)](https://www.postgresql.org/docs/current/explicit-locking.html)
- [HIBP Pwned Passwords Range API (k-anonymity)](https://haveibeenpwned.com/API/v3#PwnedPasswords)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [MDN – Referrer-Policy: no-referrer](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Referrer-Policy)
- Tài liệu nội bộ: `docs/api/xac-thuc/quen-mat-khau.md`, `docs/api/xac-thuc/kiem-link-dat-lai.md`, `docs/api/xac-thuc/dat-lai-mat-khau.md`, `docs/adr/0003-dang-nhap-bff.md`, `docs/adr/0008-giu-noi-dung-email-khi-gui-lai.md`.
