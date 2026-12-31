# ADR-0007: Tên miền gửi email

Ngày: 18/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc chọn phương án 1, 18/12/2026; Lộc soát nội dung 21/12/2026) · Liên quan: FR-01, FR-10, BR-29, NFR-04, TC-146; [ADR-0006](0006-ha-tang-render.md)

## Bối cảnh
- Email (đăng ký, đặt lại mật khẩu, thông báo) gửi qua Resend gói free: 100 email/ngày, 3.000/tháng, tối đa 3 tên miền đã xác minh (tra tài liệu Resend 18/12/2026). Khi chưa xác minh tên miền, Resend chỉ cho gửi tới email của chủ tài khoản, nên chưa dùng thật được.
- Không xác minh được `onrender.com` vì không phải tên miền của mình (ADR-0006).
- Render gói free chặn kết nối ra cổng SMTP 25, 465, 587 từ 09/2025 (changelog Render), nên không gửi được qua SMTP của Gmail; chỉ gửi được qua HTTPS API của nhà cung cấp email.
- Brevo free (300 email/ngày) không cho dùng địa chỉ Gmail làm người gửi, vẫn yêu cầu tên miền đã xác thực (trợ giúp Brevo), nên đổi nhà cung cấp không bỏ được việc cần tên miền.
- Ngân sách 0 đồng (NFR-04).

## Phương án
1. **Tên miền con miễn phí `<tên>.is-a.dev`** (chọn): đăng ký bằng pull request vào repo `is-a-dev/register`, hỗ trợ bản ghi MX và TXT, cho tạo tên miền con lồng nhau khi đã sở hữu tên cha. Miễn phí, không hết hạn.
2. **Tên miền từ GitHub Student Developer Pack** (Name.com hoặc Namecheap): miễn phí năm đầu, từ năm thứ 2 tốn khoảng 15–20 USD/năm. Cần tài khoản sinh viên.
3. **Gmail API (OAuth, HTTPS)** gửi từ Gmail cá nhân: không cần tên miền, nhưng gắn app vào tài khoản cá nhân, phải giữ refresh token và lo màn hình đồng ý OAuth.

## Quyết định
- Dùng `<tên>.is-a.dev`. Tên do Lộc chọn. Lộc **tự viết** pull request, vì is-a.dev ghi rõ không nhận yêu cầu do AI tạo. LearnOps là dự án cá nhân phi thương mại, đúng điều khoản của is-a.dev (chỉ dành cho cá nhân và dự án phi thương mại, cấm dùng cho mục đích thương mại và cấm gửi thư rác).
- Bản ghi cho Resend (giá trị lấy từ trang Domains của Resend, không chép từ tài liệu này): MX + TXT (SPF) ở `send.<tên>`, TXT (DKIM) ở `resend._domainkey.<tên>`, thêm TXT DMARC `p=none` ở `_dmarc.<tên>`. Mỗi tên là một file JSON riêng trong repo is-a.dev (vd `send.<tên>.json`). Tên có dấu gạch dưới chưa chắc được duyệt (tài liệu is-a.dev có ví dụ `mail._domainkey` hợp lệ nhưng cũng có ví dụ tên gạch dưới không hợp lệ): NOT VERIFIED, kiểm khi PR được duyệt.
- Gửi PR trước lần deploy đầu tiên (khoảng tuần 7), vì is-a.dev không cam kết thời gian duyệt. Trong lúc dev, email đi vào Mailpit chạy local, không cần tên miền.
- **Đổi được sau này mà không sửa code:**
  - Code không ghi cứng tên miền. Địa chỉ người gửi đọc từ biến môi trường `EMAIL_FROM`, gốc của link trong email đọc từ `APP_BASE_URL`, khóa đọc từ `RESEND_API_KEY`.
  - API gửi qua interface `IEmailSender`. Hiện có 2 cài đặt: Resend (HTTPS, chạy trên Render) và SMTP (Mailpit khi dev). Chọn bằng biến `EMAIL_PROVIDER`. Đổi nhà cung cấp chỉ cần viết thêm 1 cài đặt.
  - Outbox chỉ lưu `payload` (dữ liệu hiển thị), không lưu địa chỉ người gửi hay link tuyệt đối; link và mã tạo lúc gửi (BR-29). Email còn trong hàng đợi lúc đổi tên miền sẽ đi bằng tên miền mới.
  - **Thủ tục đổi tên miền:** (1) thêm và xác minh tên miền mới trên Resend (free cho 3 tên miền, nên giữ được cả cũ lẫn mới trong lúc đổi); (2) đổi `EMAIL_FROM` trong secret của Render rồi deploy lại; (3) chạy TC-146; (4) sau 7 ngày không có lỗi thì gỡ tên miền cũ khỏi Resend.

## Hệ quả
- Tốt: 0 đồng, không hết hạn; Lộc học thật cách SPF, DKIM, DMARC hoạt động; đổi sang tên miền khác chỉ là việc cấu hình.
- Xấu: is-a.dev cung cấp "như hiện có", không cam kết hoạt động liên tục, có thể từ chối hoặc thu hồi tên miền bất cứ lúc nào; khi đó email ngừng tới lúc đổi tên miền xong. Tên miền con trên miền dùng chung nên dễ bị lọc vào spam hơn tên miền riêng (màn hình chờ đã nhắc kiểm thư mục spam, TC-120). Phụ thuộc thời gian duyệt PR.

- Trần 3.000 email/tháng: BR-29 chừa 100 email cuối tháng cho đặt lại mật khẩu và cảnh báo bảo mật; hết trần thì dừng gửi tới tháng sau (Lộc chọn 21/12/2026, TC-167).

## Tạm thời khi chưa có tên miền (Lộc chọn 31/12/2026)
- Gửi bằng phương án 3 (Gmail API) để người ngoài đăng ký được ngay: `EMAIL_PROVIDER=gmail`. Cấp quyền bằng `scripts/trien-khai/cap-quyen-gmail.mjs`, chỉ xin quyền gửi (`gmail.send`), không đọc được hộp thư.
- Ứng dụng trên Google Cloud phải ở trạng thái **In production**; để Testing thì quyền gửi hết hạn sau 7 ngày.
- Đánh đổi: người nhận thấy địa chỉ Gmail; đổi mật khẩu Google thì phải cấp quyền lại; Gmail không có khóa chống gửi trùng, nên gửi lại có thể thành hai thư giống hệt nhau (ADR-0008).
- Có tên miền thì đổi `EMAIL_PROVIDER` về `resend`, không sửa code.

## Khi nào xem lại
- PR bị từ chối, hoặc bản ghi `resend._domainkey` không được duyệt: chuyển phương án 2.
- is-a.dev thu hồi tên miền, hoặc email vào spam nhiều (người dùng báo không nhận được thư): chuyển phương án 2 theo thủ tục đổi tên miền ở trên.
- LearnOps chuyển sang thương mại: không còn đúng điều khoản is-a.dev, phải mua tên miền riêng.
