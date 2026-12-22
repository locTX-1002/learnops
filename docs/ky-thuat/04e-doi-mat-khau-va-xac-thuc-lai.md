# 04e – Đổi mật khẩu và xác thực lại

Phiếu: [4e](../quy-trinh/phieu/4e-doi-mat-khau-va-xac-thuc-lai.md). Đọc trước: [04a](04a-phien-va-token.md), [04b](04b-dang-nhap.md), [04d](04d-dat-lai-mat-khau.md), [bản đồ học](README.md).
Spec: [đổi mật khẩu](../api/xac-thuc/doi-mat-khau.md); [xác thực lại](../api/xac-thuc/xac-thuc-lai.md).

## 0. Tóm tắt trong 3 dòng
- Chức năng làm hai API cho người đang đăng nhập: xác thực lại (`POST /api/auth/reauthenticate`) và đổi mật khẩu (`POST /api/auth/password/change`).
- Kỹ thuật chính gồm kiểm `sessions.auth_time` trong DB và dùng chung bộ đếm khóa `login_lockouts`. Code còn băm giả khi thiếu hash và đổi mật khẩu theo cơ chế CAS (Compare-And-Swap – so sánh rồi mới ghi).
- Mọi bước ghi khi đổi mật khẩu nằm trong một transaction. API đổi mật khẩu, thu hồi mọi phiên khác và giữ lại phiên hiện tại.

## 1. Chức năng này làm gì (nghiệp vụ)

### Ví dụ xuyên suốt
Lúc `10:00`, Lộc (`loc@example.com`) đăng nhập trên laptop (trình duyệt 1, IP 1) và điện thoại (trình duyệt 2, IP 2). Cả hai phiên lưu `sessions.auth_time = 10:00`.

Từ `10:02` đến `10:04`, ở trình duyệt 1 (IP 1), Lộc gõ sai mật khẩu 3 lần lúc đăng nhập. Sau đó Lộc gõ sai thêm 2 lần lúc đổi mật khẩu.

Bộ đếm chung chạm ngưỡng `5` lần sai. Cặp `loc@example.com` + IP 1 bị khóa 15 phút tới `10:19` (`423 locked`, `retryAfterSeconds = 900`). IP 2 vẫn đăng nhập được. Phiên trình duyệt 1 vẫn gọi các API khác bình thường (FR-10, TC-149).

Trình duyệt 1 làm mới access token định kỳ trước mỗi 5 phút (`10:07`, `10:11`, `10:15`, `10:19`). Vì làm mới token không đổi `auth_time`, claim `auth_time` trong JWT vẫn là `10:00`.

Lúc `10:11`, thời gian xác thực đã quá 10 phút từ `10:00`. Trình duyệt 1 gọi đổi mật khẩu với mật khẩu mới 7 ký tự. API kiểm mốc 10 phút trước tiên nên trả `403 reauth_required` (FR-12, TC-60, TC-127).

Lúc `10:19`, khóa 15 phút vừa hết. Lộc mở hộp thoại xác thực lại trên trình duyệt 1. Lộc gõ sai 1 lần và nhận `401 invalid_credentials`; bộ đếm lên `1`, không khóa lại (TC-149 d). Lộc gõ đúng mật khẩu và nhận `204`; DB cập nhật `sessions.auth_time = 10:19` và xóa bộ đếm sai.

Lúc `10:20`, trình duyệt 1 gửi lại đúng request đổi mật khẩu bằng access token cấp lúc `10:19`. Claim `auth_time` trong token vẫn là `10:00`. API đọc `sessions.auth_time = 10:19` từ DB nên cho qua bước 10 phút.

Mật khẩu mới dài 8 đến 128 ký tự và chưa lộ trên HIBP (kho mật khẩu bị rò rỉ). API băm mật khẩu mới ngoài transaction rồi ghi DB. API đổi mật khẩu, thu hồi phiên trình duyệt 2 (`PasswordChanged`) và xóa bộ đếm IP 1.

API trả `204`. Trình duyệt 2 bị từ chối cả access token lẫn refresh token. Trình duyệt 1 vẫn gọi API và làm mới token bình thường (TC-50).

### Các quy tắc nghiệp vụ chính
- **Mốc xác thực lại 10 phút (FR-12, TC-60).** Trong 10 phút (`now - auth_time <= 10:00`), người dùng đổi mật khẩu được. Quá 10 phút, API trả `403 reauth_required`. Quy tắc này chặn người lạ chiếm quyền trên máy đang mở quên khóa màn hình.
- **Đổi mật khẩu thu hồi phiên khác, giữ phiên hiện tại (FR-10, UC-03 – Use Case ca sử dụng 03, TC-50).** Trình duyệt hiện tại sống tiếp. Thiết bị khác bị thu hồi ngay.
- **Dùng chung bộ đếm khóa với đăng nhập (FR-10, TC-149).** Ba API gồm đăng nhập, xác thực lại và đổi mật khẩu cùng tăng `login_lockouts` theo `(email, IP)`. Đủ 5 lần sai thì khóa 15 phút. Đang khóa thì trả `423` kể cả khi gõ đúng.
- **Phiên hiện tại vẫn sống khi bị khóa.** Khóa chỉ chặn kiểm mật khẩu ở cặp email + IP đó. Phiên đang mở không bị thu hồi và IP khác vẫn đăng nhập được.
- **Kiểm độ dài và HIBP cho mật khẩu mới (BR-01, BR-03, TC-152).** Mật khẩu mới dài 8 đến 128 ký tự. Nếu HIBP báo lộ, API trả `400 password_pwned` và không tăng bộ đếm sai. Nếu HIBP lỗi, API cho qua (fail open) kèm log cảnh báo.
- **Không cần Turnstile ở hai API này (BR-46).** Cả hai đều yêu cầu người dùng đã đăng nhập nên dùng giới hạn ghi chung 60 lần/phút.
- **Không ghi dữ liệu nhạy cảm vào log (NFR-07).** API tuyệt đối không ghi mật khẩu, email hay IP đầy đủ. API chỉ ghi cảnh báo khi khóa tài khoản và khi HIBP lỗi.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  participant B as BFF
  participant A as API
  participant D as PostgreSQL
  participant H as HIBP
  B->>A: POST /api/auth/password/change (currentPassword, newPassword)
  A->>D: Đọc sessions.auth_time theo sid (revoked_at IS NULL)
  alt Quá 10 phút
    A-->>B: 403 reauth_required
    B->>A: POST /api/auth/reauthenticate (password)
    A->>D: Đọc user + kiểm login_lockouts
    A->>A: Kiểm mật khẩu (hoặc băm giả nếu thiếu hash)
    A->>D: BEGIN; UPDATE sessions.auth_time; DELETE login_lockouts; COMMIT
    A-->>B: 204
    B->>A: Gửi lại POST /api/auth/password/change (cùng access token cũ)
  end
  A->>A: Kiểm độ dài currentPassword (1..128) và newPassword (8..128)
  A->>D: Đọc user + kiểm login_lockouts
  A->>A: Kiểm currentPassword (hoặc băm giả nếu thiếu hash)
  A->>H: Gửi 5 ký tự đầu SHA-1 (tối đa 3 giây)
  A->>A: Băm PBKDF2 mật khẩu mới ngoài transaction
  A->>D: BEGIN; CAS UPDATE users; thu hồi sessions khác; đánh dấu refresh_tokens; DELETE login_lockouts; COMMIT
  A-->>B: 204
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `ReauthenticationEndpoints` | Lấy `userId`, `sessionId`, kiểm IP khác null, validate `password` | `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationEndpoints.cs:10-67` | Thiếu token trả `401`; thiếu IP trả `500`; sai độ dài trả `400` |
| 2 | `ReauthenticationService` | Chuẩn hóa IPv4-mapped, đọc user, kiểm khóa `login_lockouts` | `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationService.cs:18-41` | Đang khóa trả `423 locked` kèm `retryAfterSeconds` và log cảnh báo |
| 3 | `ReauthenticationService` | Kiểm mật khẩu (băm giả nếu `PasswordHash` null); sai thì tăng bộ đếm | `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationService.cs:43-56` | Sai trả `401 invalid_credentials`; đủ 5 lần khóa 15 phút |
| 4 | `ReauthenticationService` | Trong 1 transaction: cập nhật `sessions.auth_time = now` rồi xóa bộ đếm | `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationService.cs:58-73` | Cập nhật 0 dòng trả `401`; lỗi xóa bộ đếm rollback cả `auth_time` |
| 5 | `PasswordChangeEndpoints` | Lấy `userId`, `sessionId`, kiểm IP khác null, gọi `ChangeAsync` | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeEndpoints.cs:10-54` | Thiếu token trả `401`; thiếu IP trả `500` |
| 6 | `PasswordChangeService` | Đọc `sessions.auth_time` từ DB qua `ReauthPolicy.IsRecentAsync` | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:37-40` | Quá 10 phút trả `403 reauth_required` trước mọi kiểm tra khác |
| 7 | `PasswordChangeService` | Kiểm độ dài `currentPassword` (1..128) và `newPassword` (8..128) | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:42-53` | Sai độ dài trả `400 validation_failed` đúng trường, không chạm khóa |
| 8 | `PasswordChangeService` | Đọc user, kiểm khóa `login_lockouts`, kiểm mật khẩu hiện tại | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:55-83` | Khóa trả `423`; sai trả `400` ở `currentPassword` và tăng bộ đếm |
| 9 | `PasswordChangeService` | Gọi HIBP kiểm mật khẩu mới; băm PBKDF2 ngoài transaction | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:85-95` | Bị lộ trả `400 password_pwned`, bộ đếm không tăng; lỗi thì cho qua |
| 10 | `PasswordChangeService` | Trong 1 transaction: CAS `UPDATE users`, thu hồi phiên khác, xóa `login_lockouts` | `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:97-127` | CAS 0 dòng trả `400` ở `currentPassword`, không tăng bộ đếm; lỗi bước sau rollback toàn bộ |

### Các nhánh lỗi chính
- Thiếu access token hoặc phiên đã thu hồi. Trả `401 unauthenticated`; người dùng phải đăng nhập lại.
- Thiếu `X-LearnOps-Client-IP` trên cả hai API. Trả `500 internal_error` kèm log cảnh báo.
- Lần xác thực gần nhất quá 10 phút khi gọi đổi mật khẩu. Trả `403 reauth_required` trước cả kiểm độ dài; trình duyệt mở hộp thoại xác thực lại (TC-60).
- Thiếu `password` hoặc dài hơn 128 ký tự ở xác thực lại. Trả `400 validation_failed` (`errors.password`), không tăng bộ đếm.
- Thiếu `currentPassword` hoặc `newPassword` ngoài 8–128 ký tự. Trả `400 validation_failed` đúng trường, kiểm trước bước khóa (TC-152).
- Cặp email + IP đang khóa 15 phút. Trả `423 locked` kèm `retryAfterSeconds`, kể cả khi gõ đúng (TC-149).
- Sai mật khẩu ở xác thực lại. Trả `401 invalid_credentials` và tăng bộ đếm chung.
- Sai mật khẩu hiện tại ở đổi mật khẩu. Trả `400 validation_failed` (`errors.currentPassword`) và tăng bộ đếm chung (TC-50).
- Mật khẩu mới bị lộ theo HIBP. Trả `400 password_pwned`; mật khẩu không đổi và bộ đếm không tăng.

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/ReauthPolicy.cs` | Giữ hằng số `MaxAge = 10 phút` và hàm `IsRecentAsync` đọc `sessions.auth_time` từ DB | 1 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationModels.cs` | Khai báo request và result cho API xác thực lại | 2 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationService.cs` | Xử lý kiểm khóa, kiểm mật khẩu (kèm băm giả), cập nhật `auth_time` và xóa bộ đếm | 3 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationEndpoints.cs` | Ánh xạ `POST /api/auth/reauthenticate`, validate mật khẩu và map lỗi HTTP | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeModels.cs` | Khai báo request, validation và result cho API đổi mật khẩu | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs` | Xử lý đủ thứ tự kiểm tra, gọi HIBP, băm ngoài transaction và đổi trong 1 transaction | 6 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeEndpoints.cs` | Ánh xạ `POST /api/auth/password/change` và map kết quả sang Problem Details | 7 |
| `apps/api/tests/LearnOps.Api.Tests/ReauthenticationTests.cs` | Bộ 13 test tích hợp cho xác thực lại trên Postgres thật riêng | 8 |
| `apps/api/tests/LearnOps.Api.Tests/PasswordChangeTests.cs` | Bộ 19 test tích hợp cho đổi mật khẩu, tranh chấp đồng thời và rollback | 9 |

### File của phiếu trước đã sửa
- `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs:16`, `36`. Thêm mã `ApiError.ReauthRequired` (`403`, `reauth_required`) vào danh sách mã lỗi.
- `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx:141-152` và `ErrorTexts.en.resx:141-152`. Thêm tiêu đề/chi tiết cho `reauth_required` và lỗi trường `password_change.*` song ngữ.
- `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:46-47`. Đăng ký DI (Dependency Injection – tiêm phụ thuộc) cho `ReauthenticationService` và `PasswordChangeService`.
- `apps/api/src/LearnOps.Api/Program.cs:55-56`. Gắn hai route `MapReauthenticationEndpoints()` và `MapPasswordChangeEndpoints()` vào ứng dụng.

## 4. Các kỹ thuật dùng

### 4.1 Kiểm mốc 10 phút bằng `sessions.auth_time` trong DB thay vì claim JWT
- **Là gì:** Cơ chế này giống bảo vệ xem sổ ký tên ở cổng thay vì chỉ nhìn tờ vé in sẵn giờ vào. Hàm `ReauthPolicy.IsRecentAsync` đọc cột `sessions.auth_time` trong PostgreSQL theo `sid` mỗi lần kiểm.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/ReauthPolicy.cs:9-20` và `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:37-40`.
- **Vì sao cần:** Access token sống 5 phút và giữ claim `auth_time` cũ sau khi xác thực lại. Đọc DB giúp xác thực lại có hiệu lực ngay mà không phải cấp token mới (FR-12, TC-60). Mốc biên `now - value <= MaxAge` giữ đúng 10:00 vẫn hợp lệ.
- **Ví dụ có số:** Lộc đăng nhập lúc `10:00`, làm mới token lúc `10:07`, `10:11`, `10:15`, `10:19`. Lúc `10:19`, Lộc xác thực lại nên DB ghi `auth_time = 10:19`. Lúc `10:20`, Lộc gọi đổi mật khẩu bằng token cấp lúc `10:19` (claim vẫn `10:00`). API đọc DB thấy `10:19` cách 1 phút nên trả `204`.
- **Nếu bỏ đi thì hỏng gì:** Nếu đọc claim JWT, request gửi lại ngay sau xác thực lại vẫn dính `403 reauth_required`. Nếu đổi `<=` thành `<`, đúng giây thứ `10:00` bị từ chối oan.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đọc claim `auth_time` trong JWT | Bớt 1 câu `SELECT` | Xác thực lại không có hiệu lực cho tới khi cấp token mới | BFF phải đổi thêm token sau xác thực lại |
  | Cấp cặp token mới khi xác thực lại | Đồng bộ claim trong JWT | Tăng phức tạp xoay vòng refresh token ở BFF | Trái ADR-0003 (BFF giữ phiên tối giản) |

- **Có tối ưu hơn được không:** Khi tải tăng rất cao, có thể cache `auth_time` cùng trạng thái phiên trong Redis. Ở tải dưới 1 QPS (Queries Per Second – số truy vấn mỗi giây), đọc theo khóa chính `sessions.id` tốn dưới 1 ms.

### 4.2 Thứ tự kiểm tra chặt theo spec ở đổi mật khẩu
- **Là gì:** Giống kiểm tra theo danh sách từ cổng ngoài vào két sắt trong nhà. API kiểm lần lượt: mốc 10 phút → độ dài mật khẩu → khóa email + IP → mật khẩu cũ → HIBP.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:37-90`.
- **Vì sao cần:** Bảo đảm phản hồi lỗi khớp sơ đồ hoạt động trong spec (FR-10, FR-12, BR-01, BR-03). Mật khẩu mới quá ngắn bị từ chối trước khi chạm bộ đếm khóa. Mật khẩu hiện tại sai bị chặn trước khi gọi dịch vụ ngoài HIBP.
- **Ví dụ có số:** Lúc `10:11`, Lộc quá 10 phút và gửi mật khẩu mới 7 ký tự → trả `403 reauth_required`. Lúc `10:05` (còn trong 10 phút, đang khóa `423`), Lộc gửi mật khẩu mới 7 ký tự → trả `400 validation_failed`. Nếu Lộc gửi mật khẩu cũ đúng nhưng mật khẩu mới lộ trên HIBP → trả `400 password_pwned`, bộ đếm không tăng.
- **Nếu bỏ đi thì hỏng gì:** Nếu kiểm khóa trước độ dài, người dùng gõ thiếu ký tự lúc đang khóa nhận `423` thay vì lỗi ô nhập liệu. Nếu gọi HIBP trước mật khẩu cũ, request sai mật khẩu biến API thành bàn đạp dội request ra HIBP.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Validate độ dài ngay ở endpoint | Dừng sớm ở lớp HTTP | Sai thứ tự spec khi đồng thời quá 10 phút | Trả `400` thay vì `403 reauth_required` |

- **Có tối ưu hơn được không:** Không. Cả năm bước kiểm đều rẻ, rõ ràng và theo đúng thứ tự bảo mật.

### 4.3 Dùng chung `LoginLockoutService` và chuẩn hóa IPv4-mapped IPv6
- **Là gì:** Giống một sổ ghi lỗi dùng chung cho cả ba quầy cửa. Cả đăng nhập, xác thực lại và đổi mật khẩu cùng gọi `LoginLockoutService` theo khóa `(email, IP)`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/ReauthenticationService.cs:25`, `36-41`, `76-83` và `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:33`, `63-68`, `130-137`. Email lấy từ DB theo `userId`, không lấy từ request.
- **Vì sao cần:** Chặn kẻ chiếm phiên đoán mật khẩu hiện tại vô hạn (TC-149). Chuẩn hóa `::ffff:a.b.c.d` về IPv4 ngăn lách khóa khi caller nội bộ truyền dạng IPv6 ánh xạ.
- **Ví dụ có số:** Từ `10:02` đến `10:04`, Lộc sai 3 lần ở đăng nhập (`10.1.1.5`), 1 lần ở xác thực lại (`::ffff:10.1.1.5`) và 1 lần ở đổi mật khẩu (`10.1.1.5`). Tổng là `5`, khóa 15 phút tới `10:19`. Lần thứ 6 gõ đúng mật khẩu nhận `423` với `retryAfterSeconds = 900`.
- **Nếu bỏ đi thì hỏng gì:** Nếu mỗi API dùng bộ đếm riêng, kẻ tấn công có tới 15 lượt đoán mỗi 15 phút thay vì 5. Nếu quên chuẩn hóa IPv4-mapped, caller trực tiếp tạo hai dòng khóa khác nhau cho cùng một IP.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đếm bộ đếm sai trong RAM | Nhanh hơn vài ms | Mất bộ đếm khi API khởi động lại trên gói free | Trái yêu cầu giữ khóa bền vững (ADR-0006) |
  | Khóa toàn bộ tài khoản (mọi IP) | Chặn tấn công phân tán | Kẻ xấu khóa oan người dùng ở mọi nơi | Spec chỉ khóa cặp email + IP |

- **Có tối ưu hơn được không:** Khi chạy nhiều bản API, `login_lockouts` trong PostgreSQL vẫn đúng nhờ `ON CONFLICT` nguyên tử. Không cần chuyển sang Redis cho tới khi DB trở thành nút thắt.

### 4.4 Băm giả khi thiếu mật khẩu và băm PBKDF2 ngoài transaction
- **Là gì:** Giống thợ khóa cân thử một chìa mẫu cho cửa không dùng ổ khóa, và gia công chìa mới xong mới mở cửa két. Khi `users.PasswordHash` là `null`, API vẫn chạy kiểm băm giả. Khi đổi mật khẩu, API chạy PBKDF2 (hàm băm mật khẩu chậm) trước khi mở transaction.
- **Dùng ở đâu:** Băm giả ở `ReauthenticationService.cs:43-49` và `PasswordChangeService.cs:70-76`. Băm trước transaction ở `PasswordChangeService.cs:92-95`.
- **Vì sao cần:** Thời gian phản hồi không lộ việc tài khoản chỉ đăng nhập Google/GitHub (đợt 2). Băm ngoài transaction tránh giữ khóa dòng DB suốt lúc máy chủ chạy PBKDF2.
- **Ví dụ có số:** Hai tài khoản có và không có `password_hash` cùng gọi xác thực lại bằng mật khẩu sai. Cả hai đều chạy một lượt PBKDF2 tương đương, tăng bộ đếm lên `1` và trả cùng mã lỗi (`401` ở xác thực lại, `400` ở đổi mật khẩu).
- **Nếu bỏ đi thì hỏng gì:** Bỏ băm giả làm tài khoản không mật khẩu trả nhanh hơn nhiều lần, lộ thông tin tài khoản. Băm trong transaction giữ kết nối DB lâu gấp nhiều lần khi có nhiều request đổi mật khẩu đồng thời.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Trả lỗi riêng "tài khoản không có mật khẩu" | Rõ nghĩa cho đợt 1 | Lệch chuẩn phòng lộ thông tin ở đợt 2 | Quyết định 8 của phiếu chọn xử lý như sai |

- **Có tối ưu hơn được không:** Ở đợt 2 khi có tài khoản Google/GitHub, giao diện sẽ ẩn form đổi mật khẩu dựa trên `GET /api/me`. API vẫn giữ băm giả làm lớp phòng thủ thứ hai.

### 4.5 CAS theo `password_hash` và thu hồi phiên khác theo thứ tự `sessions` → `refresh_tokens`
- **Là gì:** CAS là lệnh `UPDATE ... WHERE password_hash = <hash vừa kiểm>` chỉ ghi khi mật khẩu chưa ai đổi. Sau đó API thu hồi các phiên khác (`id <> sid`), đánh dấu refresh token của chúng đã dùng và xóa bộ đếm sai trong cùng transaction.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/PasswordChangeService.cs:97-127`.
- **Vì sao cần:** Ngăn hai request đổi mật khẩu đồng thời ghi đè lẫn nhau (bài học rehash ở 4b). Giữ thứ tự khóa `sessions` → `refresh_tokens` giống `SessionService` để tránh deadlock (kẹt khóa chéo) khi đua với làm mới token hoặc đăng xuất.
- **Ví dụ có số:** Lúc `10:20`, hai request cùng phiên gửi đúng mật khẩu cũ với hai mật khẩu mới khác nhau. Request thắng cập nhật `1` dòng, thu hồi phiên khác và trả `204`. Request thua nhận `0` dòng, rollback và trả `400` ở `currentPassword` mà không tăng bộ đếm sai.
- **Nếu bỏ đi thì hỏng gì:** Bỏ điều kiện `u.PasswordHash == user.PasswordHash` khiến cả hai request đều trả `204` và bên sau âm thầm ghi đè mật khẩu bên trước. Bỏ điều kiện `s.Id != sessionId` khiến trình duyệt đang đổi mật khẩu bị đăng xuất luôn.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Tăng bộ đếm sai khi CAS trả `0` | Ít suy nghĩ nhánh | Phạt oan người dùng khi bấm đúp nút Lưu | Quyết định 7 của phiếu cấm tăng bộ đếm |
  | Thu hồi hết mọi phiên kể cả phiên hiện tại | Code ngắn hơn | Người dùng tự bị văng ra ngay sau khi đổi | Trái spec FR-10 và TC-50 |

- **Có tối ưu hơn được không:** Hiện API không hủy email đặt lại chờ gửi khi đổi mật khẩu. Nếu sau này muốn chặn thêm trường hợp đó, có thể tái dùng `IEmailOutbox.CancelPendingAsync` như phiếu 4d.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Giả sử kẻ xấu lấy được máy tính Lộc quên khóa màn hình sau 11 phút rồi muốn đổi mật khẩu để chiếm tài khoản. Lớp `ReauthPolicy.IsRecentAsync` đọc `sessions.auth_time` trong DB và chặn ngay bằng `403 reauth_required`. Nếu kẻ xấu thử mở hộp thoại xác thực lại và đoán mật khẩu, `LoginLockoutService` cộng dồn với các lần sai từ đăng nhập. Đủ 5 lần, IP đó bị khóa 15 phút kể cả khi đoán trúng ở lần 6. Chuẩn hóa IPv4-mapped chặn việc lách khóa bằng dạng địa chỉ khác. Khi Lộc quay lại xác thực đúng ở `10:19`, DB cập nhật `sessions.auth_time` ngay mà không cần đổi JWT. Lúc Lộc gửi đổi mật khẩu ở `10:20`, thứ tự kiểm chặt giúp không gọi HIBP cho mật khẩu cũ sai. Cuối cùng, CAS `password_hash` và transaction duy nhất bảo đảm hai lần bấm đúp không ghi đè nhau. Nếu thu hồi phiên khác lỗi giữa chừng, DB rollback toàn bộ nên mật khẩu cũ và phiên khác vẫn nguyên vẹn.

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Triệu chứng thật | Nguyên nhân | Cách sửa | Cách phòng và test giữ |
|---|---|---|---|---|
| 11 trích dẫn ở tài liệu cũ bị dời dòng | `kiem-trich-dan.py` báo 11 lỗi ở `04a`, `04b`, `04c1`, `04d` | Thêm `using` và đăng ký DI/endpoint vào `AccountsSetup.cs` và `Program.cs` | Chạy `python scripts/kiem-trich-dan.py --sua` rồi chạy lại được `252 trích dẫn, 0 lỗi` | Luôn chạy `kiem-trich-dan.py` không truyền tên file sau mỗi phiếu |
| Stryker chạy quá chậm rồi ra 0 mutant | Lượt 1 kẹt hơn 10 phút ở `Capturing per-test coverage for 371 tests`; lượt 2 báo `0 total mutants will be tested` | Lượt 1 không lọc test class nên chạy từng test một trên Testcontainers; lượt 2 bọc dấu `'` trong `--mutate "['...']"` trên PowerShell | Thêm `--test-case-filter "FullyQualifiedName~PasswordChangeTests"` và bỏ dấu `'` ở `--mutate "**/PasswordChange/PasswordChangeService.cs"`; kết quả `85.00%` (`51` killed, `8` survived, `1` `NoCoverage`) | Ghi rõ cú pháp Stryker chuẩn PowerShell kèm `--test-case-filter` trong báo cáo phiếu |
| 3 khoảng trống assert do Stryker tìm ra | 5/8 mutant sống ở dòng `48`, `66` (×2), `133` (×2) của `PasswordChangeService.cs` | Test thiếu `currentPassword` chỉ kiểm khóa JSON mà không kiểm đúng thông điệp và bộ đếm `0`; test `TC-149` không kiểm các lần 1–4 không log `"khóa"` và lần 6 có log `"đang tạm khóa"` | Siết assert ở `Thieu_currentPassword_hoac_newPassword_tra_400_dung_truong` và `TC149a_b_c_...`; thử ngược lại cả 3 lỗi đều đỏ đúng chỗ | Sau mỗi lượt Stryker, phân loại từng mutant sống và siết assert thật trước khi kết thúc phiếu |

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Đọc claim `auth_time` trong JWT thay cho DB | Xác thực lại xong vẫn bị `403` cho tới khi token mới được cấp | `Access_token_cap_truoc_khi_xac_thuc_lai_van_doi_mat_khau_duoc_vi_doc_DB` |
| Viết `now - value < MaxAge` thay vì `<=` | Đúng mốc `10:00` bị từ chối oan | `Bien_cua_so_10_phut_9_59_va_10_00_tra_204_10_01_tra_403` |
| Bỏ `s.Id != sessionId` khi thu hồi phiên | Phiên đang đổi mật khẩu tự bị thu hồi (TC-50) | `TC50_Doi_mat_khau_o_trinh_duyet_1_sai_roi_dung_thu_hoi_trinh_duyet_2_giu_trinh_duyet_1` |
| Bỏ điều kiện `u.PasswordHash == user.PasswordHash` | Hai request song song đều trả `204` và ghi đè nhau | `Hai_request_doi_mat_khau_cung_luc_dung_1_lan_204_1_lan_400_khong_tang_bo_dem` |
| Bỏ xóa bộ đếm sai khi xác thực lại thành công | Người dùng vừa xác thực đúng vẫn dính bộ đếm cũ | `Bon_lan_sai_roi_go_dung_tra_204_reset_bo_dem_sai_tiep_khong_khoa` |
| Kiểm khóa trước kiểm độ dài mật khẩu mới | Trả `423` thay vì `400` khi gửi mật khẩu 7 ký tự lúc đang khóa | `Thu_tu_kiem_dang_khoa_va_mat_khau_7_ky_tu_tra_400` |
| Tăng bộ đếm sai khi HIBP báo lộ | Người dùng đổi mật khẩu yếu bị khóa oan | `HIBP_bao_lo_tra_400_password_pwned_khong_doi_va_khong_tang_bo_dem` |

## 8. Câu hỏi tự kiểm

1. **Vì sao phải đọc `sessions.auth_time` từ DB thay vì tin claim `auth_time` trong access token?**
   <details><summary>Đáp án</summary>Access token sống 5 phút và giữ claim cũ sau khi xác thực lại. Đọc DB theo `sid` giúp xác thực lại có hiệu lực ngay mà không cần cấp token mới.</details>
2. **Nếu người dùng quá 10 phút và gửi mật khẩu mới 7 ký tự, API phải trả mã gì?**
   <details><summary>Đáp án</summary>`403 reauth_required`. Theo đúng activity diagram của spec, bước kiểm 10 phút luôn chạy trước bước kiểm độ dài.</details>
3. **Chuyện gì xảy ra nếu bỏ điều kiện `u.PasswordHash == user.PasswordHash` khi đổi mật khẩu?**
   <details><summary>Đáp án</summary>Hai request đổi mật khẩu cùng lúc đều cập nhật thành công (`204`). Request chạy sau âm thầm ghi đè mật khẩu của request trước.</details>
4. **Khi hai request đổi mật khẩu đua nhau và request thứ hai cập nhật 0 dòng, có tăng bộ đếm sai không?**
   <details><summary>Đáp án</summary>Không. Request thứ hai vẫn trả `400 validation_failed` ở `currentPassword` nhưng không gọi `RecordFailureAsync`, tránh phạt oan khi bấm đúp.</details>
5. **Tại sao xác thực lại không cấp refresh token mới và không thu hồi các phiên khác?**
   <details><summary>Đáp án</summary>Xác thực lại chỉ xác nhận người cầm phiên hiện tại đúng là chủ tài khoản để làm thao tác nhạy cảm. Đổi mật khẩu mới cần thu hồi các phiên khác.</details>
6. **(Phỏng vấn) Nếu hệ thống có 100 nghìn người dùng và chạy 5 bản API, phần nào ở chức năng này cần đổi?**
   <details><summary>Đáp án</summary>Câu đọc `sessions.auth_time` và bộ đếm `login_lockouts` trong PostgreSQL vẫn đúng khi chạy nhiều bản. Khi DB chịu tải đọc lớn, thêm cache Redis ngắn hạn cho trạng thái phiên (`revoked_at`, `auth_time`) và cập nhật cache ngay khi xác thực lại hoặc thu hồi phiên. Bộ giới hạn ghi 60 lần/phút trong RAM cũng cần chuyển sang Redis để không thành 5 × 60 lần/phút.</details>

## 9. Tài liệu tham khảo
- [OWASP Authentication Cheat Sheet – Re-authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
- [PostgreSQL Documentation – Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [HIBP Pwned Passwords Range API](https://haveibeenpwned.com/API/v3#PwnedPasswords)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- Tài liệu nội bộ: [spec đổi mật khẩu](../api/xac-thuc/doi-mat-khau.md); [spec xác thực lại](../api/xac-thuc/xac-thuc-lai.md).
- Quyết định kiến trúc: [ADR-0001 modular monolith](../adr/0001-tach-service.md); [ADR-0003 đăng nhập BFF](../adr/0003-dang-nhap-bff.md); [ADR-0004 IP thật và khóa nội bộ](../adr/0004-truyen-ip-that.md).
