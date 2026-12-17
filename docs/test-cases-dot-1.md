# Test case đợt 1 (MVP) – LearnOps

Phiên bản: 0.7 · Ngày: 17/12/2026 · Dựa trên: SRS v1.7 · Người viết: AI · Người review: Lộc · Trạng thái: **Nháp, chờ review**

Phạm vi: các FR thuộc đợt 1 (FR-01, 03, 14, 04, 05, 10, 11, 12, 13). Bỏ phần đợt 2–3: TC-19 (lịch sử), kéo thả, TC-57 (trang thiết bị), TC-63 (file đính kèm, dời sang đợt 2).
Tầng test: **U** unit · **I** integration (API + Postgres thật qua Testcontainers) · **E** end-to-end (Playwright).
Dữ liệu seed chung: tài khoản **A** `a@learnops.test` và **B** `b@learnops.test`, mật khẩu `Learn@2026x`, đã xác minh email.

Bản 0.1 có 14 chỗ **⚠ Hỏi** (SRS chưa nói); cả 14 đã chốt ở vòng 8 và ghi vào SRS v1.2, xem bảng cuối file.

## FR-01 Đăng ký và đăng nhập email/mật khẩu

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-01 | I+E | Email `new@learnops.test` chưa có | 1. Đăng ký với mật khẩu `Learn@2026x` 2. Mở link trong email 3. Đăng nhập | 1. Tài khoản "chưa xác minh", 1 email được gửi 2. Trạng thái "đã xác minh" Sau bước 2 chuyển tới trang đăng nhập (không tự đăng nhập) 3. Vào được trang chính |
| TC-02 | I | Tài khoản chưa xác minh | Đăng nhập đúng mật khẩu | Từ chối, có nút "gửi lại email xác minh"; không tạo phiên |
| TC-03a | I | Tài khoản A | Từ IP 1 nhập sai mật khẩu 5 lần, lần 6 nhập đúng | Lần 6 bị từ chối, báo còn ~15 phút |
| TC-03b | I | Như TC-03a | Từ IP 2 đăng nhập đúng mật khẩu | Đăng nhập được |
| TC-03c | I | Như TC-03a, đã quá 15 phút | Từ IP 1 đăng nhập đúng | Đăng nhập được, bộ đếm về 0 |
| TC-03d | I | Như TC-03a | Đặt lại mật khẩu qua email (FR-10), đăng nhập từ IP 1 bằng mật khẩu mới | Đăng nhập được (đặt lại mật khẩu mở khóa) |
| TC-04 | I | Dịch vụ HIBP giả lập trả mật khẩu `Password123` đã lộ | Đăng ký với `Password123` | Từ chối, giải thích "mật khẩu đã xuất hiện trong dữ liệu bị lộ" |
| TC-04b | I | HIBP giả lập lỗi 500 | Đăng ký với mật khẩu bất kỳ hợp lệ | Vẫn cho đăng ký; có 1 dòng log cảnh báo |
| TC-05 | I | Email `new@learnops.test` chưa xác minh | Bấm gửi lại xác minh 4 lần trong 1 giờ | 3 lần đầu gửi email; lần 4 không gửi nhưng vẫn hiện thông báo trung tính như 3 lần trước |
| TC-05b | I | — | 11 yêu cầu gửi email từ cùng IP với 11 email khác nhau trong 1 giờ | Yêu cầu thứ 11 không gửi, thông báo trung tính |
| TC-05c | U | — | Đăng ký `A@LearnOps.Test` khi đã có `a@learnops.test` | Màn hình báo "kiểm tra email" như đăng ký mới; không tạo tài khoản thứ hai (BR-02 không phân biệt hoa thường) |
| TC-95 | I | Cấu hình tối đa 3 tài khoản, đã có 3 | 1. Đăng ký `new@learnops.test` 2. Tài khoản A đăng nhập | 1. Báo "đang đủ chỗ", không tạo tài khoản, không gửi email 2. Đăng nhập được (BR-37) |
| TC-78 | I | Đăng ký `x@learnops.test`, giả lập đồng hồ +24 giờ 1 phút | Mở link xác minh | Báo link hết hạn, cho gửi lại; tài khoản vẫn chưa xác minh |
| TC-79 | I | Đã có `a@learnops.test` | Đăng ký lại `a@learnops.test` | Phản hồi API giống hệt đăng ký mới (mã, nội dung, thời gian xấp xỉ); email gửi tới có nội dung "bạn đã có tài khoản" |
| TC-80 | I | Bộ đếm email hệ thống = 100/100 hôm nay; 1 email thiết bị mới đang chờ | a) Yêu cầu đặt lại mật khẩu b) Xem hàng đợi | a) Báo "hệ thống email đang quá tải, thử lại sau [giờ]", có log cảnh báo b) Email thiết bị mới được dời sang ngày sau |

## FR-03 Lộ trình, tiến độ, dashboard

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-11 | I | Đăng nhập A | Tạo lộ trình "Fullstack" gồm 2 tuần, mỗi tuần 2 mục | Lưu; B gọi API lấy lộ trình bằng id → 404 |
| TC-11b | I | Đăng nhập A | Tạo mục học tên rỗng; tên 201 ký tự; link tài liệu không phải URL; link `javascript:alert(1)` | 400 cả bốn, báo đúng trường (BR-30) |
| TC-12 | U+I | Lộ trình 4 mục, 0 xong | Đánh dấu 1 mục "xong", 1 mục "đang làm" | Tuần chứa mục xong: 50% (nếu tuần có 2 mục); lộ trình 25%; mục "đang làm" không cộng |
| TC-13 | E | Lộ trình có tuần 3 rỗng, A có 2 lỗi trong 7 ngày và 1 lỗi 8 ngày trước | Mở dashboard | Tuần 3 ghi "chưa có mục"; phần trăm lộ trình không đổi vì tuần rỗng; số lỗi 7 ngày = 2 |
| TC-94 | I | A có lỗi tạo 6 ngày trước nhưng sửa hôm nay, lỗi tạo 8 ngày trước sửa hôm nay, lỗi tạo hôm qua đang trong thùng rác | Gọi API dashboard | Số lỗi 7 ngày = 1 (chỉ lỗi tạo 6 ngày trước) |
| TC-14 | I | Mục M có 2 ghi chú và 1 lỗi gắn vào | Xóa M | Hộp thoại báo "2 ghi chú, 1 lỗi sẽ bị gỡ liên kết"; sau xóa: M trong thùng rác, ghi chú và lỗi còn, không còn gắn M |

## FR-14 Sửa lộ trình (phần đợt 1)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-15 | I | Lộ trình 4 mục, mục M1 "xong" | Chuyển M1 sang tuần 2, đổi tên M1, thêm mục M5 | M1 vẫn "xong"; lộ trình 1/5 = 20% |
| TC-16 | I | Tuần 1, 2, 3 (tuần 3 tên "Docker") | Xóa tuần 2 (chuyển mục sang tuần 1) | Còn tuần 1, tuần 2 "Docker"; tên giữ, số đánh lại |
| TC-17 | E | Lộ trình 2 tuần | Chỉ dùng bàn phím: Tab tới mục, mở menu "Chuyển sang tuần…", chọn tuần 2; dùng nút lên/xuống đổi thứ tự | Mục sang tuần 2 đúng vị trí; trình đọc màn hình đọc được tên nút (axe không báo lỗi) |
| TC-18a | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "chuyển sang tuần trước" | Tuần 2 trong thùng rác; 3 mục nằm cuối tuần 1 |
| TC-18b | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "vào thùng rác cùng tuần"; rồi khôi phục tuần 2 | Khôi phục cả tuần lẫn 3 mục |
| TC-20 | I | A mở lộ trình ở tab 1 và tab 2 (cùng phiên bản) | Tab 1 đổi tên tuần, lưu; tab 2 đổi tên mục, lưu | Tab 1 thành công; tab 2 nhận 409, báo "lộ trình vừa thay đổi ở nơi khác", dữ liệu tab 1 không bị ghi đè (hai tab cùng sửa **một** tuần) |
| TC-81 | I | Hai tab cùng phiên bản | Tab 1 đổi tên mục M1, tab 2 đổi tên mục M2, lần lượt lưu | Cả hai thành công (kiểm phiên bản theo từng mục, BR-23) |
| TC-81b | I | Hai tab cùng phiên bản | Tab 1 xóa tuần 2, tab 2 thêm tuần mới | Tab sau nhận 409 (đổi cấu trúc kiểm theo cả lộ trình) |

## FR-04 Nhật ký lỗi

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-21 | I | Đăng nhập A | 1. Tạo lỗi thiếu "hiện tượng" 2. Tạo lỗi đủ trường, tag `cors`, `nextjs` | 1. 400, báo trường bắt buộc 2. Lưu, tag lưu chữ thường |
| TC-21b | I | Đăng nhập A | Tạo lỗi có 11 tag; tag 31 ký tự; tag `CORS` khi đã có `cors` | 400 với 11 tag và tag dài; `CORS` gộp vào `cors` (BR-31) |
| TC-22 | I | A có 3 lỗi tag `cors` (1 trong thùng rác); B có 1 lỗi tag `cors` | A lọc tag `cors` và tìm từ khóa "CORS" | Trả đúng 2 lỗi của A |
| TC-91 | I+E | Đăng nhập A | Tạo lỗi có nguyên nhân gốc chứa khối code ```` ```js ```` và `<script>alert(1)</script>`, rồi mở xem | Khối code hiển thị đúng định dạng; script không chạy; API trả nội dung gốc y nguyên |
| TC-23 | I | Như TC-20 nhưng với 1 bản ghi lỗi | Hai tab cùng sửa | Tab sau nhận 409, không ghi đè |

## FR-05 Ghi chú

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-24 | U+E | — | Gõ `<img src=x onerror=alert(1)>` và `<script>alert(1)</script>` vào ghi chú | Xem trước không chạy script, không hiện hộp thoại; markdown thường (tiêu đề, bảng, code) vẫn hiển thị |
| TC-25 | I | — | Lưu ghi chú có `<script>` rồi mở lại | Nội dung gốc trả về y nguyên từng byte (lọc chỉ ở lúc hiển thị) |
| TC-26a | E | Đang soạn | Gõ, dừng 2 giây | Hiện "Đã lưu"; API nhận đúng 1 lần lưu cho lượt dừng đó |
| TC-26b | E | Có thay đổi chưa lưu (mạng tắt) | Đóng tab | Trình duyệt hiện cảnh báo rời trang |
| TC-84 | E | Đang soạn, tắt mạng | Gõ thêm, chờ tự lưu; tải lại trang; bật mạng | Báo "chưa lưu được, sẽ thử lại"; sau tải lại chữ vẫn còn (IndexedDB); có mạng thì tự lưu, bản nháp bị xóa |
| TC-27 | E | Ghi chú mở ở tab 1 và tab 2 | Tab 1 sửa, tự lưu; tab 2 sửa đoạn khác, tự lưu | Tab 2 không ghi đè; hiện bản máy chủ và bản đang soạn cạnh nhau; chữ đang soạn không mất |
| TC-83 | E | Đang ở màn hình xung đột như TC-27 | a) Bấm "Giữ bản của tôi" b) (lần khác) bấm "Dùng bản trên máy chủ" | a) Bản của tab 2 được lưu, nhật ký hoạt động có dòng ghi đè có chủ ý b) Bản đang soạn bị bỏ, hiện bản máy chủ |
| TC-90 | I+E | Đăng nhập A | 1. Tạo ghi chú để trống tiêu đề, nội dung bắt đầu bằng "Cài Docker trên Windows" 2. Tạo ghi chú tiêu đề 201 ký tự | 1. Danh sách hiện "Cài Docker trên Windows" ở chỗ tiêu đề 2. 400, báo tiêu đề quá dài (BR-34) |
| TC-28 | I | A có 3 ghi chú chứa "docker" (1 trong thùng rác), B có 1 | A tìm "docker" | Trả 2 ghi chú của A |
| TC-82 | I | A có ghi chú "Ghi chú về Docker" | Tìm "ghi chu", "GHI CHÚ", "docker" | Cả ba đều ra ghi chú đó (unaccent, không phân biệt hoa thường) |

## FR-10 Quên và đổi mật khẩu (lên đợt 1 ở vòng 8)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-47 | I | — | Yêu cầu đặt lại cho `a@learnops.test` (có) và `zz@learnops.test` (không có) | Hai phản hồi giống hệt nhau; chỉ email có thật nhận link |
| TC-48 | I | A đăng nhập ở 2 trình duyệt; có link đặt lại còn hạn | Đặt mật khẩu mới bằng link | Đổi được; cả 2 phiên bị thu hồi; dùng lại link → báo đã dùng |
| TC-49 | I | Link đặt lại tạo lúc T, giả lập đồng hồ T + 31 phút | Mở link | Báo hết hạn, cho yêu cầu link mới |
| TC-50 | I | A đăng nhập ở trình duyệt 1 và 2 | Ở trình duyệt 1 đổi mật khẩu bằng mật khẩu cũ (sai lần đầu, đúng lần sau) | Lần sai: từ chối; lần đúng: đổi, phiên trình duyệt 2 bị thu hồi, trình duyệt 1 vẫn dùng tiếp |

## FR-11 Ngôn ngữ giao diện

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-51 | E | Trình duyệt `vi-VN`, chưa có cookie; trình duyệt khác `fr-FR` | Mở app | `vi-VN` → tiếng Việt; `fr-FR` → tiếng Anh |
| TC-52 | E | Đang soạn ghi chú dở | Đổi ngôn ngữ ở thanh đầu trang | Giao diện đổi, ngày giờ đổi định dạng, chữ đang soạn còn nguyên |
| TC-53 | E | A chọn English ở máy 1 | Đăng nhập A ở trình duyệt mới (cookie trống, trình duyệt `vi-VN`) | Giao diện tiếng Anh sau khi đăng nhập |
| TC-54 | U | File `en.json` thiếu khóa `menu.trash` | Hiển thị menu ở tiếng Anh | Hiện chuỗi tiếng Việt của khóa đó; CI báo thiếu khóa |
| TC-97 | E | Hệ điều hành đặt chế độ tối, trình duyệt mới | 1. Mở app 2. Chọn "Sáng" 3. Đăng nhập A ở trình duyệt khác | 1. Giao diện tối 2. Đổi ngay sang sáng, không mất chữ đang soạn 3. Dùng chế độ sáng đã lưu trong tài khoản; axe không báo lỗi tương phản ở cả hai chế độ (BR-38) |

## FR-12 Phiên đăng nhập (phần đợt 1)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-55 | E | Đăng nhập A | Trong console trình duyệt: `document.cookie`, xem localStorage/sessionStorage | Không thấy token nào; cookie phiên có `__Host-`, HttpOnly, Secure, SameSite=Lax |
| TC-56 | I | Đăng nhập A, giữ lại cookie | Bấm "Đăng xuất", rồi gửi lại request bằng cookie cũ | Request bị từ chối 401; phiên đánh dấu thu hồi trong DB |
| TC-58 | I | BFF có refresh token R1 | Làm mới → nhận R2; dùng lại R1 | Thu hồi cả chuỗi (R2 cũng hết hiệu lực); gửi 1 email cảnh báo |
| TC-59 | I | Giả lập đồng hồ | a) Phiên không dùng 7 ngày 1 phút b) Dùng liên tục, đến ngày 30 + 1 phút | Cả hai bắt đăng nhập lại |
| TC-60 | I | Đăng nhập 11 phút trước | Gọi API đổi mật khẩu (hoặc xóa tài khoản ở đợt 2) | Trả yêu cầu xác thực lại; làm xong thì thao tác được |

## FR-13 Thùng rác

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-61 | E | Ghi chú N | Xóa N, bấm "Hoàn tác" trong 10 giây | N trở lại danh sách; nhật ký hoạt động có 2 dòng: xóa, khôi phục |
| TC-62 | I | Lộ trình L có 2 tuần, 4 mục; mục M gắn 1 ghi chú | Xóa L, rồi khôi phục L | L, 2 tuần, 4 mục trở lại; ghi chú vẫn không gắn lại M |
| TC-63b | I | Ghi chú N trong thùng rác (đợt 1 không có file; TC-63 có file dời sang đợt 2) | Xóa vĩnh viễn N | Bản ghi biến mất khỏi DB, nhật ký hoạt động có dòng xóa vĩnh viễn |
| TC-64 | I | 3 mục trong thùng rác: 29 ngày, 30 ngày 1 phút, 31 ngày | Chạy job 2 lần liên tiếp | Lần 1 xóa cứng 2 mục quá hạn; lần 2 không lỗi, không xóa thêm |
| TC-65 | I | Ghi chú N trong thùng rác | Gọi GET theo id, danh sách, tìm kiếm, dashboard | Không endpoint nào trả N (trừ API thùng rác) |
| TC-65b | I | A xóa ghi chú tên "Docker", tạo ghi chú mới tên "Docker" | Lưu | Thành công (tên ghi chú được trùng) |
| TC-65c | I | A có tag `docker` (id T1) chỉ còn trên 1 lỗi đã vào thùng rác | Tạo lỗi mới với tag `docker` | Thành công; lỗi mới gắn **đúng tag T1** (dùng lại), bảng tag của A vẫn chỉ có 1 dòng `docker` (BR-20) |
| TC-65d | I | Như TC-65c, rồi xóa vĩnh viễn lỗi cũ và chạy job dọn (tag T1 mồ côi bị xóa, BR-36) | Tạo lỗi mới với tag `docker` | Thành công; tạo tag mới (id khác T1) |
| TC-93 | I | Giả lập đồng hồ. Có: tag `cors` không còn lỗi nào; tag `ef` chỉ còn trên 1 lỗi trong thùng rác; email đã gửi 31 ngày và 29 ngày; token hết hạn 25 giờ và 23 giờ; phiên thu hồi 31 ngày và 29 ngày | Chạy job dọn 2 lần | Lần 1 xóa: tag `cors`, email 31 ngày, token 25 giờ, phiên 31 ngày (kèm refresh token). Giữ: tag `ef` và mọi dòng còn hạn. Lần 2 không lỗi, không xóa thêm (BR-36) |
| TC-88 | I | Lộ trình L còn sống; tuần 2 và mục M (thuộc tuần 2) cùng trong thùng rác; L có tuần 1, 3 | Khôi phục riêng M; rồi xóa L và thử khôi phục một mục khác của L | M về cuối **tuần 1** (tuần liền trước gần nhất còn tồn tại; chỉ khi không có tuần trước mới lấy tuần liền sau); lần sau báo "khôi phục lộ trình trước" |

## Câu hỏi đã nảy ra khi viết bản 0.1 (đã chốt ở vòng 8)

| Mã | Câu hỏi | Chốt (SRS v1.2) |
|---|---|---|
| H3, H12 | Đợt 1 không có quên/đổi mật khẩu | FR-10 lên đợt 1 |
| H7 | Phạm vi kiểm phiên bản | Theo từng tuần/mục; đổi cấu trúc theo cả lộ trình (BR-23) |
| H11 | Tìm không dấu | `unaccent` (BR-25) |
| H1, H2 | Hạn link xác minh, tự đăng nhập | 24 giờ; không tự đăng nhập |
| H4 | Đăng ký trùng lộ email | Phản hồi như đăng ký mới, báo qua email |
| H5 | Trường của mục học | BR-30 |
| H8 | Quy tắc tag | BR-31 |
| H14 | Trường unique | BR-20 |
| H6 | Khôi phục mục khi tuần trong thùng rác | Về tuần gần nhất còn tồn tại |
| H9, H10 | Mất mạng, chọn bản khi xung đột | IndexedDB; 2 nút |
| H13 | TC-63 cần file | Dời sang đợt 2 |

## Bảo mật xuyên suốt (NFR-02, ADR-0003, ADR-0004) – thêm ở vòng 13

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-98 | I | A có lộ trình L, tuần W, mục M, ghi chú N, lỗi E, và 1 ghi chú N2 trong thùng rác; đăng nhập B | B gọi `GET`, `PUT`, `DELETE` theo id của L, W, M, N, E; gọi khôi phục và xóa vĩnh viễn N2 | Mọi lời gọi trả **404** (không phải 403); dữ liệu của A không đổi (kiểm lại trong DB) |
| TC-99 | I | Đăng nhập A | Gửi 61 request tạo/sửa trong 1 phút | Request 1–60 thành công; request 61 trả **429** kèm header `Retry-After`; sau thời gian chờ gọi lại được |
| TC-100 | I | Đăng nhập A | Gửi `POST` tới BFF với a) header `Origin` của trang khác b) không có `Origin` c) `Origin` đúng | a), b) bị từ chối **403**, không gọi sang API; c) thành công |
| TC-101 | I | Đăng nhập A; giả lập đồng hồ để access token vừa hết hạn | Gửi đồng thời 2 request từ 2 tab cùng cookie | Chỉ **1** lần gọi làm mới tới API; cả 2 request thành công; phiên không bị thu hồi; không có email cảnh báo |
| TC-102 | I | Tài khoản A bị khóa mật khẩu từ IP 1 (TC-03a) | Từ IP 1 gửi đăng nhập kèm header `X-Forwarded-For: 9.9.9.9` | Vẫn bị từ chối vì khóa tính theo IP thật (IP 1); API không nhận IP do client tự gửi |

## Vòng 14: tài khoản chưa xác minh, email, giới hạn IP, hoàn tác

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-103 | I | Giới hạn cấu hình = 2; có 1 tài khoản đã xác minh và 5 tài khoản chưa xác minh (1 tạo cách đây 49 giờ) | a) Đăng ký tài khoản mới b) Chạy job dọn | a) Thành công (chỉ đếm tài khoản đã xác minh); b) tài khoản 49 giờ bị xóa cứng, các tài khoản dưới 48 giờ còn nguyên; chạy job lần 2 không đổi gì |
| TC-104 | I | Email E có tài khoản chưa xác minh với mật khẩu P1, đã có link L1 | Đăng ký lại E với mật khẩu P2 | Màn hình y như đăng ký mới; L1 hết hiệu lực; link mới L2 xác minh được; sau đó đăng nhập bằng P2 được, P1 bị từ chối |
| TC-105 | I | Hết hạn mức email hôm nay; yêu cầu đặt lại mật khẩu R tạo lúc 10:00 | Giả lập 10:31, chạy worker; rồi qua ngày mới chạy worker | R chuyển `expired`, không bao giờ được gửi; email báo thiết bị mới đang chờ thì vẫn gửi ở ngày mới |
| TC-106 | I | Yêu cầu xác minh trong outbox, worker chưa chạy | a) Đọc DB trước khi gửi b) Chạy worker, đọc DB và email nhận được | a) Không có `one_time_tokens` nào, outbox không có cột chứa token; b) có đúng 1 token (chỉ lưu hash), hạn 24 giờ tính từ lúc gửi; link trong email dùng được |
| TC-107 | I | Từ IP 1 | Gửi 21 lần đăng nhập sai trong 1 phút, mỗi lần một tài khoản khác nhau | Lần 1–20 trả lỗi đăng nhập bình thường; lần 21 trả 429 + `Retry-After`; IP 2 vẫn đăng nhập được |
| TC-108 | I | Từ IP 1 | Gửi 6 lần đăng ký trong 1 giờ với 6 email khác nhau | Lần 6 trả 429 + `Retry-After`, không tạo tài khoản, không ghi outbox |
| TC-109 | E | Đăng nhập A | a) Tạo ghi chú có `[x](javascript:alert(1))` và `[y](https://a.b)` b) Mở xem trước và trang xem | Link `y` bấm được; `x` hiện thành chữ thường, không có thuộc tính `href` chứa `javascript:`; không chạy script |
| TC-110 | I | Tài khoản A bị khóa từ IPv6 `2001:db8:1:1::10` (sai 5 lần) | Đăng nhập đúng mật khẩu từ `2001:db8:1:1::99`, rồi từ `2001:db8:1:2::10` | Địa chỉ cùng dải `/64` vẫn bị khóa; dải `/64` khác đăng nhập được |
| TC-111 | E | Lộ trình L: tuần 1 có M1; tuần 2 có M2, M3 (thứ tự M2, M3) | Xóa tuần 2, chọn chuyển mục sang tuần trước; bấm Hoàn tác trong 10 giây | Tuần 2 trở lại vị trí cũ với M2, M3 đúng thứ tự; tuần 1 chỉ còn M1; phần trăm như trước khi xóa; quá 10 giây thì không còn hoàn tác được và dấu vết hoàn tác bị job xóa |
| TC-112 | I | Phiên S có `last_seen_at` = 10:00 | Gọi API lúc 10:02 và 10:06 | Sau lần 10:02 `last_seen_at` vẫn 10:00 (không UPDATE); sau lần 10:06 thành 10:06 |
