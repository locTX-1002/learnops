# Moodboard – LearnOps

Bản 0.4 · 01/01/2027 · Người duyệt: Lộc · Trạng thái: **trong ứng dụng theo hướng A (17/12/2026), đăng nhập và đăng ký theo ý "gỡ rối" (26/12/2026), trang giới thiệu theo nét phim anime (01/01/2027)**

Mục đích: chọn **cảm giác** cho giao diện (màu, chữ, mật độ, cách thể hiện trạng thái) trước khi tô màu cho wireframe. Wireframe đã chốt bố cục, moodboard không đổi bố cục.

Các dòng "Lấy gì" là **ý tưởng áp dụng** rút ra khi xem mẫu, không phải mô tả tính năng chính thức của sản phẩm đó. Nguồn: Linear lấy từ SaaSUI (kho `11_kho-giao-dien.md`); 4 mẫu còn lại lấy từ trang chính thức của sản phẩm vì SaaSUI và Mobbin không có màn hình đúng loại LearnOps cần (soạn markdown, trang lỗi, lộ trình học) hoặc phải đăng nhập mới xem đủ.

Quy tắc dùng: chỉ học cách làm, **không chép** bố cục, logo hay màu thương hiệu của sản phẩm mẫu. Repo không lưu ảnh chụp màn hình của sản phẩm khác (bản quyền), chỉ lưu link.

## 5 mẫu

Mỗi mẫu 3 dòng: **Lấy gì** · **Không lấy gì** · **Áp vào đâu** trong LearnOps.

### 1. Linear: danh sách việc và dashboard
Nguồn: [Linear trên SaaSUI](https://www.saasui.design/application/linear) · [mẫu dashboard trên SaaSUI](https://www.saasui.design/pattern/dashboard)
- **Lấy gì:** giao diện "yên", nhiều khoảng trắng, ít màu nhấn; trạng thái việc bằng biểu tượng nhỏ cạnh chữ thay vì khối màu to; phím tắt và ô tìm chung.
- **Không lấy gì:** kiểu nền tối với chữ xám nhạt thấy ở nhiều ảnh mẫu; tương phản thấp khó đọc, dễ trượt WCAG AA.
- **Áp vào đâu:** khối "Việc tuần này" trên Tổng quan (ô tích + tên mục + tuần), ô tìm chung Ctrl/⌘+K (đợt 2).

### 2. GitHub: soạn markdown cho developer
Nguồn: [GitHub Docs: viết và định dạng markdown](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax) · [hệ thống thiết kế Primer](https://primer.style)
- **Lấy gì:** ô soạn markdown có tab Viết / Xem trước, font mono cho code, cách báo lỗi ngay dưới ô nhập; tông "công cụ làm việc" quen với người học IT.
- **Không lấy gì:** mật độ thông tin rất dày và nhiều menu; LearnOps một người dùng, cần ít lựa chọn hơn (định luật Hick).
- **Áp vào đâu:** màn soạn ghi chú (FR-05), trạng thái "Đã lưu / Đang lưu / Chưa lưu được" cạnh tiêu đề (đúng chữ trong wireframe).

### 3. Sentry: trang chi tiết lỗi
Nguồn: [Sentry Issue Details](https://docs.sentry.io/product/issues/issue-details) · [Breadcrumbs](https://docs.sentry.io/product/error-monitoring/breadcrumbs)
- **Lấy gì:** trang chi tiết lỗi chia thành nhiều khối riêng (stack trace, breadcrumbs là dòng thời gian trước khi lỗi xảy ra); ý tưởng áp dụng: xếp các khối theo thứ tự người đọc cần, khối code/log dùng font mono, thêm nút chép.
- **Không lấy gì:** biểu đồ tần suất, gán người xử lý, commit nghi ngờ; LearnOps ghi lỗi bằng tay, không có dữ liệu tự động.
- **Áp vào đâu:** form và trang xem bản ghi lỗi (FR-04): Hiện tượng, Nguyên nhân gốc, Cách sửa, Tag xếp theo đúng thứ tự đó.

### 4. roadmap.sh: lộ trình học
Nguồn: [roadmap.sh, ví dụ lộ trình Backend](https://roadmap.sh/backend)
- **Lấy gì:** lộ trình chia thành chủ đề lớn → mục nhỏ, người học nhìn một lần là biết mình đang ở đâu; ngôn ngữ của dân IT tự học (đúng người dùng LearnOps).
- **Không lấy gì:** sơ đồ cây vẽ tự do rất rộng, khó dùng ở màn 360 px và khó dùng bằng bàn phím; LearnOps giữ dạng danh sách tuần → mục như wireframe.
- **Áp vào đâu:** trang lộ trình và sửa lộ trình (FR-03, FR-14): thanh phần trăm từng tuần, mục xong được đánh dấu rõ. Tính năng theo dõi tiến độ của chính roadmap.sh: NOT VERIFIED (nguồn tra được mâu thuẫn).

### 5. Vercel (Geist): chữ, màu và chế độ sáng/tối
Nguồn: [Vercel Geist](https://vercel.com/geist/introduction)
- **Lấy gì:** ý tưởng áp dụng: dùng một bộ token màu và chữ cho cả sáng lẫn tối, thang xám trung tính + ít màu nhấn (cách Geist tổ chức token: NOT VERIFIED chi tiết); cặp font sans + mono (LearnOps dùng Be Vietnam Pro + JetBrains Mono vì cần dấu tiếng Việt).
- **Không lấy gì:** font Geist và phong cách đen trắng tuyệt đối của thương hiệu Vercel; LearnOps cần thêm màu báo trạng thái (xong, lỗi, cảnh báo).
- **Áp vào đâu:** bộ token màu và chữ cho toàn app (BR-38 sáng/tối đạt WCAG 2.2 AA), làm trước khi tô màu wireframe.

## Hướng giao diện: Lộc chọn A (17/12/2026)

| | Hướng A: "công cụ developer yên tĩnh" (đề xuất) | Hướng B: "app học tập vui" |
|---|---|---|
| Cảm giác | Gọn, tập trung, giống Linear/GitHub | Nhiều màu, hình minh họa, khen thưởng |
| Màu | Xám trung tính + 1 màu nhấn (xanh dương hoặc xanh lá) + 3 màu trạng thái | Nhiều màu theo từng chủ đề |
| Mật độ | Vừa: danh sách, ít thẻ to | Thoáng: thẻ lớn, ảnh |
| Hợp với LearnOps vì | Người dùng là dân IT tự học, dùng hằng ngày cạnh IDE; portfolio dev | Hợp người mới bắt đầu hơn, nhưng tốn công vẽ minh họa và dễ "AI slop" |

Sau khi Lộc chọn: chốt bộ token (màu nhấn, thang xám, màu trạng thái, cỡ chữ) bằng tweakcn hoặc CSS variables, kiểm tương phản bằng WebAIM, rồi mới tô màu wireframe (tuần 4, cùng Next.js).

## Trang giới thiệu: phim anime (Lộc yêu cầu 01/01/2027)

Mở trang là một đoạn phim nét anime: đoàn tàu đỏ LO 101 chạy qua đồng lúa. Phim dựng sẵn bằng Blender rồi xuất thành video, vì bản 3D vẽ trực tiếp trong trình duyệt làm máy yếu bị giật khi cuộn.

- **Phim:** hai bản, ngang cho máy tính và dọc cho điện thoại. Ảnh tĩnh hiện trước; video chỉ tải khi được phép chuyển động và dừng khi cuộn qua.
- **Bảng màu** lấy từ khung phim: trời `#e9f3fb`, mực navy `#14233b`, tàu đỏ `#c8190f`, nút vàng `#f5b700`. Trang này luôn sáng, kể cả khi người xem chọn nền tối.
- **Nội dung:** ba chặng của một buổi học, kèm ảnh chụp app thật; sau đó là sáu khóa với số tuần và số bài, có test đối chiếu với tệp khóa học.
- **Chữ:** tiêu đề dùng Barlow Condensed, giống biển tên ga trong ứng dụng.

Trang đăng nhập, đăng ký, quên mật khẩu dùng lại ảnh đoàn tàu của phim. Phần "gỡ rối" bên dưới chỉ còn đúng cho màu trong ứng dụng; cảnh dây đã bỏ ngày 02/01/2027.

## Ý "gỡ rối" (Lộc chốt 26/12/2026)

Học code là gỡ rối: một dòng báo lỗi rối như cuộn dây, kéo thẳng ra thì thành bản đồ đường học. Người xem cuộn trang là tự tay gỡ.

| Cảnh | Hình ảnh | Nói điều gì |
|---|---|---|
| 1 | Bốn sợi dây in dòng báo lỗi, rối vào nhau | Cảm giác khi mới gặp lỗi |
| 2 | Dây được kéo thẳng | Lỗi đọc được, có thứ tự |
| 3 | Dây thành bản đồ tàu điện chia theo tuần | Lộ trình học (FR-03) |
| 4 | Phóng to một ga: hiện tượng, nguyên nhân gốc, cách sửa | Nhật ký lỗi (FR-04) |
| 5 | Dây đứt rồi nối lại | Hoàn tác 10 giây, khôi phục 30 ngày (FR-13) |

Bốn màu dây: hồng `#ff4f86`, chàm `#3a32e0`, hổ phách `#ffb21a`, ngọc `#14b39a`; nền `#dce8df`, mực `#17123a`.

Ranh giới giữa hai nơi:

- **Trang giới thiệu:** đủ bốn màu, nhiều chuyển động. Người bật giảm chuyển động vẫn đọc được hết nội dung.
- **Trong ứng dụng:** giữ nền yên tĩnh của hướng A vì dùng hằng ngày. Mỗi lộ trình mang một màu dây, tiến độ vẽ kiểu bản đồ tàu; màu dây không thay cho ba màu trạng thái và không phải dấu hiệu duy nhất để phân biệt.

Trang mẫu 3D (Lộc duyệt 26/12/2026) chốt thêm:

- **Dây 3D** dựng bằng three.js; máy không chạy được WebGL hoặc người bật giảm chuyển động thì thấy ảnh tĩnh, nội dung đủ như nhau.
- **Chuyển trang:** bốn sợi dây đi theo người xem từ trang giới thiệu sang đăng nhập, đăng ký; form dùng được ngay, không chờ chuyển động xong.
- **Màu nhấn trong ứng dụng:** chàm `#3a32e0`, nền tối dùng `#8f8aff`.
- **Đăng ký ba bước:** email, mã 6 số, rồi tên hiển thị + mật khẩu + nhập lại. Thanh độ mạnh có bốn mức Yếu, Tạm được, Khá, Mạnh; dòng dưới nói đúng phần còn thiếu; ô nhập lại chỉ ra ký tự đầu tiên bị lệch. Chỉ độ dài 8 ký tự là bắt buộc (BR-01), phần còn lại là gợi ý.

Còn phải làm khi dựng trang thật: bản tối, bản tiếng Anh, thử trên điện thoại thật, kiểm tương phản chữ đặt trên dây.
