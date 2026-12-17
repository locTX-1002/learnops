# ADR-0003: Đăng nhập theo mô hình BFF, phiên lưu trong DB

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc, vòng 11, 17/12/2026) · Liên quan: SRS FR-01, FR-02, FR-12, BR-16..BR-18, BR-33

## Bối cảnh
- Lộc yêu cầu tham khảo mô hình đăng nhập mới, chống lộ thông tin và chống hacker (vòng grilling 1).
- RFC 10017 (BCP 212, 08/2026) "OAuth 2.0 for Browser-Based Applications" khuyến nghị BFF là mô hình an toàn nhất cho app chạy trên trình duyệt: không để token nào trong JavaScript.
- Phải thu hồi phiên ngay (đăng xuất từ xa, đổi mật khẩu, phát hiện dùng lại token).

## Phương án
1. **SPA giữ JWT** trong localStorage/bộ nhớ: đơn giản, phổ biến trong tutorial. Nhưng một lỗi XSS là lấy được token; JWT không thu hồi ngay được.
2. **Cookie phiên trực tiếp từ API .NET** (cookie auth của ASP.NET Core Identity): an toàn, đơn giản. Nhưng trình duyệt gọi thẳng API khác origin với Next.js, phải xử lý CORS + CSRF, và không học được mô hình token.
3. **BFF: Next.js giữ token phía máy chủ, trình duyệt chỉ có cookie phiên** (chọn).

## Quyết định
- Trình duyệt chỉ có cookie `__Host-` (HttpOnly, Secure, SameSite=Lax) chứa id phiên ngẫu nhiên. DB chỉ lưu hash (`bff.sessions.cookie_hash`).
- Next.js (BFF) giữ access token + refresh token phía máy chủ, gắn vào request gọi API. Token lưu ở bảng `bff.sessions` (schema `bff` riêng trong cùng database, user DB của BFF chỉ có quyền schema này), mã hóa AES-GCM bằng khóa chỉ BFF biết; cookie trình duyệt chỉ là id ngẫu nhiên, DB lưu hash. Access token sống 5 phút, mang id phiên; API kiểm `sessions.revoked_at` mỗi request nên thu hồi có hiệu lực ngay (BR-17).
- **Làm mới token chỉ chạy một lần mỗi phiên (single-flight, vòng 13):** khi nhiều request cùng gặp access token hết hạn (2 tab, dashboard + tự lưu), BFF khóa dòng `bff.sessions` bằng `SELECT … FOR UPDATE` trong transaction làm mới, cộng bảng nhớ trong tiến trình theo id phiên. Request đến sau chờ khóa rồi đọc lại token mới, không gửi lại refresh token cũ, nên không tự kích hoạt phát hiện dùng lại (BR-18, TC-101). Không thêm thời gian ân hạn ở API vì làm yếu khả năng phát hiện token bị đánh cắp.
- IP thật của người dùng truyền từ BFF sang API theo [ADR-0004](0004-truyen-ip-that.md).
- Phiên hết hạn khi 7 ngày không dùng hoặc 90 ngày từ lúc đăng nhập (vòng 15); thao tác nhạy cảm bắt xác thực lại nếu lần xác thực gần nhất quá 10 phút.
- Danh tính: ASP.NET Core Identity dùng qua `AddIdentityCore<User>` + **store tự viết** trên đúng các bảng của ERD (vòng 14): `UserManager`, `PasswordHasher`, passkey của .NET 10 ở đợt 3 qua `IUserPasskeyStore` (thuộc `Microsoft.Extensions.Identity.Core`). Không dùng `IdentityDbContext` nên không sinh 7 bảng `AspNet*` lệch ERD. Khóa đăng nhập dùng bảng `login_lockouts` (theo email + IP, kể cả email chưa có tài khoản (vòng 15)), không dùng khóa tài khoản có sẵn của Identity. Google/GitHub qua OAuth 2.0 + PKCE (đợt 2).
- Request làm thay đổi dữ liệu từ trình duyệt: SameSite=Lax + kiểm header `Origin` ở BFF (chống CSRF).
- Thiết bị nhận biết bằng cookie thiết bị dài hạn (BR-33, đợt 2).
- Không làm ở MVP: DBSC (Chrome mới có trên Windows), TOTP.

## Hệ quả
- Tốt: XSS không lấy được token; thu hồi phiên có hiệu lực ngay; đúng khuyến nghị hiện hành, có thể nói được trong phỏng vấn.
- Xấu: Next.js thành thành phần có trạng thái và nhạy cảm (giữ token, cần secret mã hóa); mỗi request thêm một lần đọc phiên ở DB; nhiều code hơn hẳn phương án 2 (xoay vòng, phát hiện dùng lại, đồng bộ hết hạn giữa BFF và API); BFF và API phải cùng tin một đồng hồ.

## Khi nào xem lại
- DBSC có trên đủ trình duyệt chính → thêm DBSC để gắn phiên với thiết bị.
- Đọc phiên ở DB làm p95 vượt 300 ms (NFR-01) → cache phiên ngắn hạn trong BFF, chấp nhận thu hồi trễ vài giây.
- Có app mobile → cần luồng token riêng cho mobile (ngoài phạm vi hiện tại).
