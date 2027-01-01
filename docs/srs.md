# SRS: LearnOps

Phiên bản: 1.33 · Ngày: 01/01/2027 · Người viết: Lộc · Trạng thái: v1.33 theo yêu cầu của Lộc ngày 01/01/2027 (vòng 41: Sổ tay do app tự ghi). v1.32 theo yêu cầu của Lộc ngày 01/01/2027 (vòng 40: mỗi khóa là một bộ ôn riêng). v1.31 đã duyệt (Lộc, 29/12/2026; vòng 39: Ôn tập sang ngày mới lúc 4:00 sáng theo giờ người học). v1.30 nháp (vòng 38: thẻ Hôm nay và mục tiêu ngày FR-21, theo 3 quy tắc Lộc duyệt 29/12/2026). v1.29 đã duyệt (Lộc, 29/12/2026; vòng 37: bổ sung hai giới hạn theo IP vào BR-40, Lộc đồng ý giữ hai số 29/12/2026). v1.28 đã duyệt (Lộc, 29/12/2026; vòng 36: chốt 5 câu hỏi ôn thẻ FR-20). v1.26 đã duyệt (Lộc, 29/12/2026; vòng 34: màn chơi trong bài học FR-19). v1.25 đã duyệt (Lộc, 28/12/2026; vòng 33: chọn và học nhiều khóa FR-18). v1.24 chờ duyệt (vòng 32: bài tập về nhà FR-17, nội dung và 4 câu hỏi Lộc đã đồng ý 28/12/2026). v1.23 chờ duyệt (vòng 31: 6 lộ trình mẫu, mọi mục có mô tả). v1.22 đã duyệt (Lộc, 28/12/2026; vòng 30: mở mục học tại chỗ, trang Ghi chú và Nhật ký lỗi nói rõ công dụng). v1.21 đã duyệt (Lộc, 28/12/2026; vòng 29: mục trong lộ trình mẫu có mô tả và link đọc thêm). v1.20 đã duyệt (Lộc, 27/12/2026; vòng 28: cảnh báo vận hành NFR-10, giữ kết quả chạy job 32 ngày, đổi mật khẩu chỉ gõ mật khẩu cũ một lần). v1.19 đã duyệt (Lộc, 26/12/2026; vòng 27: tên hiển thị BR-49). v1.18 đã duyệt (Lộc, 26/12/2026; vòng 26: giữ nhật ký gửi email 32 ngày). v1.17 đã duyệt (Lộc, 26/12/2026; vòng 25: hoàn tác, khôi phục, xóa vĩnh viễn, cách đếm lỗi 7 ngày, tự lưu bản ghi lỗi). v1.16 đã duyệt (Lộc, 25/12/2026; vòng 24: tìm khớp đầu từ, tự lưu khi mục học đã xóa, lưu không đổi gì). v1.15 đã duyệt (Lộc, 25/12/2026; vòng 23: phần trăm làm tròn xuống, thứ tự danh sách lộ trình). v1.14 đã duyệt (Lộc, 22/12/2026; vòng 22: mốc trần email tháng viết khớp code, đổi mật khẩu vô hiệu link đặt lại). v1.13 đã duyệt (Lộc, 21/12/2026; vòng 20–21: khóa dòng BR-23, Hoàn tác gắn lại liên kết, trần email tháng, mô tả mục ≤ 10.000 ký tự). v1.12 đã duyệt 21/12/2026. v1.8 đã duyệt 17/12/2026 (đóng tuần 1)

> Viết từ các quyết định chốt ngày 16/12/2026 và các vòng hỏi đáp sau đó. Lộc duyệt bản 1.0 sau 6 vòng. Mỗi thay đổi về sau tăng phiên bản và được ghi ở [nhật ký quyết định](nhat-ky-quyet-dinh.md).

## 1. Giới thiệu
- **1.1 Mục đích tài liệu:** mô tả LearnOps làm gì và đạt chất lượng đến đâu, làm căn cứ cho ERD, API và test từ tuần 2.
- **1.2 Phạm vi sản phẩm.**
  - **Làm:** đăng nhập (email/mật khẩu, Google, GitHub, passkey); quản lý phiên đăng nhập; lộ trình học và tiến độ; nhật ký lỗi; ghi chú markdown có nhập/xuất file; thùng rác; dashboard tiến độ; tải toàn bộ dữ liệu của tôi; trang chính sách quyền riêng tư; sinh câu hỏi ôn tập bằng AI; giao diện song ngữ Việt/Anh.
  - **Không làm (MVP):** app mobile, chia sẻ/mạng xã hội, thanh toán, soạn chung theo thời gian thực, nhập dữ liệu học cũ, dịch vụ trả phí, đổi email, OCR, xác thực 2 lớp bằng TOTP, DBSC.
- **1.3 Thuật ngữ:**

| Thuật ngữ | Nghĩa |
|---|---|
| Lộ trình | Danh sách mục học do người dùng tự tạo, chia theo tuần; mỗi người có nhiều lộ trình |
| Tuần | Nhóm mục học trong lộ trình; số tuần tự đánh lại theo thứ tự, có tên riêng tùy chọn |
| Mục học | Một việc trong lộ trình, có trạng thái chưa làm / đang làm / xong |
| Nhật ký lỗi | Bản ghi một lỗi gặp khi học: hiện tượng, nguyên nhân gốc, cách sửa, tag |
| Ghi chú | Văn bản markdown của người dùng, có thể kèm ảnh |
| Phương thức đăng nhập | Email/mật khẩu, Google, GitHub hoặc passkey; một tài khoản có nhiều phương thức |
| Phiên | Một lần đăng nhập trên một trình duyệt, lưu ở máy chủ, thu hồi được |
| BFF | Backend-for-Frontend: phần máy chủ của Next.js giữ token thay trình duyệt |
| Xóa mềm | Đánh dấu `DeletedAt`, dữ liệu còn trong DB, khôi phục được đến khi xóa cứng |
| Token (LLM) | Đơn vị nhà cung cấp LLM dùng để đếm lượng chữ vào và ra |

- **1.4 Tài liệu tham chiếu:** `00_tong-quan.md`; RFC 10017 (BCP 212) OAuth 2.0 for Browser-Based Applications; RFC 9700 OAuth 2.0 Security BCP; OWASP ASVS mục xác thực và quản lý phiên; OWASP Top 10 cho ứng dụng LLM; Nghị định 13/2023/NĐ-CP.

## 2. Mô tả tổng quan
- **2.1 Bối cảnh:** LearnOps là web app dùng qua trình duyệt. Sơ đồ dưới coi LearnOps là một hộp kín: chỉ thể hiện ai dùng và hệ thống bên ngoài nào trao đổi dữ liệu gì. Kiến trúc bên trong (container, service, database) thuộc tài liệu thiết kế: [C4 mức 2](kien-truc/c4.md#3-c4-mức-2-container), [ADR](adr/).

![Hình: Sơ đồ ngữ cảnh (C4 mức 1)](so-do/anh/ngu-canh-c4-muc-1.png)

Nguồn: [so-do/ngu-canh.html](so-do/ngu-canh.html). Job nền là một phần của LearnOps (chạy theo lịch trên GitHub Actions, ADR-0006) nên không vẽ thành tác nhân.
- **2.2 Actor:**

| Actor | Mô tả | Quyền chính |
|---|---|---|
| Khách | Chưa đăng nhập | Đăng ký, đăng nhập, quên mật khẩu, đổi ngôn ngữ |
| Người dùng | Đã đăng nhập | Toàn quyền trên dữ liệu của chính mình, không thấy dữ liệu người khác |
| Lộc (vận hành) | Người duy nhất vận hành hệ thống | Nhận cảnh báo khi job nền ngừng (Healthchecks.io), không xem được dữ liệu người dùng qua giao diện |

- **2.3 Giả định:** xem mục "Giả định đặt thêm khi viết" cuối file.
- **2.4 Ràng buộc:**
  - Ngân sách 0 đồng: mọi dịch vụ (cloud, email, LLM, lưu file) dùng gói miễn phí hoặc credit sinh viên. Con số hạn mức đặt trong cấu hình, tra gói thật khi triển khai.
  - Công nghệ: Next.js (TypeScript), ASP.NET Core .NET 10 (C#), FastAPI (Python), PostgreSQL + pgvector, Docker.
  - Mã nguồn để public từ ngày 22/12/2026, sau khi quét secret. App chỉ mở cho người dùng sau đợt 2 (mục 2.5).
  - Một người phát triển, khoảng 10 giờ mỗi tuần.
  - Giao diện song ngữ Việt/Anh; chuỗi hiển thị gom vào file chuỗi theo ngôn ngữ, không viết cứng trong component.
- **2.5 Đợt phát hành** (mỗi FR ghi đợt ở dòng "Ưu tiên"):

| Đợt | Thời gian | Nội dung |
|---|---|---|
| **1 – MVP** | Tuần 2–8 (~70 giờ) | Đăng nhập email/mật khẩu, quên/đổi mật khẩu, BFF và phiên cơ bản, lộ trình + sửa lộ trình (menu chuyển mục), lộ trình mẫu, nhật ký lỗi, ghi chú (tự lưu, tìm kiếm), thùng rác, song ngữ |
| **2 – Trước khi public** | Tháng 4–5 | Google/GitHub, trang thiết bị + email cảnh báo, xóa tài khoản, tải toàn bộ dữ liệu, chính sách quyền riêng tư, nhập/xuất file, AI sinh câu hỏi |
| **3 – Sau khi public** | Sau tháng 5 | Passkey, lịch sử lộ trình, kéo thả, biểu đồ dashboard |

App chỉ public sau khi xong đợt 2.

## 3. Yêu cầu chức năng (FR)

### FR-01: Đăng ký và đăng nhập bằng email/mật khẩu
- **User story:** Là khách, tôi muốn tạo tài khoản bằng email và mật khẩu rồi đăng nhập để có chỗ lưu dữ liệu học của riêng mình.
- **Acceptance criteria:**
  - Given email chưa dùng, When đăng ký (chỉ nhập email), Then màn hình báo "kiểm tra email"; email gửi tới có link và mã 6 số, link hạn 24 giờ, mã hạn 15 phút; **chưa tạo tài khoản** cho tới khi đặt mật khẩu.
  - Given email đã có tài khoản, When đăng ký, Then màn hình báo y như đăng ký mới ("kiểm tra email"); email gửi tới ghi "bạn đã có tài khoản" kèm link đăng nhập và đặt lại mật khẩu; không tạo tài khoản mới.
  - Given mở link còn hạn (hoặc gõ đúng mã trên trang đang chờ), When nhập tên hiển thị và đặt mật khẩu hợp lệ, Then tạo tài khoản đã xác minh, vô hiệu link và mã, **tự đăng nhập** và vào Tổng quan.
  - Given mã 6 số, When gõ sai 5 lần (tính chung mọi lần gửi của cùng email; gõ mã cũ đã bị thay cũng tính là sai), Then hủy mã và khóa nhập mã của email đó 15 phút; sai tổng 10 lần trong 24 giờ (cửa sổ cố định tính từ lần sai đầu tiên, hết cửa sổ thì về 0) thì khóa nhập mã 24 giờ; link trong email luôn dùng được; hết khóa thì yêu cầu gửi lại có mã mới với 5 lần thử mới. Gửi lại thì mã cũ hết hiệu lực ngay, chỉ mã mới nhất dùng được.
  - Given form đăng ký, quên mật khẩu, hoặc đăng nhập sau 3 lần sai mật khẩu liên tiếp, When gửi form, Then máy chủ kiểm token Cloudflare Turnstile (thường không bắt người dùng làm gì, chỉ hiện thử thách khi nghi bot); token sai hoặc thiếu thì từ chối và không gửi email; dịch vụ Turnstile lỗi hoặc quá 3 giây thì vẫn cho qua, ghi log, giới hạn theo IP vẫn áp như cũ (BR-46).
  - Given link trong email, When mở bằng GET (kể cả bộ quét link của hộp thư mở trước), Then chỉ hiện form đặt mật khẩu, không tiêu thụ link; link chỉ bị dùng khi gửi form (POST); trang này không gửi Referer.
  - Given đã nhập email đăng ký rồi đóng tab, When quay lại trang đăng ký trong 15 phút (hạn của mã), Then vẫn thấy màn hình chờ với email đó và ô nhập mã (nhớ trên trình duyệt, không lưu mật khẩu); quá 15 phút thì ô nhập mã hỏi cả email; link trong email vẫn dùng được 24 giờ.
  - Given đang chờ email đăng ký, When muốn gửi lại, Then nút "Gửi lại" hiện đếm ngược 60 giây rồi mới bấm được (vẫn trong giới hạn BR-24), có dòng nhắc kiểm thư mục spam.
  - Given trang đặt mật khẩu, When gõ, Then thấy ngay yêu cầu (≥ 8 ký tự) và đạt hay chưa trước khi bấm lưu; có nút hiện/ẩn mật khẩu; kiểm mật khẩu lộ chạy khi bấm lưu.
  - Given form tạo tài khoản, When tên hiển thị trống, chỉ có khoảng trắng hoặc dài hơn 50 ký tự, Then báo lỗi ngay tại ô tên, không tạo tài khoản, link hoặc mã vẫn dùng được.
  - Given đang đăng nhập, When đổi tên hiển thị trong Cài đặt, Then tên mới hiện ngay và giữ nguyên khi đăng nhập ở máy khác.
  - Given mật khẩu nằm trong danh sách đã bị lộ (Have I Been Pwned), When đặt mật khẩu, Then từ chối và giải thích lý do.
  - Given sai mật khẩu 5 lần liên tiếp từ cùng một IP, When đăng nhập lần 6 từ IP đó, Then khóa đăng nhập bằng mật khẩu 15 phút cho cặp email + IP, báo thời gian chờ và hiện sẵn nút "Đặt lại mật khẩu"; email chưa có tài khoản cũng bị khóa và nhận đúng thông báo đó, nên không dò được email nào tồn tại.
  - Given tài khoản đang bị khóa mật khẩu từ một IP, When đăng nhập bằng mật khẩu từ IP khác hoặc bằng Google/GitHub/passkey, Then vẫn đăng nhập được.
  - Given tài khoản đang bị khóa mật khẩu, When đặt lại mật khẩu qua email thành công, Then mở khóa.
  - Given hệ thống đã đủ số tài khoản tối đa (BR-37), When khách đăng ký (email/mật khẩu hoặc Google/GitHub) bằng bất kỳ email nào, kể cả email đã có tài khoản, Then báo "LearnOps đang đủ chỗ, thử lại sau", không gửi email, không tạo tài khoản (cùng một câu cho mọi email nên không lộ email nào đã có); tài khoản đã có vẫn đăng nhập bình thường.
- **Business rule:**
  - BR-01 mật khẩu từ 8 đến 128 ký tự.
  - BR-02 email không phân biệt hoa thường.
  - BR-03 kiểm mật khẩu lộ bằng k-anonymity: chỉ gửi 5 ký tự đầu của SHA-1, không gửi mật khẩu; dịch vụ kiểm lỗi thì vẫn cho qua và ghi log.
  - BR-24 email đăng ký và đặt lại mật khẩu: tối đa 3 lần/giờ mỗi email và 10 lần/giờ mỗi IP (tính chung hai loại; đăng ký bị chặn trước ở 5 lần/giờ mỗi IP và yêu cầu quên mật khẩu bị chặn trước ở 10 lần/phút mỗi IP theo BR-40); vượt ngưỡng vẫn trả thông báo trung tính, không lộ email có tồn tại.
  - BR-29 hạn mức email toàn hệ thống theo gói (Resend free: 100/ngày, đếm các email đã gửi trong ngày UTC, theo mốc đặt lại của nhà cung cấp; và 3.000/tháng, đếm theo tháng dương lịch UTC: còn 100 email trở xuống của tháng thì chỉ gửi email đặt lại mật khẩu và cảnh báo bảo mật (thiết bị mới, token bị dùng lại); Resend báo `monthly_quota_exceeded` thì xử lý như hết hạn mức ngày): email đăng ký và đặt lại mật khẩu được ưu tiên và **không bao giờ dời sang ngày sau**;
    - để riêng 30 email/ngày cho đặt lại mật khẩu và thông báo bảo mật của tài khoản đã có, email đăng ký chỉ được dùng 70 email còn lại, nên bị đốt hết bằng đăng ký giả thì người dùng cũ vẫn đặt lại mật khẩu được;
    - mỗi yêu cầu gửi có hạn (đặt lại 30 phút, xác minh 24 giờ, thông báo 7 ngày), quá hạn chưa gửi thì bỏ, người dùng yêu cầu lại;
    - link trong email do worker tạo **ngay lúc gửi** nên DB không lưu token gốc và hạn link tính từ lúc gửi;
    - gửi lỗi thử lại tối đa 3 lần (lần đầu + sau 1 và 5 phút, ADR-0006);
    - email báo thiết bị mới xếp hàng sang ngày sau, job mỗi giờ gửi khi tới ngày mới kể cả khi không ai mở app (ADR-0006);
    - hết hạn mức thì báo "hệ thống email đang quá tải, thử lại sau [giờ]" và ghi log cảnh báo.
  - BR-37 tối đa 50 tài khoản (con số trong cấu hình, vì gói free kho file 10 GB ÷ 100 MB mỗi người); đủ thì đóng đăng ký; tài khoản chỉ được tạo sau khi mở được email nên không có tài khoản rác chiếm chỗ.
  - BR-39 đăng ký theo kiểu **xác minh email trước**: chỉ người mở được hộp thư mới đặt được mật khẩu, nên không ai tạo sẵn tài khoản mang email của người khác; nhiều yêu cầu đăng ký cùng email thì link nào dùng trước tạo tài khoản, các link còn lại báo "bạn đã có tài khoản"; gửi lại email không làm link cũ mất hiệu lực.
  - BR-49 tên hiển thị bắt buộc khi tạo tài khoản, từ 1 đến 50 ký tự sau khi cắt khoảng trắng hai đầu, nhận mọi ngôn ngữ, được trùng giữa các tài khoản; tên chỉ để LearnOps chào và hiện trong tài khoản, không dùng để đăng nhập, không ghi vào log; đổi được trong Cài đặt. Tạo tài khoản bằng Google/GitHub (đợt 2) thì lấy tên bên đó, không có thì lấy phần trước `@` của email, cắt còn 50 ký tự.
  - BR-40 giới hạn theo IP cho thao tác chưa đăng nhập và làm mới phiên (chống thử một mật khẩu trên nhiều tài khoản và lạm dụng): đăng nhập tối đa 20 lần/phút mỗi IP, đăng ký tối đa 5 lần/giờ mỗi IP, kiểm link, nhập mã và đặt mật khẩu bằng link/vé tính chung tối đa 30 lần/phút mỗi IP, làm mới phiên tối đa 60 lần/phút mỗi IP (bị 429 không thu hồi phiên), yêu cầu quên mật khẩu tối đa 10 lần/phút mỗi IP, vượt thì 429 + `Retry-After`; mọi giới hạn và khóa theo IP gộp IPv6 theo dải `/64` (ADR-0004).
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-01: Đăng ký (xác minh email trước)
- **Actor:** Khách · **Tiền điều kiện:** chưa đăng nhập · **Hậu điều kiện:** tài khoản đã xác minh, đã đăng nhập · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-01), [trạng thái tài khoản](so-do/trang-thai.md#tài-khoản)
- **Luồng chính:**
  1. Khách mở "Đăng ký", nhập email.
  2. Hệ thống kiểm giới hạn IP (BR-40) và còn chỗ (BR-37), ghi yêu cầu gửi email đăng ký vào outbox; worker trong tiến trình API tạo link + mã 6 số và gửi ngay (BR-29; API bị dừng giữa chừng thì email chờ lần thức kế, ADR-0006). Chưa tạo tài khoản.
  3. Màn hình báo "kiểm tra email", có ô nhập mã 6 số.
  4. Khách mở link trong 24 giờ (hoặc gõ mã trong 15 phút), nhập tên hiển thị và đặt mật khẩu; hệ thống kiểm tên (BR-49), mật khẩu ≥ 8 ký tự và chưa bị lộ (BR-01, BR-03).
  5. Hệ thống tạo tài khoản đã xác minh, vô hiệu link và mã, tự đăng nhập, chuyển tới Tổng quan. → TC-01
- **Luồng phụ:**
  - A1. Email đã có tài khoản: bước 2 gửi email "bạn đã có tài khoản" thay vì link đăng ký; bước 3 hiển thị y như đăng ký mới. → TC-79, TC-05c
  - A2. Khách bấm "Gửi lại email": làm lại bước 2, trong giới hạn BR-24. → TC-05, TC-05b
  - A3. Đăng ký trên máy tính, mở email trên điện thoại: gõ mã 6 số trên máy tính thay vì bấm link. → TC-113
  - A4. Người khác đăng ký bằng email của khách: không có tài khoản nào được tạo; khách bỏ qua email là xong (BR-39). → TC-103
- **Luồng lỗi:**
  - E1. Mật khẩu ngắn hoặc đã lộ: từ chối ở bước 4, nêu lý do. → TC-04
  - E2. Dịch vụ kiểm mật khẩu lộ lỗi: cho qua, ghi log cảnh báo. → TC-04b
  - E2b. Tên hiển thị trống hoặc quá dài: báo tại ô tên, link vẫn dùng được. → TC-204
  - E3. Đủ số tài khoản tối đa (kiểm ở bước 2 với mọi email và lại ở bước 5 trong cùng transaction tạo tài khoản, khóa để hai người không cùng lấy chỗ cuối): báo "LearnOps đang đủ chỗ", không tạo tài khoản. → TC-95
  - E4. Link quá 24 giờ, mã quá 15 phút, hoặc đã dùng: báo hết hạn, cho gửi lại. → TC-78
  - E5. Gõ sai mã 5 lần: hủy mã. → TC-113
  - E6. Hai link cùng email (kể cả mở cùng lúc): link dùng sau báo "bạn đã có tài khoản" (BR-39), không lỗi 500. → TC-104
  - E7. Hết hạn mức email toàn hệ thống: báo "hệ thống email đang quá tải, thử lại sau [giờ]". → TC-80
  - E8. Yêu cầu gửi quá hạn mà chưa gửi được: bỏ, không gửi link đã hết hạn (BR-29). → TC-105
  - E9. Một IP đăng ký quá 5 lần/giờ: 429 + `Retry-After` (BR-40). → TC-108

#### Luồng UC-02: Đăng nhập bằng email/mật khẩu
- **Actor:** Khách · **Tiền điều kiện:** đã có tài khoản · **Hậu điều kiện:** có một phiên hoạt động · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-02), [tuần tự đăng nhập BFF](so-do/tuan-tu.md#đăng-nhập)
- **Luồng chính:**
  1. Khách nhập email và mật khẩu ở trang đăng nhập (Next.js BFF).
  2. BFF kiểm header `Origin`, gửi sang API kèm IP thật (ADR-0004); API kiểm cặp email + IP không bị khóa.
  3. API kiểm mật khẩu đúng.
  4. API tạo phiên, trả access token 5 phút và refresh token cho BFF.
  5. BFF lưu token đã mã hóa vào `bff.sessions`, đặt cookie `__Host-`, chuyển tới trang khách định mở trước đó (chỉ nhận đường dẫn nội bộ), mặc định Tổng quan; JavaScript trình duyệt không đọc được token. → TC-55, TC-115
- **Luồng phụ:**
  - A1. Access token sắp hết hạn: BFF dùng refresh token đổi cặp token mới, token cũ hết hiệu lực (BR-18). → TC-58
  - A2. Nhiều request cùng gặp access token hết hạn: chỉ làm mới một lần, không thu hồi nhầm, không giữ khóa DB trong lúc chờ API (ADR-0003). → TC-101, TC-140
- **Luồng lỗi:**
  - E1. Sai mật khẩu: tăng bộ đếm của cặp email + IP (cả email chưa có tài khoản); sai đủ 5 lần liên tiếp thì khóa đăng nhập bằng mật khẩu 15 phút (lần thứ 6 bị từ chối kể cả mật khẩu đúng); IP khác vẫn đăng nhập được; thông báo khóa có nút "Đặt lại mật khẩu". → TC-03a, TC-03b, TC-03c, TC-114
  - E3. Refresh token cũ bị dùng lại: thu hồi cả phiên, gửi email cảnh báo. → TC-58
  - E4. Thiếu hoặc sai header `Origin`: BFF từ chối 403. → TC-100
  - E5. Client tự gửi `X-Forwarded-For` giả: bị bỏ qua, khóa vẫn tính theo IP thật. → TC-102
  - E6. Một IP thử đăng nhập quá 20 lần/phút (kể cả trên nhiều tài khoản khác nhau): 429 + `Retry-After` (BR-40). → TC-107
  - E7. Đổi địa chỉ IPv6 trong cùng dải `/64`: vẫn tính là cùng IP, khóa vẫn áp dụng. → TC-110

### FR-02: Đăng nhập bằng Google/GitHub/passkey và liên kết tài khoản
- **User story:** Là người dùng, tôi muốn đăng nhập bằng Google, GitHub hoặc passkey để khỏi nhớ thêm mật khẩu.
- **Acceptance criteria:**
  - Given khách chưa có tài khoản, When đăng nhập bằng Google hoặc GitHub, Then tạo tài khoản mới gắn phương thức đó.
  - Given đã có tài khoản cùng email, When đăng nhập bằng Google/GitHub mà chưa liên kết, Then **không tự gộp**, báo "email đã có tài khoản, hãy đăng nhập rồi liên kết trong Cài đặt".
  - Given đang đăng nhập, When liên kết hoặc gỡ Google/GitHub/passkey trong Cài đặt, Then cập nhật phương thức; gỡ được khi còn ít nhất một phương thức khác.
  - Given tài khoản chỉ có Google/GitHub, When bấm "Đặt mật khẩu", Then gửi link đặt mật khẩu qua email (dùng chung cơ chế FR-10); đặt xong thì email coi như đã xác minh.
  - Given tài khoản đã thêm passkey, When đăng nhập bằng passkey, Then đăng nhập không cần mật khẩu.
- **Business rule:** BR-04 mỗi tài khoản Google/GitHub chỉ gắn với một tài khoản LearnOps. BR-05 passkey dùng hỗ trợ có sẵn của ASP.NET Core Identity .NET 10, là phương thức thêm vào sau khi đã có tài khoản.
- **Ưu tiên:** Must (Google/GitHub, đặt mật khẩu) · **Đợt 2**; Should (passkey) · **Đợt 3**

### FR-03: Lộ trình, tiến độ và dashboard
- **User story:** Là người dùng, tôi muốn tạo lộ trình theo tuần và đánh dấu mục đã xong để biết mình đang ở đâu.
- **Acceptance criteria:**
  - Given đã đăng nhập, When tạo lộ trình gồm các tuần và mục học, Then lưu và chỉ chủ sở hữu xem được; một người có nhiều lộ trình. Lộ trình được lưu ngay khi đặt tên, mỗi tuần/mục thêm vào lưu ngay khi bấm Enter hoặc rời ô (không có nút "Lưu" cuối form), nên đóng tab giữa chừng không mất phần đã nhập.
  - Given có lộ trình đang học, When mở Tổng quan, Then thấy danh sách mục của tuần hiện tại (tuần đầu tiên còn mục chưa xong, hoặc còn bài tập chưa nộp theo BR-50) kèm ô tích; tích ngay tại đó thì phần trăm cập nhật như khi tích ở trang lộ trình, bấm lại để bỏ tích.
  - Given một mục học có ghi chú và lỗi gắn vào, When mở mục học, Then thấy danh sách ghi chú và lỗi liên quan.
  - Given đang ở Tổng quan hoặc trang lộ trình, When bấm "Xem cách làm" ở một mục, Then mục mở ra tại chỗ: tài liệu chính, mô tả, ghi chú và lỗi đã gắn, nút thêm ghi chú, ghi lỗi; mục chưa có hướng dẫn thì nói rõ. Bấm "Thu gọn" thì đóng lại.
  - Given một mục học, When đổi trạng thái sang "xong", Then phần trăm hoàn thành của tuần và của lộ trình cập nhật ngay.
  - Given tuần không còn mục nào, When xem dashboard, Then tuần đó ghi "chưa có mục" thay vì 0%, và không ảnh hưởng phần trăm lộ trình.
  - Given mở dashboard, When có dữ liệu, Then thấy phần trăm hoàn thành từng lộ trình, từng tuần, và số lỗi ghi trong 7 ngày gần nhất, tính theo ngày tạo bản ghi lỗi, không tính bản ghi trong thùng rác (chưa có biểu đồ). Tuần xong hết thì hiện là đã xong, kể cả khi đứng sau tuần hiện tại.
  - Given xóa mục học hoặc lộ trình có ghi chú/lỗi gắn vào, When bấm xóa, Then không hỏi lại; thông báo Hoàn tác ghi số ghi chú/lỗi đã gỡ liên kết; ghi chú và lỗi được giữ, chỉ gỡ liên kết; mục học đi cùng lộ trình vào thùng rác.
  - Given người dùng chưa có lộ trình nào, When mở Tổng quan, Then thấy lời dẫn ngắn và nút "Tạo lộ trình đầu tiên" thay vì bảng trống.
- **Business rule:**
  - BR-30 mục học gồm: tên (bắt buộc, ≤ 200 ký tự), mô tả markdown ngắn (tùy chọn, ≤ 10.000 ký tự), link tài liệu (tùy chọn, chỉ nhận scheme `http` hoặc `https`, ≤ 2.000 ký tự; `javascript:`, `data:`... bị từ chối).
  - BR-21 phần trăm = số mục "xong" / tổng số mục chưa xóa; mọi mục trọng số bằng nhau; mục "đang làm" tính 0; kết quả làm tròn xuống số nguyên, nên chỉ xong hết mới ra 100%. Danh sách lộ trình xếp theo lần sửa gần nhất; sửa tuần hoặc mục bên trong cũng tính là sửa lộ trình.
- **Ưu tiên:** Must · **Đợt 1**, gồm danh sách tuần hiện tại trên Tổng quan (biểu đồ dashboard: Đợt 3)


#### Luồng UC-07: Tạo lộ trình và cập nhật tiến độ
- **Actor:** Người dùng · **Hậu điều kiện:** phần trăm tuần và lộ trình đúng BR-21
- **Luồng chính:**
  1. Người dùng tạo lộ trình (tên), thêm tuần và mục học; người mới bắt đầu từ nút "Tạo lộ trình đầu tiên" ở Tổng quan trống. → TC-11, TC-116
  2. Người dùng đổi trạng thái một mục sang "xong".
  3. Phần trăm tuần và lộ trình cập nhật ngay; tuần rỗng ghi "chưa có mục"; số lỗi 7 ngày tính theo ngày tạo. → TC-12, TC-13, TC-94
- **Luồng phụ:**
  - A1. Chuyển mục sang tuần khác hoặc đổi thứ tự bằng menu "Chuyển sang tuần…" và nút lên/xuống (bàn phím, điện thoại). → TC-17
- **Luồng lỗi:**
  - E1. Tên mục rỗng, quá 200 ký tự hoặc link sai dạng: từ chối, chỉ đúng trường. → TC-11b
  - E2. Gọi bằng id lộ trình của người khác: trả 404. → TC-11

### FR-14: Sửa lộ trình và lịch sử thay đổi
- **User story:** Là người dùng, tôi muốn sửa lộ trình bất cứ lúc nào mà tiến độ tự tính lại và vẫn xem được mình đã đổi gì, vì lộ trình học luôn thay đổi.
- **Acceptance criteria:**
  - Given một lộ trình, When thêm, xóa, đổi tên, đổi thứ tự tuần hoặc mục học, hay chuyển mục sang tuần khác, Then phần trăm và dashboard tính lại ngay; mục đã "xong" giữ trạng thái "xong".
  - Given chèn hoặc xóa một tuần ở giữa, When lưu, Then các tuần sau tự đánh số lại; tên riêng của tuần không đổi.
  - Given muốn chuyển hoặc sắp xếp mục, When dùng chuột, Then kéo thả được; When dùng bàn phím, trình đọc màn hình hoặc điện thoại, Then dùng menu "Chuyển sang tuần…" và nút lên/xuống.
  - Given xóa một tuần còn mục học, When bấm xóa, Then hộp thoại cho chọn chuyển các mục sang tuần khác (mặc định tuần trước) hoặc cho vào thùng rác cùng tuần.
  - Given đã chọn một cách ở hộp thoại, When xác nhận, Then tuần vào thùng rác 30 ngày (FR-13), các mục được chuyển hoặc vào thùng rác theo lựa chọn.
  - Given tuần trong thùng rác, When khôi phục, Then khôi phục cả các mục đã vào thùng rác cùng nó; tuần đứng cuối lộ trình.
  - Given mọi thay đổi ở trên và đổi trạng thái mục, When lưu, Then ghi lịch sử: thời điểm, thao tác, giá trị trước và sau; xem dạng dòng thời gian của lộ trình; chỉ để xem, không hoàn tác từ lịch sử.
  - Given lộ trình đang mở ở hai nơi, When nơi thứ hai lưu sau khi nơi thứ nhất đã đổi, Then từ chối, báo "lộ trình vừa thay đổi ở nơi khác" kèm nút "Tải lại", không ghi đè; phần đang nhập vẫn còn trên màn hình (BR-42).
- **Business rule:**
  - BR-22 lịch sử (bảng nhật ký hoạt động chung, BR-27) giữ suốt đời lộ trình, đi theo lộ trình khi vào thùng rác và khi xóa cứng.
  - BR-23 chống ghi đè bằng kiểm tra phiên bản (optimistic concurrency của EF Core) theo từng tuần và từng mục học; thao tác đổi cấu trúc (thêm, xóa, đổi thứ tự tuần) kiểm theo cả lộ trình; khôi phục và hoàn tác xóa tuần cũng tính là đổi cấu trúc.
    - Hai nơi sửa hai mục khác nhau không bị xung đột.
    - Xóa tuần mà chuyển mục sang tuần khác, hoặc hoàn tác việc đó, thì tăng phiên bản của các mục được chuyển; nơi khác đang sửa mục đó bị báo xung đột và phải tải lại để thấy tuần mới.
    - Thao tác đưa mục vào một tuần (thêm, chuyển, khôi phục mục) khóa dòng tuần đích trong transaction, xóa tuần khóa dòng tuần trước khi xử lý mục, nên mục không thể rơi vào tuần vừa bị xóa (thao tác sau thấy tuần đã xóa thì báo lỗi).
    - Khóa dùng `FOR UPDATE`; mọi thao tác khóa theo một thứ tự chung: lộ trình → tuần (id tăng dần) → mục (id tăng dần) → ghi chú, lỗi → tag (tên tăng dần), để không kẹt chéo.
    - Xóa mục, tuần hay lộ trình thì xóa mềm mục trước rồi mới gỡ liên kết ghi chú/lỗi.
    - Xóa tuần (kể cả chuyển mục sang tuần khác) khóa dòng lộ trình trước, bằng câu UPDATE tăng `structure_version`, rồi mới khóa tuần bị xóa và tuần đích theo id tăng dần; nên hai lần xóa tuần ngược chiều trong cùng lộ trình (tuần 1 chuyển sang 2, tuần 2 chuyển sang 1) chạy lần lượt, không kẹt chéo (TC-162).
    - Gắn ghi chú hoặc lỗi vào mục học khóa dòng mục (`FOR SHARE`), nên không gắn được vào mục đang bị xóa. Tự lưu ghi chú hoặc bản ghi lỗi mà mục học không còn dùng được thì vẫn lưu nội dung và bỏ liên kết, không từ chối.
    - Sửa theo phiên bản: cập nhật có điều kiện, không khớp dòng nào thì đọc lại để phân biệt 404 (không còn) với 409 (phiên bản đã đổi).
    - Lưu tên tuần, mục học, ghi chú hoặc bản ghi lỗi mà không đổi gì, hay chuyển mục, tuần về đúng chỗ đang đứng, thì vẫn báo thành công, không tăng phiên bản, không ghi nhật ký, không đẩy lên đầu danh sách.
- **Ưu tiên:** Must (sửa, tính lại, đánh số, xóa tuần, menu chuyển mục, chống ghi đè) · **Đợt 1**; Should (lịch sử, kéo thả) · **Đợt 3**


#### Luồng UC-04: Xóa một tuần trong lộ trình
- **Actor:** Người dùng · **Tiền điều kiện:** đã đăng nhập, lộ trình của mình · **Hậu điều kiện:** tuần ở thùng rác 30 ngày, phần trăm đã tính lại · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-04)
- **Luồng chính:**
  1. Người dùng mở lộ trình, bấm "Xóa tuần" ở một tuần còn mục học.
  2. Hệ thống hiện hộp thoại: chuyển các mục sang tuần khác (mặc định tuần trước) hoặc cho vào thùng rác cùng tuần.
  3. Người dùng chọn một cách và xác nhận.
  4. Hệ thống kiểm phiên bản cấu trúc lộ trình (BR-23); trong một transaction: xóa mềm tuần, chuyển hoặc xóa mềm các mục theo lựa chọn (cùng một lô xóa), đánh số lại các tuần sau, ghi nhật ký hoạt động. → TC-18a, TC-18b, TC-16
  5. Phần trăm tuần và lộ trình tính lại; hiện thông báo có nút Hoàn tác trong 10 giây. → TC-15
- **Luồng phụ:**
  - A1. Tuần không còn mục: bỏ qua bước 2–3.
  - A2. Bấm Hoàn tác trong 10 giây: khôi phục tuần và các mục cùng lô; mục đã được **chuyển** sang tuần khác cũng quay về tuần vừa khôi phục, đúng vị trí cũ (hệ thống nhớ tuần và vị trí cũ). Máy chủ tự kiểm hạn 10 giây tính từ lúc xóa, quá hạn thì từ chối và gợi ý khôi phục ở Thùng rác. Mục đã sửa nội dung ở nơi khác vẫn quay về và giữ bản đã sửa; mục đã được chuyển đi hoặc xóa riêng trong lúc chờ thì giữ nguyên chỗ mới. → TC-61, TC-111, TC-118, TC-198
  - A3. Hai nơi sửa hai mục khác nhau cùng lúc: cả hai lưu được, không xung đột (BR-23). → TC-81, TC-81b
- **Luồng lỗi:**
  - E1. Lộ trình vừa đổi cấu trúc ở nơi khác: từ chối, báo "lộ trình vừa thay đổi ở nơi khác, tải lại để xem". → TC-20
  - E2. Cấu trúc lộ trình đã đổi sau khi xóa tuần: không hoàn tác được, gợi ý khôi phục ở Thùng rác. → TC-192
  - E3. Gọi bằng id tuần hoặc mục của người khác: trả 404. → TC-98

### FR-16: Lộ trình mẫu
- **User story:** Là người mới bắt đầu, tôi muốn chọn một lộ trình có sẵn rồi sửa theo ý mình, để học được ngay mà không phải tự soạn từ đầu.
- **Acceptance criteria:**
  - Given đã đăng nhập, When mở trang Khóa học, Then thấy danh sách mẫu kèm mô tả ngắn, số tuần, số mục, và xem trước được mọi tuần, mục của từng mẫu trước khi dùng.
  - Given một mẫu, When bấm "Lên tàu", Then tạo một lộ trình riêng của người dùng gồm đủ tuần và mục theo đúng thứ tự, kèm link và mô tả của từng mục nếu mẫu có, mọi mục ở trạng thái chưa làm, rồi mở lộ trình đó.
  - Given lộ trình tạo từ mẫu, When sửa, xóa, tích xong, Then hoạt động y như lộ trình tự tạo (FR-03, FR-14, FR-13); không ảnh hưởng mẫu và người dùng khác.
  - Given người dùng chưa có lộ trình nào, When mở Tổng quan, Then cạnh nút "Tạo lộ trình đầu tiên" có thêm nút "Chọn lộ trình mẫu".
  - Given giao diện đang là tiếng Việt hoặc tiếng Anh, When xem hoặc dùng mẫu, Then nội dung theo ngôn ngữ đó; sau khi tạo thì là nội dung của người dùng, đổi ngôn ngữ không dịch lại (BR-14).
- **Business rule:** BR-48 mẫu là dữ liệu chỉ đọc đi kèm mã nguồn API, có bản tiếng Việt và tiếng Anh, không lưu trong DB; sửa mẫu bằng cách phát hành bản mới, lộ trình đã tạo không đổi theo.
  - Có 6 mẫu: Fullstack .NET, DevOps, AI Engineer, Tiếng Anh, Tiếng Trung, Tiếng Nhật ([nội dung](lo-trinh-mau.md)), tự soạn, không chép từ nguồn khác. Mẫu ngoại ngữ chưa có người giỏi tiếng đó soát thì phần giới thiệu của mẫu phải nói rõ.
  - Mỗi mẫu tối đa 12 tuần và 60 mục; tên, link và mô tả theo BR-30. Link trong mẫu, kể cả trong mô tả, chỉ dùng `https`; bản Việt và bản Anh dùng cùng link.
  - Mô tả của mọi mục nói học để làm gì, thế nào là xong và link đọc thêm khi có. Mục của khóa lập trình có thêm các bước nhỏ, mục của khóa ngoại ngữ có bảng từ mới.
  - Dùng mẫu chạy trong một transaction: tạo đủ hoặc không tạo gì.
  - Mẫu đang học thì không tạo thêm lộ trình; muốn học lại từ đầu thì chọn "Bắt đầu lại" (BR-56).
- **Ưu tiên:** Should · **Đợt 1**


#### Luồng UC-11: Dùng lộ trình mẫu
- **Actor:** Người dùng · **Tiền điều kiện:** đã đăng nhập · **Hậu điều kiện:** có một lộ trình riêng giống mẫu, 0% hoàn thành
- **Luồng chính:**
  1. Người dùng mở trang Khóa học từ thanh chính hoặc từ Tổng quan trống. → TC-154, TC-158
  2. Hệ thống hiện các mẫu; người dùng mở xem trước tuần và mục.
  3. Người dùng bấm "Lên tàu"; nút khóa lại trong lúc chờ để không tạo hai lần.
  4. Hệ thống tạo lộ trình, tuần, mục trong một transaction rồi mở lộ trình mới. → TC-155, TC-156
- **Luồng lỗi:**
  - E1. Mẫu không có (bản mới đã bỏ mẫu đó): 404, báo mẫu không còn và tải lại danh sách. → TC-157
  - E2. Lỗi giữa chừng: không tạo gì, người dùng bấm lại được. → TC-157

### FR-17: Bài tập về nhà và mở tuần
- **User story:** Là người học, tôi muốn có bài tập cuối mỗi tuần và tự chấm theo tiêu chí, để biết mình làm được thật rồi mới đi tiếp.
- **Acceptance criteria:**
  - Given tuần có bài tập, When mở tuần, Then thấy đề bài, các tiêu chí đạt và ba nấc gợi ý (bắt đầu từ đâu, chỗ hay sai, bài mẫu). Gợi ý đóng sẵn, mở từng nấc.
  - Given đang làm dở, When dán link hoặc tích một tiêu chí, Then app tự lưu; mở lại vẫn còn.
  - Given link đúng dạng và mọi tiêu chí đã tích, When bấm "Nộp bài", Then lưu giờ nộp và tuần sau mở ra.
  - Given còn thiếu link hoặc tiêu chí, When bấm "Nộp bài", Then không nộp, nói rõ thiếu gì và dẫn về bài cần học lại nếu tiêu chí có gắn bài.
  - Given tuần trước có bài tập chưa nộp, When mở tuần sau, Then xem được mọi nội dung nhưng chưa tích xong mục được; có nút về bài tập đang chờ.
  - Given đã biết phần này, When mở thẳng bài tập, Then nộp được dù chưa tích xong các mục.
  - Given đã nộp, When đổi link, Then lưu link mới; giờ nộp và tuần đã mở giữ nguyên.
  - Given lộ trình tự tạo, When muốn có bài tập, Then tự thêm đề và tiêu chí; tuần không có bài tập thì không chặn tuần sau.
  - Given một bài tập, When xóa, Then vào Thùng rác 30 ngày, có Hoàn tác 10 giây như mục học, và tuần sau hết bị chặn.
- **Business rule:**
  - BR-50 mỗi tuần có tối đa một bài tập. Tuần **mở** khi mọi tuần đứng trước đều không có bài tập, hoặc bài tập đã nộp. Tính lúc đọc, nên đổi thứ tự hoặc xóa tuần thì tự đúng.
    - Bài tập không tính vào phần trăm (BR-21); tuần chỉ hiện thêm "Chưa nộp bài".
    - Trên Tổng quan, tuần có bài tập được coi là đã qua khi bài tập đã nộp, dù còn mục chưa xong. Đã qua hết các tuần mà còn mục chưa xong thì tuần hiện tại là tuần đầu tiên còn mục đó.
  - BR-51 máy chủ từ chối chuyển mục sang "xong" ở tuần chưa mở. Bỏ tích, sửa mục, viết ghi chú và ghi lỗi thì không chặn.
  - BR-52 link nộp theo BR-30 và chỉ nhận `https`. Máy chủ không tự mở link, để không ai mượn máy chủ gọi vào mạng nội bộ.
  - BR-53 đề và mỗi nấc gợi ý tối đa 10.000 ký tự; 1 đến 10 tiêu chí, mỗi tiêu chí tối đa 300 ký tự.
  - BR-54 dùng mẫu thì chép cả bài tập trong cùng transaction. Lộ trình tạo trước khi mẫu có bài tập thì không tự có thêm (BR-48), nên không ai đang học bị khóa giữa chừng.
  - Xóa tuần hoặc lộ trình thì bài tập đi theo và trở lại cùng nó. Bài tập xóa riêng chỉ khôi phục được khi tuần chưa có bài tập khác.
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-12: Làm và nộp bài tập
- **Actor:** Người học · **Tiền điều kiện:** tuần có bài tập · **Hậu điều kiện:** bài tập đã nộp, tuần sau mở
- **Luồng chính:**
  1. Người học mở bài tập của tuần, đọc đề và tiêu chí.
  2. Người học làm bài, dán link và tích từng tiêu chí; hệ thống tự lưu.
  3. Người học bấm "Nộp bài"; hệ thống lưu giờ nộp và mở tuần sau. → TC-214, TC-216
- **Luồng phụ:**
  - A1. Đổi link sau khi nộp: giờ nộp giữ nguyên. → TC-217
  - A2. Xóa bài tập để bỏ khóa, Hoàn tác hoặc khôi phục. → TC-223
  - A3. Đổi thứ tự hoặc xóa tuần có bài tập: tuần mở được tính lại. → TC-218, TC-221
- **Luồng lỗi:**
  - E1. Thiếu link, link không phải `https` hoặc còn tiêu chí chưa tích: từ chối, nêu chỗ thiếu. → TC-213
  - E2. Tích xong mục ở tuần chưa mở: từ chối, chỉ về bài tập đang chờ. → TC-215
  - E3. Nơi khác đã sửa trước: từ chối, báo tải lại. → TC-220
  - E4. Bài tập của người khác: 404. → TC-219

### FR-18: Chọn và học nhiều khóa
- **User story:** Là người học cùng lúc vài khóa, tôi muốn thấy mọi khóa ở một nơi và đổi qua lại nhanh, để học tiếp đúng chỗ mà không phải dò đường.
- **Acceptance criteria:**
  - Given đã đăng nhập, When ở bất kỳ trang nào, Then thanh chính có mục "Khóa học" (thay mục "Lộ trình"), một chạm tới trang gồm: khóa của bạn, sân ga, bảng giờ mọi khóa, ô tự tạo lộ trình.
  - Given trang Khóa học, When xem, Then mỗi khóa ghi rõ một trong bốn trạng thái: chưa học, đang học kèm phần trăm, tạm dừng, đã xong.
  - Given bảng giờ, When lọc theo nhóm (Lập trình, Ngoại ngữ), trình độ, số tuần hoặc gõ tên không dấu, Then chỉ còn khóa khớp; không khớp khóa nào thì nói rõ và có nút bỏ lọc.
  - Given một khóa chưa học, When bấm "Xem thử", Then đọc được danh sách tuần và nội dung từng bài mà không tạo lộ trình; tích xong và nộp bài thì chưa dùng được.
  - Given khóa đang học, When bấm vào khóa đó ở sân ga hoặc bảng giờ, Then nút chính là "Học tiếp" và mở bài nên học tiếp (BR-57), không tạo thêm lộ trình.
  - Given khóa đang học hoặc đã xong, When chọn "Bắt đầu lại", Then tạo lộ trình mới từ 0%; lộ trình cũ chuyển sang tạm dừng, không bị xóa.
  - Given đang ở trang lộ trình, bài học hoặc bài tập, When bấm nút đổi khóa ở đầu trang, Then thấy các khóa đang học; chọn một khóa thì mở bài nên học tiếp của khóa đó. Từ bài của khóa A sang bài của khóa B mất hai chạm.
  - Given nhiều khóa đang học, When mở Tổng quan, Then khóa sửa gần nhất hiện đủ bản đồ và danh sách tuần; mỗi khóa còn lại một dòng có tên, phần trăm và nút "Học tiếp".
  - Given khóa đang học, When bấm "Tạm dừng", Then khóa rời Tổng quan và nút đổi khóa, vẫn ở trang Khóa học, giữ nguyên tiến độ. Có Hoàn tác.
  - Given khóa tạm dừng, When bấm "Học tiếp", Then khóa đang học trở lại và mở bài nên học tiếp.
- **Business rule:**
  - BR-55 lộ trình tạo từ mẫu lưu mã mẫu. Lộ trình tạo trước bản này được điền mã từ nhật ký hoạt động; không tìm thấy thì coi như tự tạo.
  - BR-56 mỗi khóa mẫu có tối đa một lộ trình đang học do nút "Lên tàu" tạo ra: đã có thì máy chủ trả lộ trình đó, kể cả khi bấm hai lần hoặc mở hai tab. Lộ trình trùng có từ trước thì giữ nguyên, "Học tiếp" mở bản sửa gần nhất.
  - BR-57 bài nên học tiếp: trong tuần hiện tại (FR-03), lấy mục "đang làm" đầu tiên, không có thì mục chưa làm đầu tiên, hết mục thì bài tập của tuần. Khóa xong hết hoặc chưa có mục thì mở trang lộ trình.
  - BR-58 tạm dừng chỉ là dấu trên lộ trình: không đổi phần trăm, không khóa bài, không tính là sửa lộ trình (BR-21). Khóa đã xong là khóa 100% và nộp hết bài tập; tính lúc đọc.
  - BR-59 không giới hạn số khóa học cùng lúc. Lên tàu khóa thứ tư trở đi thì nhắc nhẹ một câu, không chặn.
  - Mỗi mẫu có thêm nhóm và trình độ, dùng cho bộ lọc.
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-13: Đổi qua lại giữa các khóa
- **Actor:** Người học · **Tiền điều kiện:** có ít nhất hai khóa đang học · **Hậu điều kiện:** đang ở bài nên học tiếp của khóa đã chọn
- **Luồng chính:**
  1. Người học đang mở một bài của khóa A, bấm nút đổi khóa.
  2. Hệ thống hiện các khóa đang học kèm phần trăm và tên bài tiếp theo.
  3. Người học chọn khóa B; hệ thống mở bài nên học tiếp của khóa B. → TC-229, TC-230
- **Luồng phụ:**
  - A1. Chọn "Xem mọi khóa": mở trang Khóa học. → TC-225
  - A2. Tạm dừng khóa rồi học lại. → TC-231
  - A3. Bắt đầu lại một khóa. → TC-228
- **Luồng lỗi:**
  - E1. Khóa B vừa bị xóa ở nơi khác: báo khóa không còn và tải lại danh sách. → TC-230
  - E2. Lộ trình của người khác: 404. → TC-232

### FR-19: Màn chơi trong bài học
- **User story:** Là người học, tôi muốn làm thử ngay bằng tay khi mở bài, để hiểu và nhớ lâu hơn chỉ đọc.
- **Acceptance criteria:**
  - Given bài có màn chơi, When mở bài, Then màn chơi nằm trên phần bài giảng; bỏ qua được và không bị trừ gì.
  - Given đang chơi, When làm sai, Then thấy hậu quả trong cảnh kèm một câu nói rõ vì sao, và câu đó được hỏi lại trong màn.
  - Given chơi xong, When tới ga, Then thấy kết quả từng câu và nút "Xong bài"; bài không tự tích.
  - Given chơi lại, When xong, Then đường ray mới thay đường ray cũ trên bản đồ, kết quả các lượt trước vẫn giữ.
  - Given mất mạng lúc chơi xong, When bấm Thử lại, Then lưu được và không thành hai lượt.
  - Given chỉ dùng bàn phím, hoặc máy tắt chuyển động, When chơi, Then vẫn chơi hết màn được.
- **Business rule:**
  - BR-60 màn chơi do khóa mẫu gắn cho bài, chép vào mục học khi dùng mẫu. Lộ trình tạo trước đó không tự có thêm (BR-48).
  - BR-61 chơi xong không đổi trạng thái bài và không mở tuần sau; luật nộp bài tập (BR-50, BR-51) giữ nguyên.
  - BR-62 mỗi lượt lưu số lần sai của từng câu và đường ray đã kẻ. Gửi lại cùng một lượt thì không lưu thêm.
  - BR-63 mỗi bài giữ 20 lượt mới nhất. Lượt chơi đi theo mục học khi xóa và khôi phục, có trong bản tải toàn bộ dữ liệu.
- **Ưu tiên:** Should · **Đợt 1**

### FR-20: Ôn thẻ ngắt quãng
- **User story:** Là người học, tôi muốn ôn lại lỗi đã gặp, câu sai trong màn chơi, câu thử nhanh của bài đã học và câu hỏi AI đúng lúc sắp quên trên mọi thiết bị, để nhớ lâu mà không phải tự tạo lịch ôn.
- **Acceptance criteria:**
  - Given đã đăng nhập và có dữ liệu ở ít nhất một trong bốn nguồn (nhật ký lỗi đủ mặt sau, câu sai từ màn chơi `item_plays`, câu thử nhanh của bài đã xong, câu hỏi AI đã sinh xong), When mở trang `/review`, Then thấy hàng đợi gồm thẻ đến hạn trước và thẻ mới sau, bị giới hạn số thẻ mỗi lượt và hạn mức thẻ mới mỗi ngày (BR-65).
  - Given đang học từ hai khóa trở lên, When mở Luyện tập rồi chọn một khóa, Then thấy số thẻ và câu hỏi sắp ôn của riêng khóa đó cùng các trò chơi của khóa đó; bấm Ôn thẻ thì hàng đợi chỉ có thẻ của khóa đó.
  - Given một bản ghi lỗi để trống cả nguyên nhân gốc lẫn cách sửa, When mở `/review`, Then thẻ đó không vào hàng đợi; giao diện nhắc nhẹ số lỗi còn thiếu cách sửa để người học bổ sung.
  - Given đang ôn một thẻ, When bấm một trong 4 mức đánh giá (Quên, Khó, Nhớ, Dễ), Then máy chủ tính lịch mới (BR-66), lưu vào PostgreSQL, tăng bộ đếm lượt ôn trong ngày và trả ngay số thẻ còn lại.
  - Given người học đổi trình duyệt hoặc thiết bị, When mở `/review`, Then thấy đúng lịch ôn và số thẻ đã ôn giống máy trước.
  - Given bản ghi nguồn bị đưa vào Thùng rác, When mở `/review`, Then thẻ tự ẩn khỏi hàng đợi nhưng giữ nguyên lịch ôn; khôi phục thì thẻ tiếp tục đúng lịch; xóa vĩnh viễn hoặc xóa tài khoản thì xóa sạch thẻ và lịch sử ôn.
  - Given hai tab cùng mở một thẻ, When tab thứ hai chấm sau, Then máy chủ trả 409 và giao diện tải lại thẻ mới nhất thay vì ghi đè.
  - Given người học truy cập thẻ không tồn tại hoặc của người khác, When gửi yêu cầu chấm, Then máy chủ trả 404 (chống IDOR).
- **Business rule:**
  - BR-64 bốn nguồn thẻ: `"error_log"` (lỗi còn sống và có ít nhất `root_cause_md` hoặc `fix_md` không rỗng), `"ai_question"` (câu hỏi thuộc bộ đã sinh xong của ghi chú còn sống), `"play_mistake"` (câu có `misses > 0` trong `item_plays` của mục học còn sống), `"lesson_check"` (câu thử nhanh của mục học đã ở trạng thái xong, chỉ trong lộ trình tạo từ khóa mẫu). Lọc theo `user_id` ở mọi truy vấn; không cắt ở 8 bản ghi mới nhất. Thẻ thuộc khóa chứa mục học sinh ra nó; lỗi không gắn mục học và câu hỏi từ ghi chú chỉ nằm trong hàng đợi chung. Hạn mức thẻ mới mỗi ngày (BR-65) tính chung cho mọi khóa.
  - BR-65 mỗi lượt ôn mặc định 5 câu và tối đa 10 thẻ mới mỗi ngày học; ngày học mới bắt đầu lúc 4:00 sáng theo múi giờ người học (BR-71), không gửi `tz` thì theo giờ Việt Nam. Thẻ đã có lịch và đã đến hạn không bị chặn bởi hạn mức thẻ mới trong ngày.
  - BR-66 lịch ôn tính bằng **FSRS-5** trên máy chủ, riêng mức Quên luôn hẹn lại sau 10 phút (19 trọng số mặc định chính thức, `desired_retention = 0.9`, đặc tả chi tiết ở `docs/api/on-tap/README.md`). Khoảng hẹn dự kiến (`previewIntervals`) và lịch lưu thật dùng cùng một hàm tính và phải tăng đơn điệu `1 < 2 < 3 < 4`.
  - BR-67 `review_cards` và `review_logs` lưu ở PostgreSQL. Giữ lịch ôn khi nguồn xóa mềm; xóa cứng khi nguồn xóa vĩnh viễn, dọn thùng rác quá 30 ngày hoặc xóa tài khoản (FR-09). Dữ liệu ôn tập nằm trong bản tải toàn bộ dữ liệu (FR-15).
  - BR-68 mỗi lượt chấm thành công ghi `activity_logs` (`entity_type = "review_card"`, `action = "review_completed"`, không chứa nội dung thẻ) để tính vào mục tiêu ngày cùng bài xong và bài tập đã nộp (không tính sửa tên ghi chú). Giao diện không dùng các chữ `"SM-2"`, `"AI Quiz"`, `"10 hành động / 7 ngày"`.
- **Lối vào:** Tổng quan, trang Ghi chú và ô tìm nhanh. Chưa thêm "Ôn tập" lên thanh chính.
- **Ưu tiên:** Should · **Đợt 2**

### FR-21: Thẻ Hôm nay và mục tiêu ngày
- **User story:** Là người học, tôi muốn mở Tổng quan là thấy ngay ba việc gọn nhẹ của hôm nay và tự chọn mục tiêu 1, 2 hoặc 3 việc mỗi ngày theo giờ nơi mình sống, để dễ bắt đầu mà không bị áp lực chuỗi ngày.
- **Acceptance criteria:**
  - Given đã đăng nhập, When mở Tổng quan, Then thấy khung thẻ "Hôm nay" hiện ngay (không đẩy nội dung bên dưới nhảy chỗ khi dữ liệu về) kèm tối đa ba toa: ôn thẻ đến hạn, học tiếp bài hoặc bài tập đang dở, gặp lại một lỗi cũ. Việc nào không có thì ẩn; bấm một lần vào từng toa là mở thẳng nơi làm.
  - Given không còn cả ba việc trên, When mở Tổng quan, Then hiện lời khen ngắn và một gợi ý, không để trống.
  - Given đang ở thẻ "Hôm nay", When bấm chọn 1, 2 hoặc 3 ở mục tiêu ngày, Then lưu vào tài khoản (`users.daily_goal`, mặc định 1); giá trị ngoài khoảng 1 đến 3 bị API và DB từ chối. Mục tiêu ngày có trong bản tải toàn bộ dữ liệu cá nhân (FR-15).
  - Given người học hoàn thành bài học (bỏ tích rồi tích lại không cộng hai lần), nộp bài tập hoặc ôn thẻ, When xem tiến độ hôm nay, Then số việc hoàn thành tăng tương ứng và toa tương ứng sáng đèn; không đạt mục tiêu thì không trừ điểm, không nhắc trách, không có chuỗi ngày.
  - Given trình duyệt gửi múi giờ IANA, When qua 4:00 sáng theo giờ địa phương (kể cả ngày đổi giờ mùa hè), Then bắt đầu ngày học mới; múi giờ không hợp lệ thì API trả 400 `validation_failed`.
  - Given API thẻ "Hôm nay" lỗi hoặc chậm, When mở Tổng quan, Then thẻ báo lỗi nhẹ kèm nút "Thử lại" và phần còn lại của Tổng quan vẫn dùng được bình thường.
- **Business rule:**
  - BR-69 ba việc của thẻ "Hôm nay": (1) ôn thẻ đến hạn (`review_cards` có `next_review_at <= now` của nguồn còn sống), (2) học tiếp bài đang làm/chưa làm hoặc bài tập chưa nộp của tuần hiện tại ở khóa gần nhất chưa tạm dừng (BR-57), (3) một lỗi cũ còn sống tạo trước mốc bắt đầu ngày học hiện tại (ưu tiên lỗi lâu chưa cập nhật). Thiếu việc nào ẩn việc đó; hết cả ba thì hiện lời khen ngắn và một gợi ý.
  - BR-70 mục tiêu ngày (`users.daily_goal`) là số nguyên `1`, `2` hoặc `3`, mặc định `1`, ràng buộc `CHECK (daily_goal BETWEEN 1 AND 3)` trong PostgreSQL. Tiến độ hôm nay = số bài học có `completed_at` trong ngày + số bài tập có `submitted_at` trong ngày + số lượt ôn `review_logs` trong ngày; bỏ tích rồi tích lại mục học chỉ ghi đè `completed_at` nên không cộng hai lần. Không đạt thì không trừ gì, không nhắc trách, không có chuỗi ngày.
  - BR-71 ngày học mới của thẻ "Hôm nay" và phần Ôn tập bắt đầu lúc **4:00 sáng** theo múi giờ IANA do trình duyệt gửi (`tz`); máy chủ kiểm hợp lệ theo chuẩn IANA, từ chối tên Windows hoặc chuỗi không hợp lệ bằng 400 `validation_failed`. Nếu 4:00 sáng rơi vào giờ nhảy qua khi đổi giờ mùa hè thì lấy phút hợp lệ đầu tiên; nếu lặp hai lần thì lấy lần sớm hơn. Mọi truy vấn lọc theo `user_id` của người đang đăng nhập (NFR-02).
- **Ưu tiên:** Should · **Đợt 1**

### FR-04: Nhật ký lỗi
- **User story:** Là người dùng, tôi muốn ghi lại lỗi đã gặp, nguyên nhân gốc và cách sửa để lần sau tra lại nhanh.
- **Acceptance criteria:**
  - Given đã đăng nhập, When tạo bản ghi lỗi có hiện tượng, nguyên nhân gốc, cách sửa và tag, Then lưu; hiện tượng là bắt buộc.
  - Given chơi sai một câu trong bài, hoặc chấm Quên khi ôn thẻ, When mở Nhật ký lỗi và chọn khóa, Then câu đó đã có sẵn kèm đáp án đúng và tên bài; ôn lại mà nhớ thì câu chuyển sang nhóm "Đã nhớ". Người học không phải tự gõ.
  - Given nguyên nhân gốc có khối code và thẻ `<script>`, When xem bản ghi, Then khối code hiển thị đúng, script không chạy.
  - Given đang mở một mục học, When bấm "Ghi lỗi" hoặc "Thêm ghi chú" ở đó, Then bản ghi mới tự gắn với mục học này (đổi được).
  - Given có nhiều bản ghi, When tìm theo từ khóa hoặc lọc theo tag, Then chỉ trả về bản ghi của mình khớp điều kiện, không gồm bản ghi trong thùng rác.
  - Given đang viết bản ghi lỗi (mới hoặc sửa), When ngừng gõ 2 giây, Then tự lưu như ghi chú (FR-05): bản mới chưa có hiện tượng thì giữ nháp trong trình duyệt, đủ hiện tượng thì lưu lên máy chủ; đóng tab hoặc mất mạng thì mở lại vẫn còn nháp.
  - Given bản ghi lỗi đang mở ở hai nơi, When nơi thứ hai lưu sau, Then từ chối, báo "bản ghi vừa thay đổi ở nơi khác" kèm nút "Tải lại", không ghi đè; phần đang nhập vẫn còn trên màn hình (BR-42).
- **Business rule:** BR-06 ghi chú và bản ghi lỗi gắn tùy chọn với tối đa 1 mục học. BR-31 tag nhập tự do, gợi ý từ tag đã dùng của chính người đó; tối đa 10 tag mỗi lỗi, mỗi tag ≤ 30 ký tự, tự chuyển chữ thường. BR-35 hiện tượng là chữ thường; nguyên nhân gốc và cách sửa viết bằng markdown (hay dán code), hiển thị qua cùng bộ lọc HTML/script như ghi chú (FR-05).
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-08: Ghi nhật ký lỗi
- **Actor:** Người dùng
- **Luồng chính:**
  1. Người dùng nhập hiện tượng, nguyên nhân gốc, cách sửa (markdown) và tag.
  2. Hệ thống chuyển tag sang chữ thường, lưu. → TC-21, TC-91
- **Luồng phụ:**
  - A1. Tìm theo từ khóa hoặc lọc theo tag, không gồm thùng rác. → TC-22
  - A2. Nhập tag đã có (kể cả tag chỉ còn trên lỗi trong thùng rác): dùng lại tag đó; tag đã bị job dọn thì tạo mới (BR-20). → TC-65c, TC-65d
- **Luồng lỗi:**
  - E1. Thiếu hiện tượng, quá 10 tag hoặc tag quá 30 ký tự: từ chối. → TC-21, TC-21b
  - E2. Nơi khác đã sửa trước: từ chối, báo tải lại. → TC-23
  - E3. Gọi bằng id lỗi của người khác: trả 404. → TC-98

### FR-05: Ghi chú markdown có xem trước
- **User story:** Là người dùng, tôi muốn viết ghi chú bằng markdown và xem trước ngay để ghi nhanh mà vẫn dễ đọc.
- **Acceptance criteria:**
  - Given đã xong một bài, When mở Ghi chú và chọn khóa, Then thấy trang của bài đó do app tự ghi: đoạn mở đầu, những chỗ hay sai và các ghi chú người học đã viết ở bài. Nội dung rút thẳng từ bài học, không dùng AI.
  - Given đang soạn ghi chú, When gõ markdown, Then khung xem trước hiển thị kết quả; HTML và script nhúng trong markdown bị lọc, không chạy.
  - Given ghi chú đã lưu, When mở lại, Then nội dung markdown gốc còn nguyên.
  - Given đang soạn, When ngừng gõ 2 giây, Then tự lưu và hiện trạng thái "Đã lưu"; When đóng tab khi còn thay đổi chưa lưu, Then trình duyệt cảnh báo.
  - Given ghi chú đang mở ở hai nơi, When nơi thứ hai lưu sau, Then không ghi đè; hiện cả bản trên máy chủ và bản đang soạn để người dùng chép phần cần, không mất chữ.
  - Given đang thấy hai bản khi xung đột, When bấm "Giữ bản của tôi", Then ghi đè có chủ ý và ghi vào nhật ký hoạt động; When bấm "Dùng bản trên máy chủ", Then bỏ bản đang soạn.
  - Given mất mạng khi tự lưu, When tự lưu thất bại, Then giữ bản nháp trong trình duyệt (IndexedDB), báo "chưa lưu được, sẽ thử lại"; có mạng lại thì tự lưu và xóa bản nháp.
  - Given ghi chú để trống tiêu đề, When xem danh sách ghi chú, Then hiện dòng đầu của nội dung thay cho tiêu đề.
  - Given có nhiều ghi chú, When tìm theo từ khóa (tiêu đề và nội dung) và lọc theo mục học, Then chỉ trả ghi chú của mình khớp điều kiện, không gồm ghi chú trong thùng rác.
  - Given đang tìm/lọc ở danh sách ghi chú hoặc nhật ký lỗi, When mở một bản ghi rồi bấm Quay lại (hoặc tải lại trang), Then từ khóa, bộ lọc và vị trí cuộn vẫn như cũ (lưu trong địa chỉ trang).
  - (Đợt 2) Given ở bất kỳ trang nào, When bấm Ctrl/⌘+K hoặc ô tìm trên đầu trang, Then một ô tìm chung trả cả ghi chú và bản ghi lỗi, chia hai nhóm, dùng được hoàn toàn bằng bàn phím.
  - (Đợt 3) Given đang soạn, When dùng thanh công cụ nhỏ (đậm, danh sách, code, link), Then chèn cú pháp markdown tương ứng; có phím tắt cho từng nút.
- **Business rule:**
  - BR-25 tìm kiếm bằng full-text search của PostgreSQL, không phân biệt dấu tiếng Việt (extension `unaccent`: tìm "ghi chu" ra "ghi chú"), khớp cả phần đầu của từ (tìm "dock" ra "Docker"; từ 1 ký tự phải khớp nguyên); tìm theo ý nghĩa (pgvector) để giai đoạn RAG.
  - BR-44 thời gian: DB lưu mọi mốc thời gian theo UTC; giao diện hiển thị theo múi giờ của trình duyệt; mọi hạn mức "mỗi ngày" do LearnOps đặt (token AI, xuất dữ liệu) và "tuần hiện tại", "7 ngày gần nhất" tính theo giờ Việt Nam (UTC+7); "7 ngày gần nhất" là 7 ngày lịch, gồm cả hôm nay; hạn mức của nhà cung cấp bên ngoài (email) tính theo mốc của nhà cung cấp.
  - BR-47 bộ đếm giới hạn tần suất (BR-40, 60 lần/phút của NFR-02) nằm trong RAM của API (rate limiter có sẵn của ASP.NET Core); đợt 1 API chạy tối đa 1 bản nên bộ đếm đúng;
    - API khởi động lại thì bộ đếm về 0 (chấp nhận);
    - khóa đăng nhập, khóa nhập mã và hạn mức email vẫn đếm trong DB nên không mất;
    - khi cần chạy từ 2 bản API thì chuyển bộ đếm sang bảng Postgres.
    - Bộ đếm cũng về 0 mỗi lần API ngủ (Render, 15 phút không request); chấp nhận vì giới hạn email theo IP và theo email (BR-24) đếm trong DB.
  - BR-46 chống bot bằng Cloudflare Turnstile (gói free) ở đăng ký, quên mật khẩu, và đăng nhập sau 3 lần sai liên tiếp; kiểm token ở API, không tin kết quả từ trình duyệt; Turnstile lỗi thì cho qua (như HIBP, BR-03) vì đã có giới hạn theo IP và theo email.
  - BR-45 email đã có tài khoản thì bước nhập mã phản hồi như email mới (mã sai, số lần còn lại, khóa) để không lộ email tồn tại;
    - gõ đúng mã thì được cấp vé đặt mật khẩu dùng một lần, hạn 15 phút từ lúc gõ đúng;
    - mã 6 số lưu dạng HMAC với khóa bí mật phía máy chủ (6 chữ số băm trần thì dò ngược được ngay);
    - tăng số lần sai bằng một câu UPDATE có điều kiện để gõ song song không vượt 5;
    - số lần sai tính theo email xuyên các lần gửi: yêu cầu mới chép số lần sai, số lần sai trong 24 giờ và thời điểm hết khóa từ yêu cầu trước; số lần sai về 0 khi hết khóa 15 phút.
    - Kẻ xấu đoán được tối đa 10 lần mỗi ngày cho một email (xác suất trúng ~1/100.000 mỗi ngày) và có thể chặn lặp lại đường nhập mã của email đó, nhưng link trong email vẫn luôn dùng được.
  - BR-43 rời trang giữa chừng không mất việc đang làm: dữ liệu người dùng gõ (ghi chú, bản ghi lỗi) tự lưu hoặc giữ nháp; lộ trình lưu theo từng thao tác; đăng ký đang chờ mã được nhớ 15 phút; xác thực lại dùng hộp thoại tại chỗ; hết phiên thì quay về trang cũ (FR-12);
    - việc chạy ở máy chủ (sinh câu hỏi AI) không bị hủy khi rời trang; tìm kiếm và bộ lọc nằm trong địa chỉ trang. Không giữ nháp cho mật khẩu và mã.
    - Máy chủ đang được Render đánh thức trả 502/503 hoặc trang lạ thì trình duyệt coi như mất mạng (giữ nháp, thử lại có backoff); lần sinh câu hỏi AI bị dừng giữa chừng (deploy) thì sau 10 phút thành thất bại, không trừ hạn mức.
    - Nháp trong trình duyệt gắn với tài khoản: người khác đăng nhập trên cùng trình duyệt không thấy và không tự lưu nháp đó;
    - khi bấm Đăng xuất, app thử lưu nốt nháp lên máy chủ, còn nháp chưa lưu được thì hỏi "còn N thay đổi chưa lưu, vẫn đăng xuất?" rồi xóa;
    - chỉ hết phiên do thời hạn mới giữ nháp, tối đa 7 ngày;
    - phiên bị thu hồi từ xa, sau đặt lại mật khẩu hay tài khoản chờ xóa thì lần mở app tiếp theo xóa nháp (đánh đổi có chủ ý: các trường hợp này thường là nghi mất tài khoản, nên ưu tiên không để nháp lại trên máy hơn là giữ việc đang làm).
    - Mỗi lần mở app tự xóa nháp quá 7 ngày của mọi tài khoản trên trình duyệt đó.
    - Rủi ro còn lại: trong 7 ngày đó nháp là chữ thường trên máy, người khác dùng chung máy đọc được qua DevTools; chính sách quyền riêng tư khuyên bấm Đăng xuất trên máy dùng chung.
  - BR-42 mọi thông báo "vừa thay đổi ở nơi khác" (lộ trình, bản ghi lỗi) có nút "Tải lại"; phần người dùng đang nhập dở vẫn giữ trên màn hình để chép lại, không bị xóa khi tải bản máy chủ.
  - BR-34 tiêu đề ghi chú tùy chọn, ≤ 200 ký tự; để trống thì danh sách và kết quả tìm kiếm hiện dòng đầu của nội dung.
  - BR-41 khi hiển thị markdown (ghi chú, lỗi, mô tả mục học), link chỉ giữ scheme `http`, `https`, `mailto`; link khác hiện thành chữ thường, không bấm được.
- **Ưu tiên:** Must · **Đợt 1** (ô tìm chung: Đợt 2; thanh công cụ markdown: Đợt 3)


#### Luồng UC-05: Soạn ghi chú, tự lưu và xung đột
- **Actor:** Người dùng · **Tiền điều kiện:** đã đăng nhập · **Hậu điều kiện:** nội dung markdown gốc được lưu nguyên · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-05), [tuần tự tự lưu](so-do/tuan-tu.md#tự-lưu)
- **Luồng chính:**
  1. Người dùng mở hoặc tạo ghi chú, gõ markdown.
  2. Khung xem trước cập nhật; HTML và script bị lọc, không chạy. → TC-24
  3. Ngừng gõ 2 giây: trình duyệt gửi bản lưu kèm phiên bản đang giữ.
  4. API thấy phiên bản khớp: lưu nguyên byte, tăng phiên bản; trình duyệt hiện "Đã lưu". → TC-26a, TC-25
- **Luồng phụ:**
  - A1. Đóng tab khi còn thay đổi chưa lưu: trình duyệt cảnh báo. → TC-26b
  - A2. Để trống tiêu đề: danh sách hiện dòng đầu của nội dung (BR-34). → TC-90
  - A3. Tìm ghi chú theo từ khóa, không phân biệt dấu, không gồm thùng rác (BR-25). → TC-28, TC-82
- **Luồng lỗi:**
  - E1. Nơi khác đã lưu trước (phiên bản lệch): API từ chối kèm bản trên máy chủ; trình duyệt hiện cả hai bản. "Giữ bản của tôi" ghi đè có chủ ý và ghi nhật ký; "Dùng bản trên máy chủ" bỏ bản đang soạn. → TC-27, TC-83
  - E2. Mất mạng: giữ bản nháp trong IndexedDB, báo "chưa lưu được, sẽ thử lại"; có mạng thì tự lưu và xóa nháp. → TC-84
  - E3. Gọi bằng id ghi chú của người khác: trả 404. → TC-98
  - E4. Mục học gắn với ghi chú vừa bị xóa ở nơi khác: vẫn lưu nội dung, bỏ liên kết. → TC-175

### FR-06: Nhập file vào ghi chú
- **User story:** Là người dùng, tôi muốn đưa file có sẵn vào thành ghi chú để không phải gõ lại.
- **Acceptance criteria:**
  - Given file .md, .txt, .docx hoặc .pdf ≤ 10 MB, When tải lên, Then tạo ghi chú mới từ phần chữ của file; riêng .docx giữ tiêu đề và danh sách.
  - Given ảnh .png hoặc .jpg ≤ 10 MB, When tải lên, **dán từ bộ nhớ tạm** (ảnh chụp màn hình) hoặc kéo thả vào ô soạn, Then đính kèm ảnh và chèn liên kết ảnh vào markdown tại vị trí con trỏ; trong lúc tải hiện chỗ giữ chỗ, rời trang thì hỏi trước khi hủy tải.
  - Given file > 10 MB, hoặc nội dung thật không khớp đuôi file, When tải lên, Then từ chối với thông báo lý do, không lưu gì.
  - Given PDF không có lớp chữ (bản scan), When nhập, Then từ chối, báo chưa hỗ trợ nhận dạng chữ (OCR).
  - Given đã dùng hết 100 MB, When tải thêm file, Then từ chối, báo dung lượng đã dùng và cách giải phóng (xóa vĩnh viễn trong thùng rác); ghi chú dạng chữ vẫn tạo/sửa bình thường.
- **Business rule:** BR-07 loại file xác định bằng nội dung (magic bytes), không tin đuôi file. BR-08 hạn mức 100 MB tính file đính kèm và file gốc, kể cả file đang trong thùng rác; không tính chữ ghi chú. BR-09 bảng và ảnh bên trong .docx/.pdf bị bỏ qua. BR-26 chống zip bomb: khi đọc .docx, dừng và từ chối nếu tổng dung lượng giải nén > 50 MB hoặc > 1.000 file bên trong.
- **Ưu tiên:** Should · **Đợt 2**

### FR-07: Xuất ghi chú
- **User story:** Là người dùng, tôi muốn xuất ghi chú ra file để nộp bài, in hoặc lưu ngoài app.
- **Acceptance criteria:**
  - Given một ghi chú, When chọn xuất .md, .pdf, .docx hoặc .html, Then tải về file đúng định dạng, giữ tiêu đề, danh sách, bảng, khối code và ảnh.
  - Given ghi chú của người khác, When gọi API xuất bằng id của nó, Then trả 404.
- **Ưu tiên:** Should · **Đợt 2**

### FR-08: Sinh câu hỏi ôn tập bằng AI
- **User story:** Là người dùng, tôi muốn sinh câu hỏi ôn tập từ một ghi chú để tự kiểm tra mình đã hiểu chưa.
- **Acceptance criteria:**
  - Given một ghi chú, When bấm "Sinh câu hỏi", Then nhận câu hỏi kèm đáp án, mỗi câu dẫn ra đoạn ghi chú làm căn cứ.
  - Given ghi chú N chữ, When sinh câu hỏi, Then số câu = làm tròn(N/300), không ít hơn 3, không nhiều hơn 10.
  - Given ghi chú viết bằng tiếng Việt (hoặc tiếng Anh), When sinh câu hỏi, Then câu hỏi và đáp án viết bằng ngôn ngữ đó, bất kể ngôn ngữ giao diện.
  - Given câu hỏi đã sinh, When mở lại ghi chú, Then thấy lại các bộ câu hỏi đã sinh; xóa ghi chú thì câu hỏi đi theo.
  - Given ghi chú bị sửa sau khi sinh một bộ câu hỏi, When mở lại bộ câu hỏi đó, Then vẫn giữ bộ câu hỏi, gắn nhãn "ghi chú đã sửa sau khi sinh" vì căn cứ trích dẫn có thể không còn.
  - Given ước lượng token của lần gọi vượt phần hạn mức còn lại, When bấm "Sinh câu hỏi", Then từ chối trước khi gọi LLM, báo "cần khoảng X% hạn mức, bạn còn Y%".
  - Given ghi chú vượt trần token của một lần gọi, When bấm "Sinh câu hỏi", Then đề nghị chọn một phần ghi chú.
  - Given ghi chú đang có một lần sinh câu hỏi chưa xong, When bấm "Sinh câu hỏi" lần nữa (tab khác hoặc bấm 2 lần), Then nút bị khóa trong lúc chờ và API từ chối lần thứ hai (409), không trừ hạn mức lần đó.
  - Given lần sinh trước còn "đang sinh" quá 10 phút (máy chủ bị dừng giữa chừng), When bấm "Sinh câu hỏi", Then lần cũ thành thất bại, không trừ hạn mức, lần mới chạy bình thường (không bị 409).
  - Given đang chờ sinh câu hỏi, When rời trang hoặc đóng tab, Then máy chủ vẫn sinh xong và lưu; quay lại ghi chú thì thấy "đang sinh" hoặc bộ câu hỏi đã xong; hạn mức chỉ trừ một lần.
  - Given nhà cung cấp LLM lỗi hoặc quá thời gian, When sinh câu hỏi, Then báo lỗi dễ hiểu và không trừ hạn mức.
  - Given gói miễn phí của cả hệ thống hết hoặc nhà cung cấp trả 429, When bất kỳ ai bấm "Sinh câu hỏi", Then tạm ngưng AI cho mọi người, báo "AI tạm ngưng đến [giờ]", không trừ hạn mức của ai, ghi log cảnh báo cho người vận hành.
  - Given lần đầu dùng AI, When bấm "Sinh câu hỏi", Then phải đọc và đồng ý thông báo: ghi chú được gửi cho nhà cung cấp LLM, gói miễn phí có thể dùng dữ liệu để cải thiện sản phẩm và có người đọc, đừng đưa thông tin cá nhân vào; chưa đồng ý thì không gọi LLM.
  - Given đã đồng ý, When tắt AI trong Cài đặt, Then ẩn tính năng AI và không gửi gì cho nhà cung cấp nữa.
  - Given người dùng ở EU, Thụy Sĩ hoặc Anh (theo IP), When mở tính năng AI, Then báo tính năng chưa hỗ trợ ở khu vực này, không gọi LLM.
  - Given đã đăng nhập, When xem hạn mức, Then thấy thanh "Đã dùng X% hạn mức AI hôm nay"; trang chi tiết hiện số token vào/ra.
- **Business rule:**
  - BR-10 nội dung ghi chú gửi cho LLM là dữ liệu, không phải lệnh (chống prompt injection).
  - BR-11 hạn mức tính bằng token (vào + ra) mỗi người mỗi ngày, đặt lại 0:00 giờ Việt Nam (UTC+7); giá trị hạn mức và trần token mỗi lần gọi nằm trong cấu hình, chốt ở tuần 9–10 theo gói free thật, chừa 30% dự phòng.
  - BR-12 số token trừ vào hạn mức lấy theo số nhà cung cấp trả về, không theo ước lượng.
  - BR-32 trước khi làm tuần 9 phải tra lại điều khoản dữ liệu hiện hành của nhà cung cấp (bản Gemini 09/2025: gói không trả phí được dùng nội dung để cải thiện sản phẩm, có người review, không được cung cấp cho người dùng EEA/Thụy Sĩ/Anh); đổi nhà cung cấp thì cập nhật thông báo đồng ý và trang chính sách.
- **Ưu tiên:** Should · **Đợt 2** (tuần 9–10)

### FR-09: Xóa tài khoản và toàn bộ dữ liệu
- **User story:** Là người dùng, tôi muốn xóa tài khoản và mọi dữ liệu của mình để thực hiện quyền xóa dữ liệu cá nhân.
- **Acceptance criteria:**
  - Given đang đăng nhập, When chọn "Xóa tài khoản", Then phải xác thực lại và gõ email để xác nhận.
  - Given đã xác nhận, When gửi yêu cầu, Then tài khoản chuyển "chờ xóa" (xóa mềm), mọi phiên bị thu hồi, gửi email "tài khoản sẽ bị xóa ngày X, đăng nhập lại để hủy".
  - Given tài khoản đang chờ xóa, When đăng nhập lại trong 7 ngày, Then chỉ thấy màn hình "Hủy yêu cầu xóa"; hủy thì dùng lại bình thường.
  - Given tài khoản đang chờ xóa, When có người đăng ký cùng email, Then màn hình y như đăng ký thường (không lộ email có tài khoản); email gửi tới chủ tài khoản báo "tài khoản đang chờ xóa, đăng nhập để hủy".
  - Given quá 7 ngày, When job nền chạy, Then xóa cứng tài khoản, lộ trình, lỗi, ghi chú, câu hỏi, file, phương thức đăng nhập; nhật ký hoạt động bị xóa cứng cùng tài khoản; log hệ thống chỉ giữ id ẩn danh, không giữ email hay nội dung, tự hết sau 7 ngày (NFR-07).
- **Business rule:** BR-13 bản sao lưu giữ 7 ngày nên dữ liệu còn trong bản sao lưu tối đa 7 ngày sau khi xóa cứng; ghi rõ trong chính sách quyền riêng tư.
- **Ưu tiên:** Must · **Đợt 2** (bắt buộc trước khi public)

### FR-10: Quên và đổi mật khẩu
- **User story:** Là người dùng, tôi muốn đặt lại mật khẩu khi quên và đổi mật khẩu khi cần để giữ tài khoản an toàn.
- **Acceptance criteria:**
  - Given nhập email bất kỳ, When yêu cầu đặt lại, Then luôn báo "nếu email tồn tại, link đã được gửi" (không lộ email nào đã đăng ký).
  - Given link đặt lại còn hạn (30 phút) và chưa dùng, When đặt mật khẩu mới, Then đổi mật khẩu, link hết hiệu lực, mọi phiên cũ bị thu hồi, mở khóa đăng nhập và **tự đăng nhập** trên thiết bị vừa đặt lại.
  - Given đang đăng nhập, When đổi mật khẩu mà gõ sai mật khẩu cũ, Then tính chung bộ đếm sai với đăng nhập; đủ 5 lần liên tiếp thì khóa kiểm mật khẩu 15 phút cho cặp email + IP, phiên hiện tại vẫn dùng được.
  - Given link đã dùng hoặc quá 30 phút, When mở link, Then báo hết hạn và cho yêu cầu link mới.
  - Given đang đăng nhập, When đổi mật khẩu bằng mật khẩu cũ, Then đổi, thu hồi mọi phiên khác, giữ phiên hiện tại, vô hiệu link đặt lại mật khẩu còn hạn và hủy email đặt lại đang chờ gửi.
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-03: Quên và đổi mật khẩu
- **Actor:** Khách (quên), Người dùng (đổi) · **Hậu điều kiện:** mật khẩu mới có hiệu lực, phiên cũ bị thu hồi · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-03)
- **Luồng chính (quên mật khẩu):**
  1. Khách nhập email ở "Quên mật khẩu".
  2. Hệ thống luôn báo "nếu email tồn tại, link đã được gửi". → TC-47
  3. Nếu email có tài khoản: tạo token một lần hạn 30 phút, gửi email.
  4. Khách mở link, nhập mật khẩu mới (kiểm như UC-01 bước 4).
  5. Hệ thống đổi mật khẩu, vô hiệu link, thu hồi mọi phiên, mở khóa đăng nhập. → TC-48, TC-03d
  6. Tự đăng nhập trên thiết bị này, chuyển tới Tổng quan. → TC-48
- **Luồng phụ:**
  - A1. Người dùng đang đăng nhập đổi mật khẩu bằng mật khẩu cũ (lần xác thực gần nhất quá 10 phút thì phải xác thực lại): thu hồi mọi phiên khác, giữ phiên hiện tại, vô hiệu link đặt lại còn hạn. → TC-50, TC-60, TC-149
- **Luồng lỗi:**
  - E1. Link quá 30 phút hoặc đã dùng: báo hết hạn, cho yêu cầu link mới. → TC-49
  - E2. Yêu cầu vượt giới hạn BR-24: không gửi nhưng vẫn báo trung tính. → TC-05
  - E3. Một IP yêu cầu đặt lại mật khẩu quá 10 lần/phút: 429 + `Retry-After` (BR-40). → TC-242

### FR-11: Chuyển ngôn ngữ giao diện
- **User story:** Là người dùng, tôi muốn chuyển giao diện giữa tiếng Việt và tiếng Anh, và chọn chế độ sáng/tối, để dùng bằng ngôn ngữ và kiểu hiển thị mình quen.
- **Acceptance criteria:**
  - Given lần đầu vào app, When chưa chọn ngôn ngữ, Then theo ngôn ngữ trình duyệt: tiếng Việt thì hiện tiếng Việt, còn lại tiếng Anh.
  - Given đang ở bất kỳ trang nào, When chọn ngôn ngữ ở thanh đầu trang hoặc Cài đặt, Then toàn bộ chữ giao diện (menu, nút, thông báo lỗi, ngày giờ) đổi theo mà không mất dữ liệu đang soạn.
  - Given khách đã chọn ngôn ngữ, When mở lại app trên cùng trình duyệt, Then giữ ngôn ngữ đó (lưu trong cookie).
  - Given người dùng đã chọn ngôn ngữ khi đăng nhập, When đăng nhập ở máy khác, Then dùng ngôn ngữ lưu trong tài khoản.
  - Given lần đầu vào app, When chưa chọn giao diện, Then theo chế độ sáng/tối của hệ điều hành; When chọn sáng hoặc tối ở thanh đầu trang hoặc Cài đặt, Then đổi ngay và lưu như ngôn ngữ (cookie, tài khoản).
  - Given một chuỗi chưa dịch, When hiển thị, Then dùng tiếng Việt thay vì để trống hoặc hiện mã chuỗi.
- **Business rule:** BR-14 chỉ dịch giao diện; nội dung người dùng viết giữ nguyên. BR-15 email hệ thống gửi theo ngôn ngữ lưu trong tài khoản. BR-38 cả giao diện sáng và tối đạt tương phản WCAG 2.2 AA (NFR-08).
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-09: Đổi ngôn ngữ và giao diện sáng/tối
- **Actor:** Khách, Người dùng
- **Luồng chính:**
  1. Lần đầu vào app: ngôn ngữ theo trình duyệt, giao diện theo chế độ sáng/tối của hệ điều hành. → TC-51, TC-97
  2. Người dùng chọn ngôn ngữ hoặc sáng/tối ở thanh đầu trang hay Cài đặt.
  3. Giao diện đổi ngay, không mất dữ liệu đang soạn; lưu vào cookie, và vào tài khoản nếu đã đăng nhập. → TC-52, TC-53, TC-97
- **Luồng phụ:**
  - A1. Chuỗi chưa dịch: hiện tiếng Việt thay vì để trống. → TC-54

### FR-12: Phiên đăng nhập và cảnh báo
- **User story:** Là người dùng, tôi muốn biết thiết bị nào đang đăng nhập và đăng xuất được từ xa để chặn người lạ.
- **Acceptance criteria:**
  - Given đã đăng nhập, When mở "Thiết bị đang đăng nhập", Then thấy trình duyệt, vị trí ước lượng theo IP, lần dùng cuối của từng phiên.
  - Given danh sách phiên, When bấm đăng xuất một phiên hoặc "đăng xuất mọi nơi khác", Then các phiên đó bị thu hồi ngay, phiên hiện tại giữ nguyên.
  - Given đang đăng nhập, When bấm "Đăng xuất", Then thu hồi phiên hiện tại ở máy chủ và xóa cookie; nháp chưa lưu được thì hỏi "còn N thay đổi chưa lưu, vẫn đăng xuất?", đồng ý thì xóa nháp (BR-43).
  - Given đăng nhập từ thiết bị mới (BR-33), When đăng nhập thành công, Then gửi email báo; đăng nhập lại trên trình duyệt đã có cookie thiết bị thì không gửi.
  - Given một refresh token cũ bị dùng lại sau khi đã xoay vòng, When API nhận được, Then thu hồi cả chuỗi phiên đó và gửi email cảnh báo.
  - Given phiên 7 ngày không dùng hoặc đã quá 90 ngày từ lúc đăng nhập, When gọi bất kỳ trang nào, Then bắt đăng nhập lại; đăng nhập xong quay lại đúng trang đang mở, bản nháp ghi chú chưa lưu vẫn còn.
  - Given lần đăng nhập gần nhất quá 10 phút, When đổi mật khẩu, liên kết/gỡ phương thức đăng nhập hoặc xóa tài khoản, Then bắt xác thực lại bằng hộp thoại ngay trên trang (không chuyển trang); xác thực xong thao tác tiếp tục với dữ liệu đã nhập. Riêng đổi mật khẩu thì xác thực lại luôn bằng mật khẩu hiện tại vừa gõ, không mở hộp thoại.
- **Business rule:**
  - BR-16 mô hình BFF theo RFC 10017: trình duyệt chỉ giữ cookie phiên `__Host-` (HttpOnly, Secure, SameSite=Lax); token nằm ở máy chủ Next.js; JavaScript phía trình duyệt không đọc được token nào.
  - BR-17 phiên lưu trong DB, thu hồi có hiệu lực ngay; `last_seen_at` của phiên chỉ ghi khi đã cách lần ghi trước ít nhất 5 phút (không ghi DB ở mọi request).
  - BR-18 refresh token giữa BFF và API xoay vòng mỗi lần dùng, phát hiện dùng lại.
  - BR-33 thiết bị = một cookie ngẫu nhiên dài hạn (`__Host-`, HttpOnly, hạn tối đa trình duyệt cho phép là 400 ngày) đặt khi đăng nhập; trình duyệt chưa có cookie đó, hoặc cookie chưa từng đăng nhập vào tài khoản này, thì là thiết bị mới. Xóa cookie trình duyệt thì lần sau nhận lại email báo (chấp nhận được).
- **Ưu tiên:** Must (BFF, đăng xuất, thời hạn, xoay vòng, xác thực lại) · **Đợt 1**; Should (trang thiết bị, email báo thiết bị mới) · **Đợt 2**


#### Luồng UC-10: Đăng xuất và hết hạn phiên
- **Actor:** Người dùng · **Sơ đồ:** [tuần tự xoay vòng refresh token](so-do/tuan-tu.md#xoay-vòng)
- **Luồng chính:**
  1. Người dùng bấm "Đăng xuất"; app thử lưu nốt nháp, còn nháp chưa lưu được thì hỏi xác nhận rồi xóa (BR-43). → TC-131
  2. BFF gọi API thu hồi phiên, xóa dòng `bff.sessions`, xóa cookie. → TC-56
- **Luồng phụ:**
  - A1. Thao tác nhạy cảm khi lần xác thực gần nhất quá 10 phút: bắt xác thực lại. → TC-60
- **Luồng lỗi:**
  - E1. Phiên 7 ngày không dùng hoặc quá 90 ngày từ lúc đăng nhập: bắt đăng nhập lại; xong thì quay lại trang cũ (chỉ đường dẫn nội bộ), nháp còn nguyên. → TC-59, TC-115

### FR-13: Thùng rác và nhật ký xóa
- **User story:** Là người dùng, tôi muốn khôi phục thứ lỡ tay xóa để không mất dữ liệu học.
- **Acceptance criteria:**
  - Given xóa ghi chú, lỗi, mục học, bài tập hoặc lộ trình, When bấm xóa, Then **không hỏi lại**, chuyển vào thùng rác (xóa mềm) và hiện thông báo có nút **Hoàn tác** trong 10 giây; thông báo dừng đếm khi rê chuột hoặc focus bàn phím vào nó. Chỉ hỏi lại khi cần chọn (xóa tuần còn mục) hoặc không quay lại được (xóa vĩnh viễn, xóa tài khoản).
  - Given vừa xóa mục học hoặc lộ trình đã gỡ liên kết ghi chú/lỗi, When bấm Hoàn tác trong hạn, Then mục trở lại và các liên kết được gắn lại như trước khi xóa.
  - Given mục trong thùng rác, When khôi phục, Then trở lại như cũ, riêng tuần đứng cuối lộ trình và mục học đứng cuối tuần; khôi phục lộ trình thì khôi phục cả mục học của nó (liên kết ghi chú/lỗi đã gỡ không tự gắn lại; chỉ Hoàn tác trong hạn mới gắn lại). Khôi phục hoặc hoàn tác ghi chú, lỗi mà mục học của nó đã xóa thì bỏ liên kết.
  - Given mục học trong thùng rác mà tuần của nó cũng trong thùng rác, When khôi phục riêng mục đó, Then đưa về cuối tuần **liền trước** gần nhất còn tồn tại (không có tuần trước thì tuần liền sau gần nhất); nếu lộ trình không còn tuần nào thì từ chối, báo cần thêm hoặc khôi phục một tuần trước; nếu lộ trình chứa nó cũng trong thùng rác thì báo "khôi phục lộ trình trước".
  - Given mục trong thùng rác, When chọn "Xóa vĩnh viễn", Then hộp hỏi lại nêu tên và số tuần, số mục sẽ mất (không bắt gõ lại tên); xác nhận thì xóa cứng ngay, kèm file đính kèm trong kho lưu file.
  - Given tuần, mục học bị xóa cùng lộ trình hoặc cùng tuần, When mở Thùng rác, Then không có dòng riêng và không xóa vĩnh viễn riêng được; chỉ xóa vĩnh viễn được dòng đang hiện trong Thùng rác.
  - Given mục ở thùng rác quá 30 ngày, When job nền chạy, Then xóa cứng; job chạy lại nhiều lần vẫn an toàn.
  - Given dữ liệu hệ thống quá hạn giữ theo BR-36, When job dọn chạy, Then xóa cứng đúng các dòng quá hạn, không đụng dòng còn hạn.
  - Given xóa, khôi phục hoặc xóa vĩnh viễn, When thao tác xong, Then ghi nhật ký: ai làm, loại dữ liệu, id, thời điểm; không ghi nội dung ghi chú; nhật ký hoạt động bị xóa cứng cùng tài khoản (FR-09).
- **Business rule:**
  - BR-19 mọi truy vấn tự bỏ bản ghi đã xóa mềm (EF Core `HasQueryFilter`); có test chứng minh API không trả bản ghi đã xóa.
  - BR-20 chỉ 3 thứ unique: email tài khoản, tài khoản Google/GitHub, tên tag trong phạm vi một người; tên lộ trình, tuần, ghi chú được trùng. Cả 3 nằm ở bảng không xóa mềm nên dùng unique thường: tag còn được lỗi nào dùng (kể cả lỗi trong thùng rác) thì nhập lại cùng tên là **dùng lại tag đó**; tag mồ côi bị job xóa (BR-36) thì nhập lại sẽ tạo tag mới. Bảng xóa mềm nào sau này cần unique thì bắt buộc dùng partial index `WHERE deleted_at IS NULL`.
  - BR-27 nhật ký xóa và lịch sử lộ trình (FR-14) dùng chung một bảng nhật ký hoạt động; lịch sử lộ trình là bộ lọc theo lộ trình trên bảng này.
  - BR-36 dữ liệu hệ thống (không phải nội dung người dùng) xóa cứng bằng job, chạy lặp an toàn: tag không còn bản ghi lỗi nào dùng (kể cả lỗi trong thùng rác) xóa ngay (bỏ qua tag đang bị khóa);
    - liên kết ghi chú/lỗi chờ hoàn tác (`unlinked_batch_id`, `prev_item_id`, `unlinked_at`) xóa trắng khi quá hạn hoàn tác hoặc khi mục cũ đã bị xóa cứng;
    - dòng email đã xong (`sent`, `failed`, `expired`, kèm địa chỉ và `payload`) xóa sau 32 ngày kể từ lúc tạo, dài hơn một tháng để đếm đủ hạn mức email của tháng;
    - kết quả từng lần chạy job nền và sao lưu (không có dữ liệu người dùng) xóa sau 32 ngày kể từ lúc chạy xong;
    - token một lần đã dùng hoặc hết hạn xóa sau 1 ngày;
    - phiên đã thu hồi hoặc hết hạn (kèm refresh token) xóa sau 30 ngày để trang thiết bị còn xem được lịch sử gần đây;
    - dòng token của BFF xóa ngay khi đăng xuất hoặc refresh bị từ chối, sót lại quá 30 ngày thì job xóa.
    - Dòng khóa đăng nhập (`login_lockouts`) không cập nhật quá 1 ngày và không còn đang khóa thì xóa, kể cả dòng chưa từng bị khóa.
    - Yêu cầu đăng ký đã dùng hoặc hết hạn xóa sau 1 ngày; yêu cầu gửi email quá hạn đánh dấu hết hạn và xóa cùng email đã gửi; dấu vết hoàn tác của mục đã chuyển (UC-04 A2) xóa ở lần chạy job đầu tiên sau khi hết hạn hoàn tác (máy chủ đã tự chặn hoàn tác quá 10 giây).
- **Ưu tiên:** Must · **Đợt 1**


#### Luồng UC-06: Xóa, khôi phục và xóa vĩnh viễn
- **Actor:** Người dùng, Job nền · **Hậu điều kiện:** bản ghi đã xóa không hiện ở API nào trừ Thùng rác (TC-65) · **Sơ đồ:** [swimlane](so-do/swimlane.md#uc-06), [trạng thái bản ghi](so-do/trang-thai.md#bản-ghi)
- **Luồng chính:**
  1. Người dùng bấm xóa ghi chú, lỗi, mục học hoặc lộ trình (không có hộp hỏi lại).
  2. Hệ thống xóa mềm (gắn thời điểm và lô xóa); xóa mục học hoặc lộ trình thì gỡ liên kết ghi chú/lỗi; ghi nhật ký. → TC-14
  3. Hiện thông báo có nút Hoàn tác trong 10 giây, dừng đếm khi rê chuột/focus vào; Hoàn tác đưa cả lô về như cũ, gắn lại liên kết ghi chú/lỗi đã gỡ. → TC-61, TC-117, TC-163
  4. Sau đó, người dùng mở Thùng rác và bấm "Khôi phục": hệ thống khôi phục cả lô, ghi nhật ký. → TC-62
- **Luồng phụ:**
  - A1. Khôi phục riêng mục học khi tuần của nó còn trong thùng rác: đưa về cuối tuần gần nhất còn tồn tại. → TC-88, TC-195
  - A2. Bấm "Xóa vĩnh viễn" và xác nhận ở hộp thoại: xóa cứng ngay, ghi nhật ký. → TC-63b, TC-194
  - A3. Ở thùng rác quá 30 ngày: job nền xóa cứng; chạy lại nhiều lần vẫn an toàn. → TC-64
  - A4. Xóa ghi chú rồi tạo ghi chú mới cùng tên: được (tên ghi chú được trùng, BR-20). → TC-65b
  - A5. Job dọn dữ liệu hệ thống quá hạn giữ (BR-36). → TC-93
- **Luồng lỗi:**
  - E1. Khôi phục mục học khi lộ trình chứa nó đang trong thùng rác: báo "khôi phục lộ trình trước". → TC-88
  - E2. Khôi phục hoặc xóa vĩnh viễn bằng id của người khác: trả 404. → TC-98
  - E3. Khôi phục mục học khi lộ trình không còn tuần nào: từ chối, báo cần thêm hoặc khôi phục một tuần trước. → TC-193
  - E4. Hoàn tác xóa mục học khi tuần hoặc lộ trình chứa nó đã bị xóa tiếp: không hoàn tác được, gợi ý khôi phục ở Thùng rác. → TC-192

### FR-15: Tải toàn bộ dữ liệu và chính sách quyền riêng tư
- **User story:** Là người dùng, tôi muốn tải về toàn bộ dữ liệu của mình và biết dữ liệu được giữ bao lâu để thực hiện quyền truy cập dữ liệu cá nhân.
- **Acceptance criteria:**
  - Given đang đăng nhập, When bấm "Tải toàn bộ dữ liệu" trong Cài đặt, Then nhận file .zip gồm ghi chú (.md), file đính kèm, lộ trình, lỗi, câu hỏi (JSON); không gồm dữ liệu người khác và dữ liệu trong thùng rác.
  - Given đã tải trong hôm nay, When bấm lần nữa, Then báo lần tải tiếp theo được phép lúc nào.
  - Given khách hoặc người dùng, When mở trang Chính sách quyền riêng tư (song ngữ), Then thấy các thời hạn: thùng rác 30 ngày, chờ xóa tài khoản 7 ngày, bản sao lưu 7 ngày, dữ liệu gửi cho nhà cung cấp LLM và việc nhà cung cấp có thể dùng dữ liệu đó (BR-32).
  - Given khách, When đọc chính sách quyền riêng tư, Then thấy cả thời hạn giữ email của người đăng ký nhưng chưa tạo tài khoản: yêu cầu đăng ký xóa sau khi hết hạn 1 ngày (BR-36), nhật ký gửi email (địa chỉ nhận, loại email, thông tin hiển thị như tên trình duyệt và thời điểm) giữ 32 ngày, kể cả email gửi lỗi.
  - Given khách, When đọc chính sách quyền riêng tư, Then thấy nháp chưa lưu nằm trong trình duyệt tối đa 7 ngày khi phiên hết hạn, và lời khuyên bấm Đăng xuất trên máy dùng chung (BR-43).
  - Given khách, When đọc chính sách quyền riêng tư, Then thấy Cloudflare Turnstile được dùng để chống bot ở đăng ký, quên mật khẩu và đăng nhập (Cloudflare nhận IP và thông tin trình duyệt).
- **Business rule:** BR-28 mỗi người xuất toàn bộ dữ liệu tối đa 1 lần/ngày (đặt lại 0:00 UTC+7); file .zip tạo theo kiểu streaming, không dựng cả file trong RAM.
- **Ưu tiên:** Must · **Đợt 2** (bắt buộc trước khi public)

## 4. Sơ đồ

Sơ đồ vẽ bằng Mermaid trong `docs/so-do/` (dựng thử bằng mermaid-cli trước khi commit):
- Bối cảnh: mục 2.1 (nguồn duy nhất, C4 mức 1 trỏ về đây).
- [Use case](so-do/use-case.md): Khách, Người dùng và 11 use case đợt 1.
- [Swimlane](so-do/swimlane.md): UC-01 đến UC-06.
- [Tuần tự](so-do/tuan-tu.md): đăng nhập BFF, xoay vòng refresh token và phát hiện dùng lại, tự lưu bị xung đột.
- [Trạng thái](so-do/trang-thai.md): tài khoản, mục học, bản ghi xóa mềm.
- [C4 mức 1–2](kien-truc/c4.md) và [ERD](erd.dbml).

## 5. Yêu cầu phi chức năng (NFR)

| Mã | Loại | Yêu cầu | Cách đo |
|---|---|---|---|
| NFR-01 | Hiệu năng | p95 latency các API đọc/ghi (trừ nhập/xuất file và AI) < 300 ms ở 20 request/giây, đo khi hệ thống đã chạy sẵn; request đầu sau khi máy chủ/DB ngủ (Render free ngủ sau 15 phút không có request, ADR-0006) được chậm tới 90 giây; BFF thức dậy thì đánh thức API ngay để hai bên không thức nối tiếp | k6 load test trên môi trường cloud gói free; không đạt thì sửa con số kèm lý do |
| NFR-02 | Bảo mật | Mật khẩu băm bằng hasher của ASP.NET Core Identity; token không lộ ra JavaScript trình duyệt; 0 lỗi IDOR: mọi API dữ liệu trả 404 khi truy cập bằng id của người khác; API tạo/sửa giới hạn 60 lần/phút mỗi người dùng, vượt thì 429 + Retry-After | Test tích hợp với 2 tài khoản seed; test refresh token dùng lại; test vượt 60 lần/phút; OWASP ZAP baseline không có cảnh báo High |
| NFR-03 | Giới hạn tài nguyên | File > 10 MB bị từ chối (413) trước khi đọc hết vào bộ nhớ; tối đa 100 MB lưu trữ mỗi người dùng | Test tải file 11 MB; đo RAM khi tải |
| NFR-04 | Chi phí | 0 đồng/tháng: mọi dịch vụ nằm trong gói miễn phí (Render 750 giờ chạy/tháng cho mọi service, GitHub Actions không tính phút với repo public); hạn mức token AI mỗi người mỗi ngày theo cấu hình, tổng không vượt 70% gói free | Bảng hạn mức từng dịch vụ + log token vào/ra mỗi ngày |
| NFR-05 | Khôi phục | Sao lưu DB mỗi ngày (RPO ≤ 24 giờ), khôi phục được trong ≤ 2 giờ (RTO), giữ 7 ngày. Gói free của Neon chỉ khôi phục được trong 6 giờ gần nhất, nên bản sao lưu 7 ngày do LearnOps tự làm (ADR-0005) | Diễn tập khôi phục 1 lần trước khi public; kiểm có đủ 7 bản sao lưu gần nhất |
| NFR-06 | Chất lượng AI | Trên bộ eval 10 ghi chú mẫu: 100% output đúng schema, ≥ 90% câu hỏi có căn cứ trong ghi chú (mức khởi điểm, chỉnh sau lần chạy đầu) | Script eval chạy bằng tay khi đổi prompt/model, không chạy trên CI |
| NFR-07 | Vận hành | Log có cấu trúc, correlation ID xuyên BFF → API → AI service; không ghi mật khẩu, token, email, nội dung ghi chú vào log; log giữ 7 ngày (hạn của Render gói free; giữ lâu hơn phải trả phí, ADR-0006) | Kiểm log của một request đi qua 3 tầng; test quét log không chứa token |
| NFR-08 | Trợ năng | Trang chính đạt WCAG 2.2 AA theo axe, dùng được hoàn toàn bằng bàn phím | axe trong test Playwright + thử tay bằng bàn phím |
| NFR-09 | Tương thích | 2 phiên bản mới nhất của Chrome, Edge, Firefox, Safari; màn hình từ 360 px, giao diện co giãn (không làm app mobile) | Playwright chạy Chromium, Firefox, WebKit ở 360 px và 1280 px |
| NFR-10 | Cảnh báo vận hành | Lộc nhận email cảnh báo (gộp tối đa 1 email/ngày theo giờ Việt Nam; job nền ngừng quá 3 giờ và sao lưu cũ hơn 36 giờ là việc khẩn, gửi ngay dù đã có email gộp, mỗi loại tối đa 1 email/ngày) khi: job nền hoặc sao lưu chạy lỗi 2 lần liên tiếp; job nền không chạy quá 3 giờ hoặc bản sao lưu mới nhất cũ hơn 36 giờ (Healthchecks.io báo khi thiếu ping, kể cả lúc không ai dùng app; nếu gói free của Healthchecks.io không còn như đã tra thì chỉ còn lớp API kiểm; API kiểm thêm khi có request, tối đa 1 lần/giờ); dịch vụ nào vượt 70% gói free (dung lượng DB; email theo ngày và theo tháng; đợt 2 thêm token AI); outbox có email `failed`, mỗi email chỉ nêu một lần. Giờ compute của DB và giờ chạy Render kiểm tay mỗi tháng (TC-72), vì đo tự động phải đưa thêm khóa quản trị lên GitHub; phút GitHub Actions không tính vì repo public. Cảnh báo tự kiểm mỗi lần job chạy, không cần dịch vụ giám sát trả phí | Test giả lập job lỗi 2 lần và DB vượt 70%: đúng 1 email cảnh báo |

## 6. Ma trận truy vết

| Yêu cầu | Thành phần thiết kế | Test case |
|---|---|---|
| FR-01 | API Auth (.NET), dịch vụ email, Have I Been Pwned, Cloudflare Turnstile | TC-01 đăng ký xác minh email trước, tự đăng nhập · TC-204 tên hiển thị bắt buộc · TC-205 đổi tên hiển thị · TC-103 đăng ký bằng email người khác không tạo tài khoản · TC-104 hai link cùng email · TC-113 mã 6 số · TC-119 yêu cầu mật khẩu hiện trước khi lưu · TC-120 gửi lại có đếm ngược · TC-133 Turnstile chặn bot, Turnstile lỗi vẫn cho qua · TC-134 hết phần email đăng ký vẫn đặt lại được mật khẩu · TC-129 đoán mã qua nhiều lần gửi lại và gõ song song · TC-130 mở link bằng GET không tiêu thụ · TC-124 quay lại trang đăng ký vẫn thấy màn hình chờ mã · TC-114 nút đặt lại khi bị khóa · TC-115 quay lại trang cũ, chặn chuyển hướng ra ngoài · TC-105 yêu cầu email quá hạn không gửi · TC-138 job gửi email thông báo bị dời khi API ngủ · TC-139 API và job không gửi trùng · TC-141 thử lại theo lịch rồi failed · TC-142 không gửi email quá hạn, nội dung API và job giống nhau · TC-143 ghi kết quả có điều kiện · TC-144 dọn email đã xong sau 30 ngày · TC-106 link/mã tạo lúc gửi, DB không có token gốc · TC-107 giới hạn đăng nhập theo IP · TC-108 giới hạn đăng ký theo IP · TC-110 IPv6 gộp /64 · TC-03 (TC-03a..TC-03d: TC-03a, TC-03b, TC-03c, TC-03d) khóa theo email + IP, cách khác vẫn đăng nhập · TC-04 mật khẩu bị lộ · TC-04b dịch vụ kiểm lỗi vẫn cho qua · TC-05 giới hạn gửi email (TC-05b theo IP, TC-05c email khác hoa thường) · TC-78 link 24 giờ / mã 15 phút hết hạn · TC-79 đăng ký trùng email không lộ · TC-80 hết hạn mức email toàn hệ thống · TC-95 đủ 50 tài khoản thì đóng đăng ký · TC-132 khóa cả email không tồn tại · TC-137 job dọn dòng khóa cũ, kể cả dòng chưa khóa · TC-147 nhập mã không lộ email · TC-148 vé đặt mật khẩu 15 phút · TC-150 link cũ sau khi gửi lại · TC-151 giới hạn 30 lần/phút mỗi IP · TC-152 độ dài mật khẩu |
| FR-02 | API Auth, Google/GitHub OAuth, Identity passkey | TC-06 tạo tài khoản qua OAuth · TC-07 không tự gộp · TC-08 liên kết và gỡ · TC-09 đặt mật khẩu cho tài khoản OAuth · TC-10 đăng nhập passkey |
| FR-03 | API Lộ trình, web Lộ trình, dashboard | TC-11 tạo lộ trình · TC-11b dữ liệu mục sai · TC-109 link `javascript:` bị từ chối/không bấm được · TC-12 phần trăm hoàn thành · TC-13 dashboard + tuần rỗng · TC-210 mở mục tại chỗ · TC-116 Tổng quan trống có nút tạo lộ trình · TC-123 tích mục tuần hiện tại ngay trên Tổng quan · TC-125 đóng tab khi đang tạo lộ trình không mất phần đã nhập · TC-169 sửa bên trong đẩy lộ trình lên đầu · TC-170 mục học kèm ghi chú, lỗi · TC-14 xóa mục học gỡ liên kết · TC-94 số lỗi 7 ngày theo ngày tạo, bỏ thùng rác · TC-181 hoàn tác lộ trình không kéo theo dòng xóa trước đó · TC-188 dữ liệu Tổng quan nhiều lộ trình · TC-196 mốc đầu của 7 ngày · TC-197 tuần đã xong đứng sau tuần hiện tại · TC-201 chưa có lộ trình vẫn đếm lỗi |
| FR-14 | API Lộ trình, bảng nhật ký hoạt động, web | TC-15 sửa lộ trình tính lại %, giữ trạng thái xong · TC-16 đánh số lại tuần · TC-168 chèn tuần vào giữa · TC-171 sửa mục, tuần · TC-176 thao tác cùng lúc không kẹt chéo · TC-17 chuyển mục bằng bàn phím · TC-162 chuyển mục vào tuần đang bị xóa · TC-18 xóa tuần chuyển mục/thùng rác (TC-18a, TC-18b) · TC-111 hoàn tác đưa mục đã chuyển về tuần và vị trí cũ · TC-118 hoàn tác quá 10 giây bị máy chủ từ chối · TC-19 lịch sử ghi trước/sau · TC-20 lưu đồng thời bị từ chối · TC-81 sửa hai mục khác nhau ở hai nơi không xung đột · TC-81b · TC-178 chuyển mục, vị trí và tuần đích sai · TC-179 chuyển mục ngược chiều cùng lúc · TC-180 đổi thứ tự tuần · TC-190 lưu, chuyển mà không đổi gì · TC-192 không hoàn tác được khi cấu trúc đã đổi · TC-198 hoàn tác xóa tuần khi mục đã bị sửa · TC-202 mục bị chuyển theo tuần thì tab cũ bị báo xung đột |
| FR-16 | API Lộ trình, file mẫu đi kèm API, web Lộ trình | TC-154 xem danh sách và xem trước · TC-155 dùng mẫu tạo lộ trình riêng · TC-156 sửa bản của mình không ảnh hưởng mẫu · TC-157 mẫu không có, lỗi giữa chừng · TC-158 nút ở Tổng quan trống · TC-159 file mẫu hợp lệ |
| FR-17 | API Lộ trình, bảng bài tập, web Lộ trình | TC-212 dùng mẫu có bài tập · TC-213 thiếu gì thì không nộp được · TC-214 nộp đủ thì tuần sau mở · TC-215 tuần đóng chặn tích xong · TC-216 nộp thẳng · TC-217 đổi link sau khi nộp · TC-218 đổi thứ tự tuần · TC-219 bài tập của người khác · TC-220 hai tab cùng sửa, cùng nộp · TC-221 xóa tuần rồi hoàn tác · TC-222 lộ trình không có bài tập · TC-223 xóa riêng bài tập · TC-224 Tổng quan khi có bài tập |
| FR-18 | API Lộ trình, cột mã mẫu và tạm dừng, web Khóa học, Tổng quan, bài học | TC-225 trang Khóa học và trạng thái · TC-226 lọc và tìm · TC-227 lên tàu khóa đang học · TC-228 bắt đầu lại · TC-229 bài nên học tiếp · TC-230 đổi khóa · TC-231 tạm dừng · TC-232 của người khác · TC-233 xem thử · TC-234 Tổng quan nhiều khóa · TC-235 điền mã mẫu cho lộ trình cũ |
| FR-19 | Web màn chơi, API Lộ trình | TC-236 lưu lượt chơi, không tự tích bài · TC-237 gửi lại và giữ 20 lượt · TC-238 của người khác hoặc bài không có màn chơi → 404 · TC-239 dữ liệu sai → 400 · TC-240 thùng rác và khôi phục |
| FR-04 | API Nhật ký lỗi | TC-21 tạo · TC-21b tag quá số/quá dài/trùng hoa thường · TC-22 tìm và lọc bỏ thùng rác · TC-23 lưu đồng thời bị từ chối, giữ phần đang nhập · TC-121 tạo lỗi/ghi chú từ mục học tự gắn mục · TC-122 bản ghi lỗi tự lưu và giữ nháp · TC-91 trường markdown lọc script · TC-166 hai lỗi cùng tag mới lưu đồng thời · TC-164 gửi lại sau khi mất phản hồi · TC-165 không gắn được vào mục đang bị xóa · TC-182 chuẩn hóa tag · TC-183 gợi ý tag · TC-184 xung đột không có ghi đè · TC-185 xóa và hoàn tác bản ghi lỗi · TC-189 tự lưu lỗi khi mục học đã xóa · TC-191 danh sách cắt hiện tượng, tự lưu thiếu tag · TC-211 lời giới thiệu, ví dụ |
| FR-05 | Web Ghi chú, full-text search | TC-24 xem trước lọc script · TC-25 lưu markdown gốc · TC-26 tự lưu + cảnh báo đóng tab (TC-26a, TC-26b) · TC-27 xung đột hiện 2 bản · TC-28 tìm kiếm bỏ thùng rác · TC-82 tìm không dấu · TC-126 tìm/lọc giữ nguyên khi quay lại · TC-83 hai nút khi xung đột · TC-84 nháp khi mất mạng · TC-90 tiêu đề trống hiện dòng đầu · TC-164 gửi lại sau khi mất phản hồi không báo xung đột giả · TC-165 không gắn được ghi chú/lỗi vào mục đang bị xóa · TC-172 giới hạn 200 KB · TC-173 phân trang và lọc · TC-174 tìm khớp đầu từ · TC-175 tự lưu khi mục học đã xóa · TC-177 ký tự đặc biệt không gây lỗi 500 · TC-211 lời giới thiệu, ví dụ |
| FR-06 | API File, kho lưu file | TC-29 nhập 4 định dạng · TC-30 ảnh · TC-31 file quá cỡ/sai loại · TC-32 PDF scan · TC-33 hết 100 MB · TC-34 zip bomb |
| FR-07 | API Xuất file | TC-35 xuất 4 định dạng · TC-36 xuất ghi chú người khác → 404 |
| FR-08 | AI service, LlmProvider, bộ đếm token | TC-37 số câu theo độ dài, có căn cứ · TC-38 từ chối trước khi gọi khi thiếu hạn mức · TC-39 LLM lỗi không trừ hạn mức · TC-40 câu hỏi được lưu · TC-41 ngôn ngữ theo ghi chú · TC-42 hết gói free toàn hệ thống · TC-85 phải đồng ý trước lần đầu · TC-86 tắt AI · TC-87 chặn EEA/Thụy Sĩ/Anh · TC-92 nhãn ghi chú đã sửa sau khi sinh · TC-96 chặn sinh trùng khi lần trước chưa xong (thêm ca lần trước "đang sinh" quá 10 phút: bấm lại không bị 409, không trừ hạn mức) |
| FR-09 | API Auth, job nền, kho lưu file | TC-43 chờ xóa thu hồi phiên · TC-44 hủy trong 7 ngày · TC-45 đăng ký trùng khi chờ xóa: trả lời trung tính, email báo chủ tài khoản · TC-46 xóa cứng sau 7 ngày, kể cả nhật ký hoạt động |
| FR-10 | API Auth, dịch vụ email | TC-47 không lộ email tồn tại · TC-48 đặt lại thu hồi phiên · TC-49 link hết hạn/đã dùng · TC-50 đổi mật khẩu giữ phiên hiện tại · TC-149 đổi mật khẩu sai 5 lần thì khóa · TC-167 trần email theo tháng vẫn chừa chỗ cho đặt lại mật khẩu · TC-242 giới hạn yêu cầu quên mật khẩu 10 lần/phút mỗi IP |
| FR-11 | Web (i18n), file chuỗi vi/en | TC-51 theo ngôn ngữ trình duyệt · TC-52 chuyển không mất dữ liệu đang soạn · TC-53 nhớ ngôn ngữ qua máy khác · TC-54 chuỗi thiếu dùng tiếng Việt · TC-97 sáng/tối theo hệ thống, đổi tay và nhớ |
| FR-12 | BFF Next.js, API Auth, bảng phiên | TC-55 token không đọc được từ JS · TC-56 đăng xuất thu hồi phiên · TC-57 đăng xuất từ xa · TC-58 refresh token dùng lại thu hồi chuỗi · TC-59 hết hạn 7/90 ngày · TC-112 `last_seen_at` ghi tối đa 5 phút/lần · TC-60 xác thực lại sau 10 phút · TC-127 xác thực lại tại chỗ, không mất dữ liệu đã nhập · TC-89 email thiết bị mới theo cookie thiết bị · TC-131 nháp gắn tài khoản khi đăng xuất/đổi người · TC-153 mất phản hồi khi làm mới token · TC-241 giới hạn làm mới phiên 60 lần/phút mỗi IP, bị 429 không thu hồi phiên |
| FR-13 | Query filter, job nền, nhật ký hoạt động | TC-61 xóa không hỏi lại, hoàn tác 10 giây · TC-117 thông báo dừng đếm khi rê chuột/focus · TC-62 khôi phục lộ trình kèm mục học · TC-63 xóa vĩnh viễn xóa file (đợt 2) · TC-63b xóa vĩnh viễn không file (đợt 1) · TC-64 job 30 ngày chạy lặp an toàn · TC-65 API không trả bản ghi đã xóa · TC-65b tên ghi chú được trùng · TC-65c dùng lại tag còn dùng · TC-65d tạo lại tag đã bị dọn · TC-88 khôi phục mục khi tuần còn trong thùng rác · TC-93 job dọn dữ liệu hệ thống · TC-163 hoàn tác gắn lại liên kết ghi chú/lỗi · TC-186 Thùng rác gom theo lô · TC-187 xóa vĩnh viễn lộ trình · TC-193 khôi phục mục khi không còn tuần · TC-194 chỉ xóa vĩnh viễn dòng đang hiện · TC-195 khôi phục về cuối · TC-199 hoàn tác mục khi mục khác đã bị xóa · TC-200 tự lưu đan xen với hoàn tác |
| FR-19 | API `item_plays`, Web màn chơi bài học | Đang triển khai (PR #103 đã merge) |
| FR-20 | API ôn thẻ `#69`/`#70`, DB `review_cards`/`review_logs`, Web `/review` | Đã code & merge (`docs/api/on-tap/`, ERD 0.20) · TC-249 ngày học của Ôn tập đổi lúc 4:00 sáng |
| FR-21 | API thẻ Hôm nay `#71`, `users.daily_goal`, Web `/dashboard` | TC-243 ranh giới 3:59/4:00 và múi giờ · TC-244 đổi giờ mùa hè · TC-245 cô lập dữ liệu người khác · TC-246 bỏ tích rồi tích lại · TC-247 mục tiêu ngày 1–3, chặn 0 và 4 · TC-248 giao diện thẻ Hôm nay đủ/thiếu/trống/lỗi |
| FR-15 | API Xuất dữ liệu (streaming), trang tĩnh | TC-66 zip đủ dữ liệu, không có thùng rác/người khác · TC-67 giới hạn 1 lần/ngày · TC-68 trang chính sách song ngữ |
| Bảo mật xuyên suốt (NFR-02, BR-16..18, ADR-0003, ADR-0004) | BFF, API, toàn bộ endpoint dữ liệu | TC-98 IDOR theo ma trận endpoint trả 404 · TC-99 vượt 60 lần/phút → 429 + Retry-After · TC-100 thiếu/sai Origin → 403 · TC-101 làm mới token song song không thu hồi nhầm · TC-140 không giữ transaction khi chờ API làm mới · TC-102 bỏ qua X-Forwarded-For giả · TC-145 chốt nguồn IP thật trên Render · TC-136 API công khai từ chối request thiếu khóa nội bộ |
| NFR-01..10 | Toàn hệ thống | Theo cột "Cách đo": TC-69 NFR-01 (k6, request đầu sau khi ngủ ≤ 90 giây) · TC-70 NFR-02 (cùng TC-58, TC-98, TC-99, TC-100, TC-101, TC-136, TC-160) · TC-71 NFR-03 · TC-72, TC-146 NFR-04 (TC-146: đổi tên miền email chỉ bằng cấu hình, ADR-0007) · TC-73 NFR-05 · TC-74 NFR-06 · TC-75, TC-161 NFR-07 · TC-76 NFR-08 · TC-77 NFR-09 · TC-128, TC-135, TC-203, TC-206, TC-207, TC-208, TC-209 NFR-10; CI kiểm 2 file chuỗi vi/en đủ khóa |

## Giả định đặt thêm khi viết (Lộc đã soát từng dòng)

Những điểm dưới đây không có trong quyết định ban đầu, được đặt thêm để viết đủ SRS:

1. ✅ Người dùng tự tạo lộ trình từ đầu, không có mẫu dựng sẵn.
2. ✅ Tài khoản email/mật khẩu phải xác minh email mới đăng nhập được; cần dịch vụ gửi email gói miễn phí.
3. ✅ Khóa 15 phút sau 5 lần sai mật khẩu; mật khẩu tối thiểu 8 ký tự.
4. ✅ Chỉ có vai trò "Người dùng", không có Admin.
5. ✅ Nhập .docx/.pdf chỉ lấy chữ; .docx giữ tiêu đề và danh sách.
6. ✅ 100 MB lưu trữ mỗi người; hạn mức AI tính bằng token (thay cho 20 lượt/ngày).
7. ✅ Con số NFR-01 và NFR-05.
8. ✅ Có xóa tài khoản: xóa mềm 7 ngày rồi xóa cứng.
9. ✅ Dashboard MVP chỉ có phần trăm và số lỗi 7 ngày; biểu đồ để đợt 3 (mục 2.5).
