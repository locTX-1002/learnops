# ADR-0003: Đăng nhập theo mô hình BFF, phiên lưu trong DB

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc, vòng 11, 17/12/2026) · Liên quan: SRS FR-01, FR-02, FR-12, BR-16..BR-18, BR-33

## Bối cảnh
- Lộc yêu cầu tham khảo mô hình đăng nhập mới, chống lộ thông tin và chống hacker (vòng hỏi đáp 1).
- RFC 10017 (BCP 212, 08/2026) "OAuth 2.0 for Browser-Based Applications" khuyến nghị BFF là mô hình an toàn nhất cho app chạy trên trình duyệt: không để token nào trong JavaScript.
- Phải thu hồi phiên ngay (đăng xuất từ xa, đổi mật khẩu, phát hiện dùng lại token).

## Phương án
1. **SPA giữ JWT** trong localStorage/bộ nhớ: đơn giản, phổ biến trong tutorial. Nhưng một lỗi XSS là lấy được token; JWT không thu hồi ngay được.
2. **Cookie phiên trực tiếp từ API .NET** (cookie auth của ASP.NET Core Identity): an toàn, đơn giản. Nhưng trình duyệt gọi thẳng API khác origin với Next.js, phải xử lý CORS + CSRF, và không học được mô hình token.
3. **BFF: Next.js giữ token phía máy chủ, trình duyệt chỉ có cookie phiên** (chọn).

## Quyết định
- Trình duyệt chỉ có cookie `__Host-` (HttpOnly, Secure, SameSite=Lax) chứa id phiên ngẫu nhiên. DB chỉ lưu hash (`bff.sessions.cookie_hash`).
- Next.js (BFF) giữ access token + refresh token phía máy chủ, gắn vào request gọi API. Token lưu ở bảng `bff.sessions` (schema `bff` riêng trong cùng database, user DB của BFF chỉ có quyền schema này), mã hóa AES-GCM bằng khóa chỉ BFF biết; cookie trình duyệt chỉ là id ngẫu nhiên, DB lưu hash. Access token sống 5 phút, mang id phiên; API kiểm `sessions.revoked_at` mỗi request nên thu hồi có hiệu lực ngay (BR-17).
- **Làm mới token chỉ chạy một lần mỗi phiên (single-flight, vòng 13; sửa 17/12 theo review ngoài, Lộc đồng ý):** khi nhiều request cùng gặp access token hết hạn (2 tab, dashboard + tự lưu), BFF giữ một bảng trong bộ nhớ theo id phiên: request đầu giành lượt làm mới, **đọc lại dòng `bff.sessions`** (một request khác có thể vừa làm mới xong ngay trước đó): `token_version` đã đổi hoặc access token còn hạn thì dùng luôn, không gọi API; còn hết hạn mới gọi `/auth/refresh`;
  - các request đến trong lúc đó chờ chung kết quả;
  - chỉ xóa mục single-flight **sau khi** đã ghi token mới vào DB, để request đến sau đọc lại được token mới;
  - lượt làm mới thất bại (API trả 401, lỗi mạng, hết giờ) thì mọi request đang chờ nhận cùng kết quả lỗi và mục bị xóa trong `finally`, để phiên không bị kẹt;
  - không gửi lại refresh token cũ, nên không tự kích hoạt phát hiện dùng lại (BR-18, TC-101).
  - **Không giữ transaction hay khóa DB trong lúc gọi API**: API đang thức dậy có thể mất ~60 giây, giữ `SELECT … FOR UPDATE` suốt lúc đó chiếm kết nối Neon và dễ chạm giới hạn thời gian của transaction.
  - Lưu token mới bằng UPDATE có điều kiện `token_version` (khóa lạc quan); 0 dòng thì bỏ token vừa nhận và đọc lại dòng: còn dòng thì dùng token trong đó, không còn (vừa đăng xuất, bị xóa) thì xử lý như phiên hết hạn (xóa cookie, về trang đăng nhập).
  - Bảng single-flight phải là duy nhất trong tiến trình: làm mới token chỉ chạy ở một module của Node runtime (route handler/server), không chạy trong middleware Edge vì Edge là isolate riêng, có bảng riêng.
  - Điều kiện: Web + BFF chạy tối đa 1 bản (ADR-0006).
  - Rủi ro còn lại: lúc deploy, bản cũ và bản mới có thể chạy chồng vài giây; nếu đúng lúc đó cả hai cùng làm mới một phiên thì API thấy refresh token dùng lại, thu hồi phiên và gửi email cảnh báo nhầm, người dùng đăng nhập lại. Chấp nhận vì hiếm.
  - Trường hợp tương tự (Lộc chấp nhận 20/12/2026): API đã đổi token nhưng BFF không nhận được trả lời vì mất mạng hoặc quá giờ; lần sau BFF gửi token cũ, API thu hồi phiên và gửi email cảnh báo nhầm.
  - BFF ghi log mỗi lần gọi làm mới lỗi mạng/quá giờ và mỗi lần nhận `reused` để đếm; hay gặp thì xem lại (TC-153).
  - Khi cần từ 2 bản BFF: đánh dấu "đang làm mới" có hạn trong `bff.sessions` (UPDATE có điều kiện, commit ngay) thay cho bảng trong bộ nhớ.
  - Không thêm thời gian ân hạn ở API vì làm yếu khả năng phát hiện token bị đánh cắp.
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
