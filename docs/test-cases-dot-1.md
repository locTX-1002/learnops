# Test case đợt 1 (MVP) – LearnOps

Phiên bản: 0.1 · Ngày: 16/12/2026 · Dựa trên: SRS v1.1 · Người viết: AI · Người review: Lộc · Trạng thái: **Nháp, chờ review**

Phạm vi: các FR thuộc đợt 1 (FR-01, 03, 14, 04, 05, 11, 12, 13). Bỏ phần đợt 2–3: TC-19 (lịch sử), kéo thả, TC-57 (trang thiết bị).
Tầng test: **U** unit · **I** integration (API + Postgres thật qua Testcontainers) · **E** end-to-end (Playwright).
Dữ liệu seed chung: tài khoản **A** `a@learnops.test` và **B** `b@learnops.test`, mật khẩu `Learn@2026x`, đã xác minh email.

Ký hiệu **⚠ Hỏi** = chỗ phải dừng lại hỏi vì SRS chưa nói. Tổng hợp ở cuối file.

## FR-01 Đăng ký và đăng nhập email/mật khẩu

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-01 | I+E | Email `new@learnops.test` chưa có | 1. Đăng ký với mật khẩu `Learn@2026x` 2. Mở link trong email 3. Đăng nhập | 1. Tài khoản "chưa xác minh", 1 email được gửi 2. Trạng thái "đã xác minh" 3. Vào được trang chính. **⚠ Hỏi H1** (link xác minh hết hạn sau bao lâu?) **⚠ Hỏi H2** (xác minh xong tự đăng nhập hay phải đăng nhập?) |
| TC-02 | I | Tài khoản chưa xác minh | Đăng nhập đúng mật khẩu | Từ chối, có nút "gửi lại email xác minh"; không tạo phiên |
| TC-03a | I | Tài khoản A | Từ IP 1 nhập sai mật khẩu 5 lần, lần 6 nhập đúng | Lần 6 bị từ chối, báo còn ~15 phút |
| TC-03b | I | Như TC-03a | Từ IP 2 đăng nhập đúng mật khẩu | Đăng nhập được |
| TC-03c | I | Như TC-03a, đã quá 15 phút | Từ IP 1 đăng nhập đúng | Đăng nhập được, bộ đếm về 0. **⚠ Hỏi H3** (đợt 1 chưa có quên mật khẩu (FR-10 đợt 2) mà AC lại dựa vào "đặt lại mật khẩu thì mở khóa") |
| TC-04 | I | Dịch vụ HIBP giả lập trả mật khẩu `Password123` đã lộ | Đăng ký với `Password123` | Từ chối, giải thích "mật khẩu đã xuất hiện trong dữ liệu bị lộ" |
| TC-04b | I | HIBP giả lập lỗi 500 | Đăng ký với mật khẩu bất kỳ hợp lệ | Vẫn cho đăng ký; có 1 dòng log cảnh báo |
| TC-05 | I | Email `new@learnops.test` chưa xác minh | Bấm gửi lại xác minh 4 lần trong 1 giờ | 3 lần đầu gửi email; lần 4 không gửi nhưng vẫn hiện thông báo trung tính như 3 lần trước |
| TC-05b | I | — | 11 yêu cầu gửi email từ cùng IP với 11 email khác nhau trong 1 giờ | Yêu cầu thứ 11 không gửi, thông báo trung tính |
| TC-05c | U | — | Đăng ký `A@LearnOps.Test` khi đã có `a@learnops.test` | Báo email đã dùng (BR-02 không phân biệt hoa thường). **⚠ Hỏi H4** (báo "email đã dùng" khi đăng ký có làm lộ email tồn tại không, trong khi FR-10 cố giấu?) |

## FR-03 Lộ trình, tiến độ, dashboard

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-11 | I | Đăng nhập A | Tạo lộ trình "Fullstack" gồm 2 tuần, mỗi tuần 2 mục | Lưu; B gọi API lấy lộ trình bằng id → 404. **⚠ Hỏi H5** (mục học có những trường gì ngoài tên: mô tả, link tài liệu, hạn?) |
| TC-12 | U+I | Lộ trình 4 mục, 0 xong | Đánh dấu 1 mục "xong", 1 mục "đang làm" | Tuần chứa mục xong: 50% (nếu tuần có 2 mục); lộ trình 25%; mục "đang làm" không cộng |
| TC-13 | E | Lộ trình có tuần 3 rỗng, A có 2 lỗi trong 7 ngày và 1 lỗi 8 ngày trước | Mở dashboard | Tuần 3 ghi "chưa có mục"; phần trăm lộ trình không đổi vì tuần rỗng; số lỗi 7 ngày = 2 |
| TC-14 | I | Mục M có 2 ghi chú và 1 lỗi gắn vào | Xóa M | Hộp thoại báo "2 ghi chú, 1 lỗi sẽ bị gỡ liên kết"; sau xóa: M trong thùng rác, ghi chú và lỗi còn, không còn gắn M |

## FR-14 Sửa lộ trình (phần đợt 1)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-15 | I | Lộ trình 4 mục, mục M1 "xong" | Chuyển M1 sang tuần 2, đổi tên M1, thêm mục M5 | M1 vẫn "xong"; lộ trình 1/5 = 20% |
| TC-16 | I | Tuần 1, 2, 3 (tuần 3 tên "Docker") | Xóa tuần 2 (chuyển mục sang tuần 1) | Còn tuần 1, tuần 2 "Docker"; tên giữ, số đánh lại |
| TC-17 | E | Lộ trình 2 tuần | Chỉ dùng bàn phím: Tab tới mục, mở menu "Chuyển sang tuần…", chọn tuần 2; dùng nút lên/xuống đổi thứ tự | Mục sang tuần 2 đúng vị trí; trình đọc màn hình đọc được tên nút (axe không báo lỗi) |
| TC-18a | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "chuyển sang tuần trước" | Tuần 2 trong thùng rác; 3 mục nằm cuối tuần 1 |
| TC-18b | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "vào thùng rác cùng tuần"; rồi khôi phục tuần 2 | Khôi phục cả tuần lẫn 3 mục. **⚠ Hỏi H6** (khôi phục riêng 1 mục khi tuần của nó còn trong thùng rác thì mục về đâu?) |
| TC-20 | I | A mở lộ trình ở tab 1 và tab 2 (cùng phiên bản) | Tab 1 đổi tên tuần, lưu; tab 2 đổi tên mục, lưu | Tab 1 thành công; tab 2 nhận 409, báo "lộ trình vừa thay đổi ở nơi khác", dữ liệu tab 1 không bị ghi đè. **⚠ Hỏi H7** (kiểm phiên bản theo cả lộ trình hay theo từng tuần/mục? Theo cả lộ trình thì sửa 2 mục khác nhau cũng xung đột) |

## FR-04 Nhật ký lỗi

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-21 | I | Đăng nhập A | 1. Tạo lỗi thiếu "hiện tượng" 2. Tạo lỗi đủ trường, tag `cors`, `nextjs` | 1. 400, báo trường bắt buộc 2. Lưu. **⚠ Hỏi H8** (tag nhập tự do hay chọn từ danh sách? giới hạn số tag, độ dài?) |
| TC-22 | I | A có 3 lỗi tag `cors` (1 trong thùng rác); B có 1 lỗi tag `cors` | A lọc tag `cors` và tìm từ khóa "CORS" | Trả đúng 2 lỗi của A |
| TC-23 | I | Như TC-20 nhưng với 1 bản ghi lỗi | Hai tab cùng sửa | Tab sau nhận 409, không ghi đè |

## FR-05 Ghi chú

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-24 | U+E | — | Gõ `<img src=x onerror=alert(1)>` và `<script>alert(1)</script>` vào ghi chú | Xem trước không chạy script, không hiện hộp thoại; markdown thường (tiêu đề, bảng, code) vẫn hiển thị |
| TC-25 | I | — | Lưu ghi chú có `<script>` rồi mở lại | Nội dung gốc trả về y nguyên từng byte (lọc chỉ ở lúc hiển thị) |
| TC-26a | E | Đang soạn | Gõ, dừng 2 giây | Hiện "Đã lưu"; API nhận đúng 1 lần lưu cho lượt dừng đó |
| TC-26b | E | Có thay đổi chưa lưu (mạng tắt) | Đóng tab | Trình duyệt hiện cảnh báo rời trang. **⚠ Hỏi H9** (mất mạng khi tự lưu thì báo gì, có giữ nháp ở trình duyệt để lưu lại sau không?) |
| TC-27 | E | Ghi chú mở ở tab 1 và tab 2 | Tab 1 sửa, tự lưu; tab 2 sửa đoạn khác, tự lưu | Tab 2 không ghi đè; hiện bản máy chủ và bản đang soạn cạnh nhau; chữ đang soạn không mất. **⚠ Hỏi H10** (sau khi chép xong, người dùng bấm gì để "chọn bản này" và lưu?) |
| TC-28 | I | A có 3 ghi chú chứa "docker" (1 trong thùng rác), B có 1 | A tìm "docker" | Trả 2 ghi chú của A; tìm có dấu/không dấu? **⚠ Hỏi H11** (tìm "ghi chu" có ra "ghi chú" không — full-text Postgres mặc định không bỏ dấu tiếng Việt) |

## FR-11 Ngôn ngữ giao diện

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-51 | E | Trình duyệt `vi-VN`, chưa có cookie; trình duyệt khác `fr-FR` | Mở app | `vi-VN` → tiếng Việt; `fr-FR` → tiếng Anh |
| TC-52 | E | Đang soạn ghi chú dở | Đổi ngôn ngữ ở thanh đầu trang | Giao diện đổi, ngày giờ đổi định dạng, chữ đang soạn còn nguyên |
| TC-53 | E | A chọn English ở máy 1 | Đăng nhập A ở trình duyệt mới (cookie trống, trình duyệt `vi-VN`) | Giao diện tiếng Anh sau khi đăng nhập |
| TC-54 | U | File `en.json` thiếu khóa `menu.trash` | Hiển thị menu ở tiếng Anh | Hiện chuỗi tiếng Việt của khóa đó; CI báo thiếu khóa |

## FR-12 Phiên đăng nhập (phần đợt 1)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-55 | E | Đăng nhập A | Trong console trình duyệt: `document.cookie`, xem localStorage/sessionStorage | Không thấy token nào; cookie phiên có `__Host-`, HttpOnly, Secure, SameSite=Lax |
| TC-56 | I | Đăng nhập A, giữ lại cookie | Bấm "Đăng xuất", rồi gửi lại request bằng cookie cũ | Request bị từ chối 401; phiên đánh dấu thu hồi trong DB |
| TC-58 | I | BFF có refresh token R1 | Làm mới → nhận R2; dùng lại R1 | Thu hồi cả chuỗi (R2 cũng hết hiệu lực); gửi 1 email cảnh báo |
| TC-59 | I | Giả lập đồng hồ | a) Phiên không dùng 7 ngày 1 phút b) Dùng liên tục, đến ngày 30 + 1 phút | Cả hai bắt đăng nhập lại |
| TC-60 | I | Đăng nhập 11 phút trước | Gọi API đổi mật khẩu (hoặc xóa tài khoản ở đợt 2) | Trả yêu cầu xác thực lại; làm xong thì thao tác được. **⚠ Hỏi H12** (đợt 1 chưa có thao tác nhạy cảm nào ngoài đổi mật khẩu — FR-10 lại ở đợt 2) |

## FR-13 Thùng rác

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-61 | E | Ghi chú N | Xóa N, bấm "Hoàn tác" trong 10 giây | N trở lại danh sách; nhật ký hoạt động có 2 dòng: xóa, khôi phục |
| TC-62 | I | Lộ trình L có 2 tuần, 4 mục; mục M gắn 1 ghi chú | Xóa L, rồi khôi phục L | L, 2 tuần, 4 mục trở lại; ghi chú vẫn không gắn lại M |
| TC-63 | I | Ghi chú có 1 ảnh trong kho file (đợt 1 chưa có nhập file) | Xóa vĩnh viễn ghi chú | Bản ghi và file biến mất. **⚠ Hỏi H13** (đợt 1 chưa có FR-06 nên chưa có file đính kèm; TC này dời sang đợt 2?) |
| TC-64 | I | 3 mục trong thùng rác: 29 ngày, 30 ngày 1 phút, 31 ngày | Chạy job 2 lần liên tiếp | Lần 1 xóa cứng 2 mục quá hạn; lần 2 không lỗi, không xóa thêm |
| TC-65 | I | Ghi chú N trong thùng rác | Gọi GET theo id, danh sách, tìm kiếm, dashboard | Không endpoint nào trả N (trừ API thùng rác) |
| TC-65b | I | A xóa ghi chú tên "Docker", tạo ghi chú mới tên "Docker" | Lưu | Thành công (unique chỉ áp bản ghi chưa xóa). **⚠ Hỏi H14** (tên ghi chú/lộ trình có cần unique không? SRS nhắc partial index nhưng chưa nói trường nào unique) |

## Câu hỏi nảy ra khi viết test (lỗ hổng SRS)

| Mã | FR | Câu hỏi | Mức |
|---|---|---|---|
| H3 | FR-01/10 | Đợt 1 có đăng nhập mật khẩu nhưng **chưa có quên mật khẩu**: quên là mất tài khoản; AC mở khóa cũng dựa vào FR-10 | **Nặng** |
| H12 | FR-12/10 | Xác thực lại bảo vệ đổi mật khẩu, nhưng đổi mật khẩu ở đợt 2 | Liên quan H3 |
| H7 | FR-14 | Phạm vi kiểm phiên bản: cả lộ trình hay từng tuần/mục | Trung bình |
| H11 | FR-05 | Tìm kiếm tiếng Việt có bỏ dấu không | Trung bình |
| H1, H2 | FR-01 | Link xác minh hết hạn bao lâu; xác minh xong có tự đăng nhập | Trung bình |
| H4 | FR-01 | Đăng ký báo "email đã dùng" làm lộ email, ngược tinh thần FR-10 | Trung bình |
| H5 | FR-03 | Mục học có những trường gì | Trung bình (cần cho ERD) |
| H8 | FR-04 | Tag: tự do hay danh sách, giới hạn | Nhẹ (cần cho ERD) |
| H14 | FR-13 | Trường nào unique | Nhẹ (cần cho ERD) |
| H6 | FR-13/14 | Khôi phục mục khi tuần còn trong thùng rác | Nhẹ |
| H9, H10 | FR-05 | Mất mạng khi tự lưu; thao tác chọn bản khi xung đột | Nhẹ |
| H13 | FR-13 | TC-63 cần file đính kèm (đợt 2) | Nhẹ, dời TC |
