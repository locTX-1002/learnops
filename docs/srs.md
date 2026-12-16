# SRS: LearnOps

Phiên bản: 0.3 · Ngày: 16/12/2026 · Người viết: Lộc · Trạng thái: **Nháp, chờ review**

> Bản nháp do AI viết từ 10 quyết định đã chốt ngày 16/12/2026 (`hoc-them-congnghe/2_du-an-learnops/00_tong-quan.md`). Con số ở mục 4 và mọi dòng ở mục "Giả định AI tự đặt" là đề xuất, Lộc soát rồi mới chuyển trạng thái sang Đã duyệt.

## 1. Giới thiệu
- **1.1 Mục đích tài liệu:** mô tả LearnOps làm gì và đạt chất lượng đến đâu, làm căn cứ cho ERD, API và test từ tuần 2.
- **1.2 Phạm vi sản phẩm.**
  - **Làm:** đăng nhập (email/mật khẩu, Google, GitHub); lộ trình học và tiến độ; nhật ký lỗi; ghi chú markdown có nhập/xuất file; dashboard tiến độ; sinh câu hỏi ôn tập bằng AI (tuần 10).
  - **Không làm:** app mobile, chia sẻ/mạng xã hội, thanh toán, soạn chung theo thời gian thực, nhập dữ liệu học cũ, dịch vụ trả phí.
- **1.3 Thuật ngữ:**

| Thuật ngữ | Nghĩa |
|---|---|
| Lộ trình | Danh sách mục học do người dùng tự tạo, chia theo tuần; mỗi người có nhiều lộ trình |
| Mục học | Một việc trong lộ trình, có trạng thái chưa làm / đang làm / xong |
| Nhật ký lỗi | Bản ghi một lỗi gặp khi học: hiện tượng, nguyên nhân gốc, cách sửa, tag |
| Ghi chú | Văn bản markdown của người dùng, có thể kèm ảnh |
| Phương thức đăng nhập | Email/mật khẩu, Google hoặc GitHub; một tài khoản có thể có nhiều phương thức |
| LLM | Mô hình ngôn ngữ gọi qua API của nhà cung cấp bên ngoài |

- **1.4 Tài liệu tham chiếu:** `00_tong-quan.md` (quyết định đã chốt), OWASP ASVS 4.0 mục V2 (xác thực), OWASP Top 10 cho ứng dụng LLM.

## 2. Mô tả tổng quan
- **2.1 Bối cảnh:** người dùng dùng trình duyệt vào web Next.js; web gọi API .NET; API lưu vào PostgreSQL và file vào kho lưu file; API gọi AI service (FastAPI), AI service gọi LLM bên ngoài. Bên ngoài hệ thống: Google OAuth, GitHub OAuth, dịch vụ gửi email, nhà cung cấp LLM. Sơ đồ C4 Level 1 vẽ ở bước 5 tuần 1.
- **2.2 Actor:**

| Actor | Mô tả | Quyền chính |
|---|---|---|
| Khách | Chưa đăng nhập | Đăng ký, đăng nhập, quên mật khẩu |
| Người dùng | Đã đăng nhập | Toàn quyền trên dữ liệu của chính mình, không thấy dữ liệu người khác |

- **2.3 Giả định:** xem mục "Giả định AI tự đặt" cuối file.
- **2.4 Ràng buộc:**
  - Ngân sách 0 đồng: mọi dịch vụ (cloud, email, LLM, lưu file) dùng gói miễn phí hoặc credit sinh viên.
  - Công nghệ: Next.js (TypeScript), ASP.NET Core (C#), FastAPI (Python), PostgreSQL + pgvector, Docker.
  - Repo private trong giai đoạn phát triển, public sau khi quét secret toàn bộ lịch sử.
  - Một người phát triển, khoảng 10 giờ mỗi tuần.
  - Giao diện song ngữ tiếng Việt và tiếng Anh (FR-11); chuỗi hiển thị gom vào file chuỗi theo ngôn ngữ, không viết cứng trong component.

## 3. Yêu cầu chức năng (FR)

### FR-01: Đăng ký và đăng nhập bằng email/mật khẩu
- **User story:** Là khách, tôi muốn tạo tài khoản bằng email và mật khẩu để có chỗ lưu dữ liệu học của riêng mình.
- **Acceptance criteria:**
  - Given email chưa dùng và mật khẩu hợp lệ, When đăng ký, Then tạo tài khoản ở trạng thái chưa xác minh và gửi email xác minh.
  - Given tài khoản chưa xác minh email, When đăng nhập, Then từ chối và cho gửi lại email xác minh.
  - Given sai mật khẩu 5 lần liên tiếp, When đăng nhập lần 6, Then khóa đăng nhập 15 phút và báo thời gian chờ.
- **Business rule:** BR-01 mật khẩu tối thiểu 8 ký tự. BR-02 email không phân biệt hoa thường. BR-07 access token sống 15 phút; refresh token trong cookie HttpOnly sống 7 ngày, gia hạn mỗi lần dùng; chưa có "ghi nhớ đăng nhập".
- **Ưu tiên:** Must

### FR-02: Đăng nhập bằng Google/GitHub và liên kết tài khoản
- **User story:** Là người dùng, tôi muốn đăng nhập bằng Google hoặc GitHub để khỏi nhớ thêm mật khẩu.
- **Acceptance criteria:**
  - Given khách chưa có tài khoản, When đăng nhập bằng Google hoặc GitHub, Then tạo tài khoản mới gắn phương thức đó.
  - Given đã có tài khoản email/mật khẩu cùng email, When đăng nhập bằng Google/GitHub mà chưa liên kết, Then **không tự gộp**, báo "email đã có tài khoản, hãy đăng nhập rồi liên kết trong Cài đặt".
  - Given đang đăng nhập, When bấm "Liên kết Google/GitHub" trong Cài đặt, Then thêm phương thức đó vào tài khoản hiện tại; gỡ được nếu còn ít nhất một phương thức khác.
- **Business rule:** BR-03 mỗi tài khoản Google/GitHub chỉ gắn với một tài khoản LearnOps.
- **Ưu tiên:** Must

### FR-03: Lộ trình và tiến độ
- **User story:** Là người dùng, tôi muốn tạo lộ trình theo tuần và đánh dấu mục đã xong để biết mình đang ở đâu.
- **Acceptance criteria:**
  - Given đã đăng nhập, When tạo lộ trình gồm các tuần và mục học, Then lưu và chỉ chủ sở hữu xem được; một người có nhiều lộ trình.
  - Given một mục học có ghi chú và lỗi gắn vào, When mở mục học, Then thấy danh sách ghi chú và lỗi liên quan.
  - Given một mục học, When đổi trạng thái sang "xong", Then phần trăm hoàn thành của tuần và của lộ trình cập nhật ngay.
- **Ưu tiên:** Must

### FR-04: Nhật ký lỗi
- **User story:** Là người dùng, tôi muốn ghi lại lỗi đã gặp, nguyên nhân gốc và cách sửa để lần sau tra lại nhanh.
- **Acceptance criteria:**
  - Given đã đăng nhập, When tạo bản ghi lỗi có hiện tượng, nguyên nhân gốc, cách sửa và tag, Then lưu; hiện tượng là bắt buộc.
  - Given có nhiều bản ghi, When tìm theo từ khóa hoặc lọc theo tag, Then chỉ trả về bản ghi của mình khớp điều kiện.
- **Business rule:** BR-08 ghi chú và bản ghi lỗi gắn tùy chọn với tối đa 1 mục học. BR-09 xóa ghi chú, lỗi, lộ trình là xóa hẳn sau hộp thoại xác nhận (chưa có thùng rác).
- **Ưu tiên:** Must

### FR-05: Ghi chú markdown có xem trước
- **User story:** Là người dùng, tôi muốn viết ghi chú bằng markdown và xem trước ngay để ghi nhanh mà vẫn dễ đọc.
- **Acceptance criteria:**
  - Given đang soạn ghi chú, When gõ markdown, Then khung xem trước hiển thị kết quả; HTML và script nhúng trong markdown bị lọc, không chạy.
  - Given ghi chú đã lưu, When mở lại, Then nội dung markdown gốc còn nguyên.
- **Ưu tiên:** Must

### FR-06: Nhập file vào ghi chú
- **User story:** Là người dùng, tôi muốn đưa file có sẵn vào thành ghi chú để không phải gõ lại.
- **Acceptance criteria:**
  - Given file .md, .txt, .docx hoặc .pdf ≤ 10 MB, When tải lên, Then tạo ghi chú mới từ phần chữ của file.
  - Given ảnh .png hoặc .jpg ≤ 10 MB, When tải lên trong một ghi chú, Then đính kèm ảnh và chèn liên kết ảnh vào markdown.
  - Given file > 10 MB, hoặc nội dung thật không khớp đuôi file, When tải lên, Then từ chối với thông báo lý do, không lưu gì.
  - Given PDF không có lớp chữ (bản scan), When nhập, Then từ chối, báo chưa hỗ trợ nhận dạng chữ (OCR).
  - Given đã dùng hết 100 MB, When tải thêm file, Then từ chối, báo dung lượng đã dùng và cách giải phóng; ghi chú dạng chữ vẫn tạo/sửa bình thường.
- **Business rule:** BR-04 loại file xác định bằng nội dung (magic bytes), không tin đuôi file. BR-10 hạn mức 100 MB chỉ tính file đính kèm và file gốc đã tải lên, không tính chữ ghi chú.
- **Ưu tiên:** Should

### FR-07: Xuất ghi chú
- **User story:** Là người dùng, tôi muốn xuất ghi chú ra file để nộp bài, in hoặc lưu ngoài app.
- **Acceptance criteria:**
  - Given một ghi chú, When chọn xuất .md, .pdf, .docx hoặc .html, Then tải về file đúng định dạng, giữ tiêu đề, danh sách, bảng, khối code và ảnh.
  - Given ghi chú của người khác, When gọi API xuất bằng id của nó, Then trả 404.
- **Ưu tiên:** Should

### FR-08: Sinh câu hỏi ôn tập bằng AI
- **User story:** Là người dùng, tôi muốn sinh câu hỏi ôn tập từ một ghi chú để tự kiểm tra mình đã hiểu chưa.
- **Acceptance criteria:**
  - Given một ghi chú, When bấm "Sinh câu hỏi", Then nhận 5 câu hỏi kèm đáp án, mỗi câu dẫn ra đoạn ghi chú làm căn cứ.
  - Given đã dùng hết lượt AI trong ngày, When bấm "Sinh câu hỏi", Then báo hết lượt và giờ được dùng lại, không gọi LLM.
  - Given nhà cung cấp LLM lỗi hoặc quá thời gian, When sinh câu hỏi, Then báo lỗi dễ hiểu và không trừ lượt.
- **Business rule:** BR-05 nội dung ghi chú gửi cho LLM là dữ liệu, không phải lệnh (chống prompt injection). BR-11 tối đa 20 lượt/người/ngày, đặt lại lúc 0:00 giờ Việt Nam (UTC+7).
- **Ưu tiên:** Should (tuần 10)

### FR-09: Xóa tài khoản và toàn bộ dữ liệu
- **User story:** Là người dùng, tôi muốn xóa tài khoản và mọi dữ liệu của mình để thực hiện quyền xóa dữ liệu cá nhân.
- **Acceptance criteria:**
  - Given đang đăng nhập, When chọn "Xóa tài khoản", Then phải xác thực lại (nhập mật khẩu hoặc đăng nhập lại bằng Google/GitHub) và gõ email để xác nhận.
  - Given đã xác nhận, When xóa, Then xóa ngay (không có thời gian chờ) tài khoản, lộ trình, nhật ký lỗi, ghi chú, file đính kèm, phương thức đăng nhập đã liên kết; mọi phiên đăng nhập hết hiệu lực.
  - Given tài khoản đã xóa, When đăng ký lại cùng email, Then tạo tài khoản mới trống, không khôi phục dữ liệu cũ.
- **Business rule:** BR-06 bản sao lưu giữ 7 ngày nên dữ liệu đã xóa còn trong bản sao lưu tối đa 7 ngày; ghi rõ trong trang chính sách quyền riêng tư.
- **Ưu tiên:** Must (trước khi public)

### FR-10: Quên mật khẩu
- **User story:** Là khách, tôi muốn đặt lại mật khẩu qua email khi quên để lấy lại tài khoản.
- **Acceptance criteria:**
  - Given nhập email bất kỳ, When yêu cầu đặt lại, Then luôn báo "nếu email tồn tại, link đã được gửi" (không lộ email nào đã đăng ký).
  - Given link đặt lại còn hạn (30 phút) và chưa dùng, When đặt mật khẩu mới, Then đổi mật khẩu, link hết hiệu lực, mọi phiên cũ bị đăng xuất.
  - Given link đã dùng hoặc quá 30 phút, When mở link, Then báo hết hạn và cho yêu cầu link mới.
- **Ưu tiên:** Must

### FR-11: Chuyển ngôn ngữ giao diện
- **User story:** Là người dùng, tôi muốn chuyển giao diện giữa tiếng Việt và tiếng Anh để dùng bằng ngôn ngữ mình quen.
- **Acceptance criteria:**
  - Given đang ở bất kỳ trang nào, When chọn ngôn ngữ khác, Then toàn bộ chữ giao diện (menu, nút, thông báo lỗi, ngày giờ) đổi theo mà không mất dữ liệu đang soạn.
  - Given đã chọn ngôn ngữ, When mở lại app, Then giữ ngôn ngữ đã chọn.
  - Given một chuỗi chưa dịch, When hiển thị, Then dùng tiếng Việt thay vì để trống hoặc hiện mã chuỗi.
- **Business rule:** BR-12 chỉ dịch giao diện; nội dung người dùng viết (ghi chú, lỗi, lộ trình) giữ nguyên.
- **Ưu tiên:** Must

## 4. Yêu cầu phi chức năng (NFR)

| Mã | Loại | Yêu cầu (đề xuất) | Cách đo |
|---|---|---|---|
| NFR-01 | Hiệu năng | p95 latency các API đọc/ghi (trừ nhập/xuất file và AI) < 300 ms ở 20 request/giây | k6 load test trên môi trường cloud gói free |
| NFR-02 | Bảo mật | Mật khẩu băm bằng hasher của ASP.NET Core Identity; 0 lỗi IDOR: mọi API dữ liệu trả 404 khi truy cập bằng id của người khác | Test tích hợp với 2 tài khoản seed; OWASP ZAP baseline không có cảnh báo High |
| NFR-03 | Giới hạn tài nguyên | File > 10 MB bị từ chối (413) trước khi đọc hết vào bộ nhớ; tối đa 100 MB lưu trữ mỗi người dùng | Test tải file 11 MB; đo RAM khi tải |
| NFR-04 | Chi phí | 0 đồng/tháng: mọi dịch vụ nằm trong gói miễn phí; mỗi người dùng tối đa 20 lượt AI/ngày | Bảng hạn mức từng dịch vụ + log số lượt gọi LLM mỗi ngày |
| NFR-05 | Khôi phục | Sao lưu DB mỗi ngày (RPO ≤ 24 giờ), khôi phục được trong ≤ 2 giờ (RTO) | Diễn tập khôi phục 1 lần trước khi public |

## 8. Ma trận truy vết

| Yêu cầu | Thành phần thiết kế | Test case |
|---|---|---|
| FR-01 | API Auth (.NET), dịch vụ email | TC-01 đăng ký + xác minh · TC-02 chưa xác minh · TC-03 khóa sau 5 lần sai |
| FR-02 | API Auth, Google/GitHub OAuth | TC-04 tạo tài khoản qua OAuth · TC-05 không tự gộp · TC-06 liên kết và gỡ |
| FR-03 | API Lộ trình, web Lộ trình | TC-07 tạo lộ trình · TC-08 phần trăm hoàn thành |
| FR-04 | API Nhật ký lỗi | TC-09 tạo · TC-10 tìm và lọc |
| FR-05 | Web Ghi chú | TC-11 xem trước lọc script · TC-12 lưu markdown gốc |
| FR-06 | API File, kho lưu file | TC-13 nhập 4 định dạng · TC-14 ảnh · TC-15 file quá cỡ/sai loại |
| FR-07 | API Xuất file | TC-16 xuất 4 định dạng · TC-17 xuất ghi chú người khác → 404 |
| FR-08 | AI service, LlmProvider | TC-18 5 câu có căn cứ · TC-19 hết lượt · TC-20 LLM lỗi không trừ lượt |
| FR-10 | API Auth, dịch vụ email | TC-29 không lộ email tồn tại · TC-30 đặt lại thành công, phiên cũ bị đăng xuất · TC-31 link hết hạn/đã dùng |
| FR-11 | Web (i18n), file chuỗi vi/en | TC-32 chuyển ngôn ngữ không mất dữ liệu đang soạn · TC-33 nhớ ngôn ngữ · TC-34 chuỗi thiếu dùng tiếng Việt · CI kiểm 2 file chuỗi đủ khóa |
| FR-09 | API Auth, API File, kho lưu file | TC-26 xác thực lại trước khi xóa · TC-27 dữ liệu và file bị xóa hết · TC-28 đăng ký lại cùng email ra tài khoản trống |
| NFR-01..05 | Toàn hệ thống | TC-21..25 theo cột "Cách đo" |

## Giả định AI tự đặt (Lộc soát từng dòng)

Những điểm dưới đây **không có trong 10 quyết định đã chốt**, AI tự đặt để viết được SRS. Giữ, sửa hoặc bỏ:

1. ✅ **Đã duyệt 16/12:** người dùng tự tạo lộ trình từ đầu, không có mẫu dựng sẵn.
2. ✅ **Đã duyệt 16/12:** tài khoản email/mật khẩu phải xác minh email mới đăng nhập được. Cần dịch vụ gửi email gói miễn phí.
3. ✅ **Đã duyệt 16/12:** khóa 15 phút sau 5 lần sai mật khẩu; mật khẩu tối thiểu 8 ký tự.
4. ✅ **Đã duyệt 16/12:** chỉ có vai trò "Người dùng", không có Admin.
5. Nhập .docx/.pdf chỉ lấy phần chữ, bỏ định dạng phức tạp và ảnh bên trong file.
6. ✅ **Đã duyệt 16/12:** 100 MB lưu trữ mỗi người, 20 lượt AI mỗi ngày. (Chưa duyệt: 5 câu hỏi mỗi lượt.)
7. Mọi con số ở NFR-01 và NFR-05.
8. ✅ **Đã duyệt 16/12:** có chức năng xóa tài khoản (FR-09). Grilling vòng 1: xóa ngay, giữ bản sao lưu 7 ngày.
9. Dashboard tiến độ gộp vào FR-03 (phần trăm hoàn thành), chưa có biểu đồ riêng.

## Nhật ký grilling

**Vòng 1 (16/12/2026), Lộc đồng ý cả 12 đề xuất:** thêm FR-10 quên mật khẩu; phiên 15 phút/7 ngày; nhiều lộ trình; ghi chú/lỗi gắn tùy chọn 1 mục học; xóa hẳn không thùng rác; xóa tài khoản ngay; bản sao lưu 7 ngày; hết 100 MB thì từ chối file; PDF scan từ chối; lượt AI đặt lại 0:00 UTC+7; giao diện ~~chỉ tiếng Việt~~ → **Lộc đổi: song ngữ Việt/Anh có nút chuyển (FR-11)**; giữ giả định 1, 3, 4.
