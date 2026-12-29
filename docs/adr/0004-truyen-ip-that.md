# ADR-0004: Truyền IP thật của người dùng từ BFF sang API

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc, vòng 13, 17/12/2026) · Liên quan: SRS FR-01 (khóa theo email + IP), BR-24 (10 email/giờ/IP), FR-08 (chặn khu vực theo IP), FR-12 (IP phiên); [ADR-0003](0003-dang-nhap-bff.md)

## Bối cảnh
- Mọi request đi `Trình duyệt → proxy biên (proxy của Render, có Cloudflare đứng trước) → Next.js BFF → API .NET`. API chỉ thấy IP của BFF.
- Nếu API dùng IP của BFF: mọi người chung một IP, khóa đăng nhập theo IP và giới hạn email theo IP khóa nhầm cả hệ thống.
- Nếu API tin thẳng `X-Forwarded-For`: client tự gửi header giả để né khóa đăng nhập, né giới hạn email, né chặn khu vực.

## Phương án
1. **API đọc `X-Forwarded-For` trực tiếp** (ForwardedHeadersMiddleware, tin mọi nguồn): đơn giản nhưng giả mạo được.
2. **BFF xác định IP, chuyển sang API qua header riêng có xác thực nội bộ** (chọn).
3. **Mọi request trình duyệt gọi thẳng API**: trái mô hình BFF (ADR-0003).

## Quyết định
- **BFF lấy IP theo số bước proxy tin cậy:** cấu hình `TRUSTED_PROXY_HOPS` (trên Render là `3`, đo bằng request thật ngày 28/12/2026, TC-145; mới đo từ một mạng, chưa đo từ 4G). BFF đọc `X-Forwarded-For` và lấy phần tử thứ `TRUSTED_PROXY_HOPS` **tính từ bên phải** (phần do proxy tin cậy thêm vào); mọi phần tử bên trái do client tự gửi bị bỏ qua. Mặc định `TRUSTED_PROXY_HOPS=1`. Khi dev không có proxy: dùng địa chỉ kết nối TCP.
- **Điều đã biết về Render (tra 18/12/2026):** tài liệu chính thức của Render không nói số proxy đứng trước app. Theo người dùng trên community và trang góp ý của Render, proxy của Render chỉ **nối thêm** IP vào `X-Forwarded-For`, không xóa phần client tự gửi, nên phần tử đầu tiên giả được. Có người đọc `CF-Connecting-IP`, nhưng chưa có xác nhận Render luôn đặt header này, và client cũng tự gửi được nó. Vì vậy **không bao giờ** lấy phần tử đầu tiên của `X-Forwarded-For`, không tin `CF-Connecting-IP`/`True-Client-IP` khi chưa kiểm.
- **Thủ tục chốt ở tuần 2 (TC-145):** deploy tạm một endpoint chỉ bật bằng biến môi trường, trả lại các header IP nhận được; gọi từ 2 mạng khác nhau, mỗi lần gửi kèm `X-Forwarded-For`, `CF-Connecting-IP`, `True-Client-IP` giả. Chọn nguồn IP là header/vị trí luôn bằng IP thật của mạng gọi và không bị giá trị giả làm đổi; ghi kết quả vào ADR này rồi tắt endpoint. Không tìm được nguồn nào như vậy thì giữ phần tử ngoài cùng bên phải và ghi rủi ro.
- **BFF → API:** header `X-LearnOps-Client-IP` + header khóa nội bộ `X-LearnOps-Internal-Key` (secret, xoay được). API **xóa** mọi `X-LearnOps-Client-IP` không đi kèm khóa hợp lệ và mọi `X-Forwarded-For` từ bên ngoài, rồi mới đọc.
- **API chỉ nhận request từ BFF:** Render free không có ingress nội bộ nên API có URL công khai (ADR-0006); khóa nội bộ là lớp bảo vệ chính: thiếu hoặc sai khóa thì 401 (trừ `/health`), so khóa thời gian cố định, xoay được (nhận 2 khóa trong lúc đổi). Lộ khóa là giả được IP, nên khóa chỉ nằm trong secret của Render, không log.
- **IPv6 gộp theo dải `/64`** (vòng 14) khi tính khóa đăng nhập và mọi giới hạn theo IP (BR-24, BR-40), vì một máy thường được cấp cả dải `/64` và đổi 64 bit cuối dễ dàng; IPv4 giữ nguyên địa chỉ. `login_lockouts.ip` lưu dải `/64` đã chuẩn hóa để khóa đúng theo dải; `sessions.ip` và `email_outbox.request_ip` lưu địa chỉ đầy đủ, giới hạn email theo IP so bằng `request_ip <<= dải /64`.
- IP dùng cho: khóa đăng nhập, giới hạn theo IP (BR-40: đăng nhập, đăng ký, kiểm link/mã/đặt mật khẩu, làm mới phiên, yêu cầu quên mật khẩu), giới hạn email theo IP, chặn khu vực AI, cột `sessions.ip`, `email_outbox.request_ip`. Log hệ thống không ghi IP đầy đủ quá 7 ngày (NFR-07, hạn giữ log của Render free).

## Hệ quả
- Tốt: khóa và giới hạn theo IP hoạt động đúng; header giả từ client vô hiệu (TC-102); không cần thêm dịch vụ.
- Xấu: phải cấu hình đúng `TRUSTED_PROXY_HOPS` cho từng môi trường, sai số này là sai IP; thêm một secret phải quản lý; khi đổi nền tảng triển khai (thêm CDN phía trước) phải tăng số bước.

## Khi nào xem lại
- Đã chốt Render (ADR-0006); khi dựng hoặc khi thêm CDN: chạy lại TC-145 để kiểm proxy nào thêm `X-Forwarded-For` và số bước tin cậy (NOT VERIFIED cho tới lần chạy TC-145 đầu tiên ở tuần 2).
- Có hơn 1 hop nội bộ giữa BFF và API: chuyển sang mTLS hoặc token ký.
