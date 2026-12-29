# STRIDE: đăng ký, đăng nhập, phiên, mật khẩu

Bản 0.2 · 21/12/2026 · Dựa trên SRS v1.12, ADR-0003, ADR-0004, ADR-0006, [API xác thực](../api/README.md) · Trạng thái: **Đã duyệt** (Lộc, 21/12/2026).

Phân tích nguy cơ theo 6 nhóm STRIDE cho phần xác thực đợt 1, làm trước khi code. Mỗi nguy cơ phải có cách chặn kèm test case, hoặc được ghi là rủi ro chấp nhận.

## Phạm vi

```mermaid
flowchart LR
  B["Trình duyệt<br/>(chỉ có cookie)"] -->|"1 · HTTPS, cookie"| F["Web + BFF<br/>(giữ token)"]
  F -->|"2 · khóa nội bộ, IP thật, access token"| A["API .NET"]
  A -->|"3"| D[("PostgreSQL")]
  F -->|"3"| D
  A -->|"4"| X["Turnstile, HIBP, Resend"]
  X -->|"5 · email có link, mã"| H["Hộp thư người dùng"]
```

Ranh giới tin cậy: (1) mọi thứ từ trình duyệt là không tin được; (2) API có URL công khai nên chỉ tin request có khóa nội bộ; (3) BFF và API dùng hai user DB riêng; (4) dịch vụ ngoài có thể lỗi hoặc chậm; (5) ai mở được hộp thư thì được coi là chủ email.

Cần bảo vệ: mật khẩu, refresh token, cookie phiên, link và mã trong email, thông tin email nào có tài khoản, hạn mức 100 email/ngày.

## S – Giả mạo danh tính

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| S1 | Dò mật khẩu của một tài khoản | Khóa email + IP sau 5 lần, Turnstile sau 3 lần; xác thực lại và đổi mật khẩu dùng chung bộ đếm | TC-03a, TC-133, TC-149 |
| S2 | Thử một mật khẩu trên nhiều tài khoản | 20 lần đăng nhập/phút mỗi IP, IPv6 gộp /64; chặn mật khẩu đã lộ | TC-107, TC-110, TC-04 |
| S3 | Dò mã 6 số hoặc link | Mã khóa sau 5 lần (10 lần thì 24 giờ); link là chuỗi ngẫu nhiên dài; 30 lần/phút mỗi IP | TC-129, TC-151 |
| S4 | Trộm và dùng lại refresh token | Token chỉ ở máy chủ, dùng một lần; dùng lại thì thu hồi phiên và gửi cảnh báo; 60 lần làm mới phiên/phút mỗi IP (bị 429 không thu hồi phiên) | TC-55, TC-58, TC-241 |
| S5 | Đăng ký bằng email người khác | Chỉ tạo tài khoản sau khi mở được hộp thư | TC-103 |
| S6 | Gọi thẳng API, tự khai IP | Bắt buộc khóa nội bộ, so thời gian cố định; bỏ header IP từ bên ngoài | TC-102, TC-136, TC-145 |

## T – Sửa dữ liệu

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| T1 | Trang khác gửi request thay người dùng (CSRF) | Cookie SameSite=Lax, BFF kiểm header `Origin` | TC-100 |
| T2 | Hai request cùng lúc vượt giới hạn hoặc tạo hai tài khoản | UPDATE có điều kiện, unique email, khóa đếm chỗ trong transaction | TC-95, TC-104, TC-129 |
| T3 | `returnTo` đưa người dùng sang trang lừa đảo | Chỉ nhận đường dẫn nội bộ | TC-115 |

## R – Chối bỏ

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| R1 | Không truy được phiên bị thu hồi vì sao | `sessions.revoke_reason`, `ip`, `user_agent`; log có correlation ID, giữ 7 ngày | TC-56, TC-75 |

## I – Lộ thông tin

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| I1 | Dò email nào có tài khoản | Đăng ký, quên mật khẩu, đăng nhập, nhập mã phản hồi như nhau | TC-47, TC-79, TC-132, TC-147 |
| I2 | Đo thời gian phản hồi để dò email | Đăng nhập email không tồn tại vẫn chạy băm mật khẩu giả; gửi email qua hàng đợi | TC-79 (đăng ký), TC-160 (đăng nhập, quên mật khẩu) |
| I3 | XSS lấy token | Trình duyệt không có token; cookie HttpOnly | TC-55 |
| I4 | Lộ DB | Mật khẩu băm; link, refresh token, cookie, vé lưu hash; mã 6 số lưu HMAC; token ở BFF mã hóa AES-GCM | TC-70, TC-106, TC-148 |
| I5 | Link lộ qua Referer hoặc log | Trang đặt mật khẩu không gửi Referer; log không ghi token, link, email | TC-130, TC-75, TC-161 |

Token của link nằm trên query string khi trình duyệt mở trang BFF (`?token=`) và trên đường dẫn khi BFF gọi 2 API kiểm link, nên log của BFF và API phải che cả hai (TC-161); mặc định nhiều framework ghi nguyên URL.

## D – Làm nghẽn dịch vụ

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| D1 | Đốt hết hạn mức email | Turnstile, 5 lần đăng ký/giờ mỗi IP, 10 yêu cầu quên mật khẩu/phút mỗi IP, 10 email/giờ mỗi IP, 3 email/giờ mỗi địa chỉ; để riêng 30 email/ngày cho đặt lại mật khẩu | TC-108, TC-134, TC-242 |
| D2 | Khóa tài khoản của người khác | Khóa theo cặp email + IP nên IP khác vẫn vào được; khóa nhập mã thì link vẫn dùng được | TC-03b, TC-129 |
| D3 | Bắt API băm mật khẩu liên tục | Giới hạn IP chạy trước khi đọc DB; mật khẩu tối đa 128 ký tự | TC-107, TC-152 |
| D4 | Turnstile lỗi làm chặn đăng ký, đăng nhập; HIBP lỗi làm chặn đặt mật khẩu | Quá 3 giây thì cho qua, ghi log | TC-04b, TC-133 |

## E – Vượt quyền

| # | Nguy cơ | Cách chặn | Test |
|---|---|---|---|
| E1 | Đọc dữ liệu người khác bằng id | Mọi truy vấn lọc theo chủ sở hữu, trả 404 | TC-98 |
| E2 | Chiếm phiên rồi đổi mật khẩu để giữ tài khoản | Cần mật khẩu cũ, xác thực lại sau 10 phút | TC-60, TC-149 |
| E3 | Phiên cũ vẫn dùng được sau khi đổi mật khẩu | Thu hồi phiên, API kiểm `revoked_at` mỗi request | TC-48, TC-50 |
| E4 | Lộ một user DB kéo theo cả hệ thống | BFF, API, job dùng user DB riêng, quyền tối thiểu | ADR-0002, kiểm khi viết migration |

## Rủi ro chấp nhận

Lộc chấp nhận cả 5 ngày 21/12/2026.

- **Nhiều IP cùng dò một tài khoản:** khóa theo cặp email + IP nên không chặn hết. Bù lại có Turnstile, chặn mật khẩu đã lộ, và không để kẻ xấu khóa được tài khoản của người khác (D2).
- **Bộ đếm tần suất về 0 khi API khởi động lại** (BR-47). Khóa đăng nhập, khóa nhập mã và giới hạn email nằm trong DB nên vẫn còn.
- **Turnstile lỗi thì cho qua** (BR-46): giới hạn theo IP và theo email vẫn áp.
- **Mất phản hồi khi làm mới token** thì phải đăng nhập lại và nhận cảnh báo nhầm (ADR-0003).
- **Chiếm được hộp thư là chiếm được tài khoản:** đợt 1 không có xác thực hai lớp.
