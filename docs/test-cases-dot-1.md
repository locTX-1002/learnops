# Test case đợt 1 (MVP) – LearnOps

Phiên bản: 0.27 · Ngày: 29/12/2026 · Dựa trên: SRS v1.31 · Người duyệt: Lộc · Trạng thái: v0.14 đã duyệt (Lộc, 21/12/2026); vòng 24 (TC-168 đến TC-177, sửa TC-11b, TC-20, TC-98, TC-165) theo 3 quyết định 25/12/2026, chờ Lộc xem; vòng 25 (TC-178 đến TC-202, sửa TC-165) theo các spec còn lại và 12 quyết định 26/12/2026, chờ Lộc xem; vòng 26 (sửa TC-93, TC-144) theo quyết định giữ email 32 ngày; vòng 27 (TC-203 job báo lỗi; TC-204, TC-205 tên hiển thị; sửa TC-01), chờ Lộc xem; vòng 28 (TC-206 đến TC-209 cảnh báo vận hành), chờ Lộc xem; vòng 32 (TC-212 đến TC-224 bài tập về nhà), chờ Lộc xem; vòng 37 (TC-241, TC-242 giới hạn theo IP cho làm mới phiên và quên mật khẩu), Lộc đồng ý giữ hai số 29/12/2026; vòng 38 (TC-243 đến TC-248 thẻ Hôm nay và mục tiêu ngày), chờ Lộc xem

Phạm vi: các FR thuộc đợt 1 (FR-01, 03, 14, 16, 17, 18, 04, 05, 10, 11, 12, 13); riêng mục "Phi chức năng" viết sẵn vài TC đợt 2, có ghi "(Đợt 2)". Bỏ phần đợt 2–3: TC-19 (lịch sử), kéo thả, TC-57 (trang thiết bị), TC-89 (email báo thiết bị mới), TC-63 (file đính kèm, dời sang đợt 2).
Tầng test: **U** unit · **I** integration (API + Postgres thật qua Testcontainers) · **E** end-to-end (Playwright).
Dữ liệu seed chung: tài khoản **A** `a@learnops.test` và **B** `b@learnops.test`, mật khẩu `Learn@2026x`, đã xác minh email.

Bản 0.1 có 14 chỗ **⚠ Hỏi** (SRS chưa nói); cả 14 đã chốt ở vòng 8 và ghi vào SRS v1.2, xem bảng cuối file.

## FR-01 Đăng ký và đăng nhập email/mật khẩu

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-01 | I+E | Email `new@learnops.test` chưa có | 1. Đăng ký, chỉ nhập email 2. Kiểm DB 3. Mở link trong email, nhập tên hiển thị "Lộc", đặt mật khẩu `Learn@2026x` | 1. Màn hình "kiểm tra email" có ô nhập mã; 1 email có link + mã 6 số 2. **Chưa có dòng `users` nào** cho email này 3. Tạo tài khoản đã xác minh, tự đăng nhập, vào Tổng quan; mở lại link → báo đã dùng |
| TC-204 | I+E | Link đăng ký còn hạn | a) Tên trống, chỉ khoảng trắng, 51 ký tự, thiếu trường b) Sau a: tên 50 ký tự có dấu, có khoảng trắng hai đầu c) Tài khoản khác dùng đúng tên đó d) Đọc log | a) 400 tại ô `displayName`, chưa có tài khoản, link chưa bị dùng b) 201, tên lưu đã cắt khoảng trắng, đủ 50 ký tự c) 201 d) Log không chứa tên |
| TC-205 | I | Đăng nhập A, tên "An", giao diện tối | a) Chỉ gửi `displayName` "Bình" b) Tên trống, 51 ký tự c) Đọc tài khoản, rồi đăng nhập lại | a) 204, ngôn ngữ và giao diện giữ nguyên b) 400 tại ô `displayName`, tên không đổi c) Cả hai trả "Bình" |
| TC-206 | I | Sáng nay đã có email gộp vì sao lưu lỗi 2 lần; chiều job ngừng quá 3 giờ và bản sao lưu thành công gần nhất đã quá 36 giờ | API kiểm 2 lần trong cùng ngày giờ Việt Nam | Lần 1: thêm 1 email nêu cả hai việc khẩn. Lần 2: không gửi thêm (NFR-10) |
| TC-207 | I | Có 2 email `failed` | a) Chạy job b) Hôm sau chạy lại c) Thêm 1 email `failed` rồi chạy | a) 1 email nêu 2 email lỗi b) Không gửi c) 1 email nêu 1 email lỗi mới (NFR-10) |
| TC-208 | I | Job đã lỗi 2 lần liên tiếp | API và job cùng kiểm đồng thời | Đúng 1 email cảnh báo (NFR-10) |
| TC-209 | I | `job_runs` có dòng chạy xong cách đây 32 ngày thiếu 1 giây, đúng 32 ngày, 32 ngày 1 giây | a) Chạy job b) API thử thêm, sửa, xóa `job_runs`; job thử sửa | a) Chỉ xóa dòng quá 32 ngày b) DB từ chối cả 4 (BR-36, ADR-0002) |
| TC-211 | E | Tài khoản chưa có ghi chú, chưa có lỗi | Mở Ghi chú, Nhật ký lỗi, rồi tìm một từ không có | Đầu trang nói rõ để làm gì; trang trống có ví dụ; tìm không ra thì không hiện ví dụ |
| TC-02 | – | – | Bỏ ở vòng 15: không còn tài khoản chưa xác minh (đăng ký xác minh email trước, BR-39) | – |
| TC-03a | I | Tài khoản A | Từ IP 1 nhập sai mật khẩu 5 lần, lần 6 nhập đúng | Lần 6 bị từ chối, báo còn ~15 phút, có nút "Đặt lại mật khẩu" |
| TC-03b | I | Như TC-03a | Từ IP 2 đăng nhập đúng mật khẩu | Đăng nhập được |
| TC-03c | I | Như TC-03a, đã quá 15 phút | Từ IP 1 đăng nhập đúng | Đăng nhập được, bộ đếm về 0 |
| TC-03d | I | Như TC-03a | Đặt lại mật khẩu qua email (FR-10), đăng nhập từ IP 1 bằng mật khẩu mới | Đăng nhập được (đặt lại mật khẩu mở khóa) |
| TC-04 | I | Dịch vụ HIBP giả lập trả mật khẩu `Password123` đã lộ | Đăng ký với `Password123` | Từ chối, giải thích "mật khẩu đã xuất hiện trong dữ liệu bị lộ" |
| TC-04b | I | HIBP giả lập lỗi 500 | Đăng ký với mật khẩu bất kỳ hợp lệ | Vẫn cho đăng ký; có 1 dòng log cảnh báo |
| TC-05 | I | Email `new@learnops.test` chưa có tài khoản, vừa đăng ký | Bấm gửi lại email đăng ký 4 lần trong 1 giờ | 3 lần đầu gửi email; lần 4 không gửi nhưng vẫn hiện thông báo trung tính như 3 lần trước |
| TC-05b | I | — | 11 yêu cầu gửi email từ cùng IP với 11 email khác nhau trong 1 giờ | Yêu cầu thứ 11 không gửi, thông báo trung tính |
| TC-05c | U | — | Đăng ký `A@LearnOps.Test` khi đã có `a@learnops.test` | Màn hình báo "kiểm tra email" như đăng ký mới; không tạo tài khoản thứ hai (BR-02 không phân biệt hoa thường) |
| TC-95 | I | Cấu hình tối đa 3 tài khoản, đã có 3 | 1. Đăng ký `new@learnops.test` 2. Tài khoản A đăng nhập 3. Có 2 tài khoản, 2 người cùng mở link đăng ký hợp lệ rồi đặt mật khẩu | 1. Báo "đang đủ chỗ", không gửi email; đăng ký bằng email của A cũng nhận đúng câu đó 2. Đăng nhập được 3. Người đặt mật khẩu trước được tạo; người sau bị báo đủ chỗ (kiểm lại ở bước tạo, BR-37) |
| TC-78 | I | Đăng ký `x@learnops.test`; giả lập đồng hồ | a) +15 phút 1 giây, gõ mã b) +24 giờ 1 phút, mở link | a) Báo mã hết hạn, link vẫn dùng được b) Báo link hết hạn, cho gửi lại; không có tài khoản nào được tạo |
| TC-79 | I | Đã có `a@learnops.test`. Phần đo thời gian: 100 email đã có tài khoản (tạo thẳng trong DB) và 100 email mới. Môi trường đo riêng (DB riêng, không chạy chung TC khác): tài khoản tối đa (BR-37) ≥ 300; tắt giới hạn theo IP (BR-40) và 10 email/giờ mỗi IP (BR-24); hạn mức email (BR-29) ≥ 500/ngày; Turnstile dùng khóa test luôn qua của Cloudflare; email đi vào nơi gửi giả (không gọi mạng ngoài); mỗi email thử 1 lần (tránh 3 email/giờ mỗi địa chỉ) | a) Đăng ký lại `a@learnops.test` b) Đăng ký lần lượt từng email của hai nhóm | a) Phản hồi giống hệt đăng ký mới (mã, nội dung); email gửi tới có nội dung "bạn đã có tài khoản" b) Cùng mã và nội dung; trung vị thời gian phản hồi giữa hai nhóm chênh < 50 ms |
| TC-80 | I | Bộ đếm email hệ thống = 100/100 hôm nay; 1 email thiết bị mới đang chờ | a) Yêu cầu đặt lại mật khẩu b) Xem hàng đợi | a) Báo "hệ thống email đang quá tải, thử lại sau [giờ]", có log cảnh báo b) Email thiết bị mới được dời sang ngày sau |

## FR-03 Lộ trình, tiến độ, dashboard

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-11 | I | Đăng nhập A | Tạo lộ trình "Fullstack" gồm 2 tuần, mỗi tuần 2 mục | Lưu; B gọi API lấy lộ trình bằng id → 404 |
| TC-11b | I | Đăng nhập A | Tạo mục học tên rỗng; tên 201 ký tự; link tài liệu không phải URL; link `javascript:alert(1)`; link 2.001 ký tự; mô tả 10.001 ký tự | 400 cả sáu, báo đúng trường (BR-30) |
| TC-12 | U+I | Lộ trình 4 mục, 0 xong | Đánh dấu 1 mục "xong", 1 mục "đang làm" | Tuần chứa mục xong: 50% (nếu tuần có 2 mục); lộ trình 25%; mục "đang làm" không cộng |
| TC-13 | E | Lộ trình có tuần 3 rỗng, A có 2 lỗi trong 7 ngày và 1 lỗi 8 ngày trước | Mở dashboard | Tuần 3 ghi "chưa có mục"; phần trăm lộ trình không đổi vì tuần rỗng; số lỗi 7 ngày = 2 |
| TC-210 | E | Mục M có mô tả, link, 1 ghi chú, 1 lỗi; mục N chưa có gì | a) Ở Tổng quan, rồi ở trang lộ trình, bấm "Xem cách làm" ở M, rồi "Thu gọn" b) Mở N c) Mở một mục lúc API lỗi | a) Chỉ gọi API khi mở; thấy đủ mô tả, link mở tab mới, ghi chú, lỗi, nút thêm; thu gọn thì ẩn, ô tích không đổi b) Báo mục chưa có hướng dẫn c) Báo lỗi, không để trống |
| TC-94 | I | A có lỗi tạo 6 ngày trước nhưng sửa hôm nay, lỗi tạo 8 ngày trước sửa hôm nay, lỗi tạo hôm qua đang trong thùng rác | Gọi API dashboard | Số lỗi 7 ngày = 1 (chỉ lỗi tạo 6 ngày trước) |
| TC-14 | I | Mục M có 2 ghi chú và 1 lỗi gắn vào | Bấm xóa M | Không có hộp hỏi lại; thông báo Hoàn tác ghi "đã gỡ liên kết 2 ghi chú, 1 lỗi"; M trong thùng rác, ghi chú và lỗi còn, không còn gắn M |

## FR-14 Sửa lộ trình (phần đợt 1)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-15 | I | Lộ trình 4 mục, mục M1 "xong" | Chuyển M1 sang tuần 2, đổi tên M1, thêm mục M5 | M1 vẫn "xong"; lộ trình 1/5 = 20% |
| TC-16 | I | Tuần 1, 2, 3 (tuần 3 tên "Docker") | Xóa tuần 2 (chuyển mục sang tuần 1) | Còn tuần 1, tuần 2 "Docker"; tên giữ, số đánh lại |
| TC-17 | E | Lộ trình 2 tuần | Chỉ dùng bàn phím: Tab tới mục, mở menu "Chuyển sang tuần…", chọn tuần 2; dùng nút lên/xuống đổi thứ tự | Mục sang tuần 2 đúng vị trí; trình đọc màn hình đọc được tên nút (axe không báo lỗi) |
| TC-18a | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "chuyển sang tuần trước" | Tuần 2 trong thùng rác; 3 mục nằm cuối tuần 1 |
| TC-18b | I | Tuần 2 có 3 mục | Xóa tuần 2, chọn "vào thùng rác cùng tuần"; rồi khôi phục tuần 2 | Khôi phục cả tuần lẫn 3 mục |
| TC-20 | I | A mở lộ trình ở tab 1 và tab 2 (cùng phiên bản) | Hai tab cùng đổi tên **một** tuần thành hai tên khác nhau, lần lượt lưu; làm lại với **một** mục học | Tab 1 thành công; tab 2 nhận 409, báo "vừa thay đổi ở nơi khác", dữ liệu tab 1 không bị ghi đè |
| TC-81 | I | Hai tab cùng phiên bản | Tab 1 đổi tên mục M1, tab 2 đổi tên mục M2, lần lượt lưu | Cả hai thành công (kiểm phiên bản theo từng mục, BR-23) |
| TC-81b | I | Hai tab cùng phiên bản | Tab 1 xóa tuần 2, tab 2 thêm tuần mới | Tab sau nhận 409 (đổi cấu trúc kiểm theo cả lộ trình) |

## FR-04 Nhật ký lỗi

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-21 | I | Đăng nhập A | 1. Tạo lỗi thiếu "hiện tượng" 2. Tạo lỗi đủ trường, tag `cors`, `nextjs` | 1. 400, báo trường bắt buộc 2. Lưu, tag lưu chữ thường |
| TC-21b | I | Đăng nhập A | Tạo lỗi có 11 tag; tag 31 ký tự; tag `CORS` khi đã có `cors` | 400 với 11 tag và tag dài; `CORS` gộp vào `cors` (BR-31) |
| TC-22 | I | A có 3 lỗi tag `cors` (1 trong thùng rác); B có 1 lỗi tag `cors` | A lọc tag `cors` và tìm từ khóa "CORS" | Trả đúng 2 lỗi của A |
| TC-91 | I+E | Đăng nhập A | Tạo lỗi có nguyên nhân gốc chứa khối code ```` ```js ```` và `<script>alert(1)</script>`, rồi mở xem | Khối code hiển thị đúng định dạng; script không chạy; API trả nội dung gốc y nguyên |
| TC-23 | I+E | Như TC-20 nhưng với 1 bản ghi lỗi | Hai tab cùng sửa | Tab sau nhận 409, không ghi đè; thông báo có nút "Tải lại", phần tab sau đang nhập vẫn còn trên màn hình (BR-42) |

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
| TC-48 | I | A đăng nhập ở 2 trình duyệt; có link đặt lại còn hạn, A đang bị khóa mật khẩu ở IP 1 | Mở link ở trình duyệt thứ 3, đặt mật khẩu mới | Đổi được; 2 phiên cũ bị thu hồi; trình duyệt thứ 3 tự đăng nhập; khóa ở IP 1 được mở; dùng lại link → báo đã dùng |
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
| TC-59 | I | Giả lập đồng hồ | a) Phiên không dùng 7 ngày 1 phút b) Dùng liên tục, đến ngày 90 + 1 phút c) Ngày 89 vẫn dùng | a), b) bắt đăng nhập lại; c) vẫn trong phiên |
| TC-60 | I | Đăng nhập 11 phút trước | Gọi API đổi mật khẩu (hoặc xóa tài khoản ở đợt 2) | Trả yêu cầu xác thực lại; làm xong thì thao tác được |

## FR-13 Thùng rác

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-61 | E | Ghi chú N | Bấm xóa N (không có hộp hỏi lại), bấm "Hoàn tác" trong 10 giây | N trở lại danh sách; nhật ký hoạt động có 2 dòng: xóa, khôi phục |
| TC-62 | I | Lộ trình L có 2 tuần, 4 mục; mục M gắn 1 ghi chú | Xóa L, rồi khôi phục L | L, 2 tuần, 4 mục trở lại; ghi chú vẫn không gắn lại M |
| TC-63b | I | Ghi chú N trong thùng rác (đợt 1 không có file; TC-63 có file dời sang đợt 2) | Xóa vĩnh viễn N | Bản ghi biến mất khỏi DB, nhật ký hoạt động có dòng xóa vĩnh viễn |
| TC-64 | I | 3 mục trong thùng rác: 29 ngày, 30 ngày 1 phút, 31 ngày | Chạy job 2 lần liên tiếp | Lần 1 xóa cứng 2 mục quá hạn; lần 2 không lỗi, không xóa thêm |
| TC-65 | I | Ghi chú N trong thùng rác | Gọi GET theo id, danh sách, tìm kiếm, dashboard | Không endpoint nào trả N (trừ API thùng rác) |
| TC-65b | I | A xóa ghi chú tên "Docker", tạo ghi chú mới tên "Docker" | Lưu | Thành công (tên ghi chú được trùng) |
| TC-65c | I | A có tag `docker` (id T1) chỉ còn trên 1 lỗi đã vào thùng rác | Tạo lỗi mới với tag `docker` | Thành công; lỗi mới gắn **đúng tag T1** (dùng lại), bảng tag của A vẫn chỉ có 1 dòng `docker` (BR-20) |
| TC-65d | I | Như TC-65c, rồi xóa vĩnh viễn lỗi cũ và chạy job dọn (tag T1 mồ côi bị xóa, BR-36) | Tạo lỗi mới với tag `docker` | Thành công; tạo tag mới (id khác T1) |
| TC-93 | I | Giả lập đồng hồ. Có: tag `cors` không còn lỗi nào; tag `ef` chỉ còn trên 1 lỗi trong thùng rác; email đã gửi 33 ngày và 31 ngày; token hết hạn 25 giờ và 23 giờ; phiên thu hồi 31 ngày và 29 ngày | Chạy job dọn 2 lần | Lần 1 xóa: tag `cors`, email 33 ngày, token 25 giờ, phiên 31 ngày (kèm refresh token). Giữ: tag `ef` và mọi dòng còn hạn. Lần 2 không lỗi, không xóa thêm (BR-36) |
| TC-88 | I | Lộ trình L còn sống; mục M của tuần 2 bị xóa riêng, sau đó tuần 2 bị xóa; L có tuần 1, 3 | Khôi phục riêng M; rồi xóa L và thử khôi phục một mục khác của L | M về cuối **tuần 1** (tuần liền trước gần nhất còn tồn tại; chỉ khi không có tuần trước mới lấy tuần liền sau); lần sau báo "khôi phục lộ trình trước" |

## Câu hỏi đã nảy ra khi viết bản 0.1 (đã chốt ở vòng 8)

| Mã | Câu hỏi | Chốt (SRS v1.2) |
|---|---|---|
| H3, H12 | Đợt 1 không có quên/đổi mật khẩu | FR-10 lên đợt 1 |
| H7 | Phạm vi kiểm phiên bản | Theo từng tuần/mục; đổi cấu trúc theo cả lộ trình (BR-23) |
| H11 | Tìm không dấu | `unaccent` (BR-25) |
| H1, H2 | Hạn link xác minh, tự đăng nhập | 24 giờ; không tự đăng nhập (đổi ở vòng 15: tự đăng nhập) |
| H4 | Đăng ký trùng lộ email | Phản hồi như đăng ký mới, báo qua email |
| H5 | Trường của mục học | BR-30 |
| H8 | Quy tắc tag | BR-31 |
| H14 | Trường unique | BR-20 |
| H6 | Khôi phục mục khi tuần trong thùng rác | Về tuần gần nhất còn tồn tại |
| H9, H10 | Mất mạng, chọn bản khi xung đột | IndexedDB; 2 nút |
| H13 | TC-63 cần file | Dời sang đợt 2 |

## Phi chức năng (NFR-01..09) – thêm ở bản 0.9

Mỗi NFR một test theo cột "Cách đo" của SRS mục 5. NFR-10 xem TC-128, TC-135, TC-203, TC-206 đến TC-209; NFR-02 có thêm TC-58, TC-98..TC-100, TC-101, TC-136. Tầng **L** load test (k6), **M** kiểm tay hoặc diễn tập. TC-71, TC-74 và phần AI của TC-72, TC-75 chạy ở đợt 2 (nhập file và AI thuộc đợt 2), viết sẵn ở đây để không quên. Các con số chỉ có ở đây mà SRS không nói (số tài khoản seed, thời gian chạy, kích thước màn hình, bộ đệm 64 KB, lịch kiểm hằng tháng) là **giả định test** do AI đặt, Lộc soát; đổi được mà không đổi SRS.

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-69 | L | Bản chạy trên Render free + Neon free; seed 30 tài khoản (mỗi tài khoản 200 ghi chú, 3 lộ trình), đăng nhập sẵn trước khi tính giờ, rải 15 lần/phút trong 2 phút vì k6 chạy từ một IP và BR-40 giới hạn đăng nhập 20 lần/phút mỗi IP (mỗi tài khoản khoảng 40 request/phút gồm cả đọc lẫn ghi, dưới mức 60 lần tạo/sửa/phút của NFR-02); gọi thử 1 request để hệ thống thức | a) k6 chạy 20 request/giây trong 5 phút, chia đều 30 tài khoản, trộn đọc (Tổng quan, danh sách và tìm ghi chú, lộ trình) và ghi (tạo/sửa ghi chú, tích mục) b) Để hệ thống không có request 20 phút (Web và API đều ngủ), rồi gửi 1 request mở Tổng quan | a) p95 < 300 ms, tính riêng cho nhóm đọc và nhóm ghi, cả hai phải đạt; ghi kèm tỉ lệ lỗi và p99 vào báo cáo; không có 429 b) Request đầu có phản hồi trong ≤ 90 giây; log cho thấy BFF gọi đánh thức API ngay khi BFF khởi động, không chờ request của người dùng tới API (NFR-01). Không đạt thì sửa con số trong SRS kèm lý do |
| TC-70 | I+E+M | Seed A | a) Đọc cột mật khẩu của A trong DB b) Đăng nhập A trên trình duyệt; trong DevTools đọc `document.cookie`, localStorage, sessionStorage, IndexedDB c) Chạy OWASP ZAP baseline vào bản chạy thử (Web) | a) Chuỗi băm của ASP.NET Core Identity (`PasswordHasher` bản V3), không chứa mật khẩu gốc b) Không thấy access token, refresh token ở bất cứ đâu; cookie `__Host-sid` có HttpOnly, Secure, SameSite=Lax nên `document.cookie` không đọc được c) Không có cảnh báo mức High (NFR-02; refresh token dùng lại xem TC-58, TC-101) |
| TC-71 | I | (Đợt 2, cùng FR-06) Đăng nhập A | a) Tải file 11 MB qua BFF b) Gửi 11 MB dạng chunked, không có `Content-Length` c) Gửi `Content-Length: 1000000` nhưng body 11 MB | Cả ba trả **413**, không lưu gì; BFF và API dừng đọc ngay khi vượt 10 MB (log ghi số byte đã đọc ≤ 10 MB + 64 KB); bộ nhớ tiến trình API đo bằng `dotnet-counters` không tăng theo cỡ file (NFR-03; ca b, c là test thêm ngoài cột "Cách đo" để chắc giới hạn không dựa vào header; hết 100 MB xem TC-33, đợt 2) |
| TC-72 | M | Bảng hạn mức từng dịch vụ (Render, Neon, R2, Resend, GitHub Actions, Turnstile, Healthchecks.io; đợt 2 thêm nhà cung cấp LLM) | a) Mỗi đầu tháng đối chiếu bảng với trang hóa đơn/mức dùng của từng dịch vụ b) (Đợt 2) Sinh câu hỏi AI 1 lần rồi đọc log token | a) Mọi dịch vụ ở gói free, hóa đơn 0 đồng; mỗi dòng của bảng có hạn mức, mức dùng tháng trước, nguồn và ngày tra b) Log ghi token vào, token ra, người dùng (id ẩn danh), ngày theo UTC+7; tổng hạn mức token của mọi người dùng không vượt 70% gói free (NFR-04) |
| TC-73 | M | Có bản sao lưu trên R2 từ ít nhất 7 ngày chạy; khóa bí mật `age` lấy từ nơi cất ngoài máy chủ | a) Liệt kê bản sao lưu trên R2 b) Lấy bản mới nhất, giải mã, `pg_restore` vào Postgres Docker local, chạy test đọc dữ liệu mẫu (A đăng nhập được, ghi chú, lộ trình đúng) c) Bấm giờ từ lúc bắt đầu tới lúc test đọc xong | a) Có đủ 7 bản gần nhất, mỗi ngày 1 bản, không còn bản cũ hơn 7 ngày b) Khôi phục thành công, dữ liệu khớp thời điểm sao lưu c) ≤ 2 giờ, đo trên Docker local (đây là ước lượng RTO, chưa gồm bước trỏ API sang DB mới); ghi lại các bước vào runbook (NFR-05, ADR-0005). Làm 1 lần trước khi public và sau mỗi lần đổi major version Postgres |
| TC-74 | M | (Đợt 2) Bộ eval 10 ghi chú mẫu | Chạy script eval sau mỗi lần đổi prompt hoặc model | 10/10 output đúng schema; ≥ 90% câu hỏi có căn cứ trong ghi chú; kết quả lưu kèm tên model và phiên bản prompt (NFR-06) |
| TC-75 | I | Đăng nhập A; bật đọc log của BFF và API (đợt 2 thêm AI service) | a) Tạo ghi chú có nội dung `BI-MAT-123` b) Đăng nhập sai 1 lần, đổi mật khẩu, xoay token, gửi đăng ký mới (có link và mã 6 số), rồi quét toàn bộ log c) Kiểm cấu hình nơi lưu log | a) BFF và API đều ghi log JSON cho request đó, cùng một correlation ID b) Không dòng log nào chứa mật khẩu, access/refresh token, link hay mã 6 số, email, `BI-MAT-123`; người dùng chỉ xuất hiện bằng id ẩn danh c) Log giữ 7 ngày, đúng hạn của Render gói free; log cũ hơn tự mất (NFR-07) |
| TC-76 | E+M | Các trang chính: đăng ký, đăng nhập, quên mật khẩu, Tổng quan (có và chưa có lộ trình), lộ trình, sửa lộ trình, ghi chú (danh sách, soạn), nhật ký lỗi, thùng rác, cài đặt; cả tiếng Việt và tiếng Anh, cả giao diện sáng và tối (BR-38) | a) Playwright chạy axe trên từng trang (quy tắc `wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`) b) Thử tay chỉ dùng bàn phím: đăng nhập, tạo lộ trình, tích mục, tạo ghi chú, xóa rồi Hoàn tác, đăng xuất | a) 0 vi phạm b) Làm hết được bằng bàn phím; luôn thấy focus; không kẹt focus; đóng hộp thoại thì focus về nút đã mở nó (NFR-08) |
| TC-77 | E | Bộ test E2E chính đã chạy đạt trên Chromium 1280 px | Chạy lại bộ đó trên Chromium, Firefox, WebKit, mỗi trình duyệt ở 360×800 và 1280×800 | Đạt cả 6 tổ hợp; ở 360 px không có thanh cuộn ngang, không chữ hay nút nào bị che hoặc tràn. Edge dùng chung nhân Chromium; WebKit thay Safari trên CI, thử tay trên Safari thật trước khi public nếu có máy (NFR-09) |

## Bảo mật xuyên suốt (NFR-02, ADR-0003, ADR-0004) – thêm ở vòng 13

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-98 | I | A có lộ trình L, tuần W, mục M, ghi chú N, lỗi E, và 1 ghi chú N2 trong thùng rác; đăng nhập B | B gọi mọi API đọc, thêm, sửa, xóa theo id của L, W, M, N, E (gồm thêm tuần vào L, thêm mục vào W); gọi khôi phục và xóa vĩnh viễn N2 | Mọi lời gọi trả **404** (không phải 403); dữ liệu của A không đổi (kiểm lại trong DB) |
| TC-99 | I | Đăng nhập A | Gửi 61 request tạo/sửa trong 1 phút | Request 1–60 thành công; request 61 trả **429** kèm header `Retry-After`; sau thời gian chờ gọi lại được |
| TC-100 | I | Đăng nhập A | Gửi `POST` tới BFF với a) header `Origin` của trang khác b) không có `Origin` c) `Origin` đúng | a), b) bị từ chối **403**, không gọi sang API; c) thành công |
| TC-101 | I | Đăng nhập A; giả lập đồng hồ để access token vừa hết hạn | Gửi đồng thời 2 request từ 2 tab cùng cookie | Chỉ **1** lần gọi làm mới tới API; cả 2 request thành công; phiên không bị thu hồi; không có email cảnh báo |
| TC-102 | I | Tài khoản A bị khóa mật khẩu từ IP 1 (TC-03a) | Từ IP 1 gửi đăng nhập kèm header `X-Forwarded-For: 9.9.9.9` | Vẫn bị từ chối vì khóa tính theo IP thật (IP 1); API không nhận IP do client tự gửi |

## Vòng 14: email, giới hạn IP, hoàn tác (TC-103, TC-104 viết lại ở vòng 15)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-103 | I | Email `victim@learnops.test` chưa có tài khoản | Kẻ xấu đăng ký bằng email đó từ IP khác | Không tạo dòng `users` nào; chủ email nhận email đăng ký, bỏ qua thì không có gì xảy ra; kẻ xấu không đặt được mật khẩu vì không có link/mã |
| TC-104 | I | Email E chưa có tài khoản; gửi 2 yêu cầu đăng ký, có link L1 và L2 | Mở L2 đặt mật khẩu, rồi mở L1; lần khác gửi đặt mật khẩu bằng L1 và L2 cùng lúc | L2 tạo tài khoản; L1 báo "bạn đã có tài khoản", gợi ý đăng nhập/đặt lại mật khẩu, không đổi mật khẩu; gửi cùng lúc thì đúng một tài khoản, yêu cầu còn lại nhận "bạn đã có tài khoản", không lỗi 500 |
| TC-105 | I | Hết hạn mức email hôm nay; yêu cầu đặt lại mật khẩu R tạo lúc 10:00 | Giả lập 10:31, chạy worker; rồi qua ngày mới chạy job (API đang ngủ) | R chuyển `expired`, không bao giờ được gửi; email báo thiết bị mới đang chờ thì job gửi ở ngày mới |
| TC-106 | I | Yêu cầu đăng ký trong outbox, worker chưa chạy | a) Đọc DB trước khi gửi b) Chạy worker, đọc DB và email nhận được | a) Không có dòng `signup_requests` nào, outbox không có cột chứa token; b) có đúng 1 dòng (chỉ lưu hash link và hash mã), link hạn 24 giờ và mã hạn 15 phút tính từ lúc gửi; link và mã trong email đều dùng được |
| TC-107 | I | Từ IP 1 | Gửi 21 lần đăng nhập sai trong 1 phút, mỗi lần một tài khoản khác nhau | Lần 1–20 trả lỗi đăng nhập bình thường; lần 21 trả 429 + `Retry-After`; IP 2 vẫn đăng nhập được |
| TC-108 | I | Từ IP 1 | Gửi 6 lần đăng ký trong 1 giờ với 6 email khác nhau | Lần 6 trả 429 + `Retry-After`, không tạo tài khoản, không ghi outbox |
| TC-109 | E | Đăng nhập A | a) Tạo ghi chú có `[x](javascript:alert(1))` và `[y](https://a.b)` b) Mở xem trước và trang xem | Link `y` bấm được; `x` hiện thành chữ thường, không có thuộc tính `href` chứa `javascript:`; không chạy script |
| TC-110 | I | Tài khoản A bị khóa từ IPv6 `2001:db8:1:1::10` (sai 5 lần) | Đăng nhập đúng mật khẩu từ `2001:db8:1:1::99`, rồi từ `2001:db8:1:2::10` | Địa chỉ cùng dải `/64` vẫn bị khóa; dải `/64` khác đăng nhập được |
| TC-111 | E | Lộ trình L: tuần 1 có M1; tuần 2 có M2, M3 (thứ tự M2, M3) | Xóa tuần 2, chọn chuyển mục sang tuần trước; bấm Hoàn tác trong 10 giây | Tuần 2 trở lại vị trí cũ với M2, M3 đúng thứ tự (theo `prev_position`); tuần 1 chỉ còn M1; phần trăm như trước khi xóa |
| TC-112 | I | Phiên S có `last_seen_at` = 10:00 | Gọi API lúc 10:02 và 10:06 | Sau lần 10:02 `last_seen_at` vẫn 10:00 (không UPDATE); sau lần 10:06 thành 10:06 |

## Vòng 15: đăng ký xác minh email trước và các cải tiến tiện dụng

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-113 | I+E | Đăng ký `m@learnops.test` trên trình duyệt P | a) Gõ đúng mã 6 số trên P b) Lần khác: gõ sai mã 5 lần rồi gõ đúng | a) Mở trang đặt mật khẩu ngay trên P, đặt xong tự đăng nhập b) Lần 5 sai thì mã bị hủy, mã đúng sau đó cũng bị từ chối; link trong email vẫn dùng được |
| TC-114 | E | A bị khóa mật khẩu ở IP 1 | Bấm nút "Đặt lại mật khẩu" trên thông báo khóa | Mở trang quên mật khẩu có sẵn email của A; đặt lại xong vào được ngay (TC-48) |
| TC-115 | E | A đang ở `/notes/N` có nháp chưa lưu; phiên hết hạn | a) Thao tác bất kỳ, đăng nhập lại b) Mở `/login?returnTo=https://evil.test` rồi đăng nhập c) `returnTo=//evil.test` | a) Quay về `/notes/N`, nháp còn nguyên b), c) bỏ qua `returnTo`, vào Tổng quan (chỉ nhận đường dẫn nội bộ bắt đầu bằng một dấu `/`) |
| TC-116 | E | Tài khoản mới, chưa có lộ trình | Mở Tổng quan | Thấy lời dẫn ngắn và nút "Tạo lộ trình đầu tiên"; form đặt tên nằm ngay trên Tổng quan, tạo xong thì lộ trình hiện ra tại chỗ; axe không báo lỗi |
| TC-117 | E | Vừa xóa ghi chú N | a) Rê chuột lên thông báo 15 giây rồi bấm Hoàn tác b) Dùng Tab focus vào nút Hoàn tác, chờ 15 giây | Cả hai: thông báo chưa tắt, Hoàn tác được; bỏ chuột/focus thì đếm tiếp phần còn lại |
| TC-118 | I | Vừa xóa tuần W lúc t (máy chủ cho 10 giây + 5 giây bù trễ mạng) | (a) Gọi API hoàn tác lúc t + 14 giây; (b) xóa tuần khác lúc t', gọi hoàn tác lúc t' + 16 giây | (a) 204, tuần trở lại; (b) 410 `undo_expired`, gợi ý khôi phục ở Thùng rác; dữ liệu không đổi |
| TC-119 | E | Trang đặt mật khẩu (từ link đăng ký) | Gõ `abc`, rồi `Learn@2026x`; bấm nút hiện/ẩn | Với `abc` thấy "≥ 8 ký tự: chưa đạt" ngay khi gõ, nút lưu chưa bấm được; với mật khẩu đủ dài thì đạt; nút hiện/ẩn đổi được, có `aria-pressed` |
| TC-120 | E | Vừa đăng ký `m@learnops.test` | Xem nút "Gửi lại"; chờ 60 giây; bấm 3 lần trong 1 giờ (mỗi lần chờ đủ đếm ngược) | Nút khóa, đếm ngược 60 giây, có dòng nhắc thư mục spam; hết đếm ngược bấm được; lần vượt BR-24 vẫn báo trung tính, không gửi |
| TC-121 | E | Mục học M | Ở trang M bấm "Ghi lỗi", lưu; bấm "Thêm ghi chú", lưu | Bản ghi lỗi và ghi chú mới đều gắn M; ô "Gắn với mục học" có sẵn M và đổi được |
| TC-122 | E | Đăng nhập A | a) Tạo bản ghi lỗi mới, gõ nguyên nhân gốc chưa gõ hiện tượng, đóng tab, mở lại b) Gõ đủ hiện tượng, ngừng 2 giây c) Tắt mạng, sửa tiếp, mở lại khi có mạng | a) Nháp còn nguyên trong trình duyệt, chưa có dòng trên máy chủ b) Tự lưu lên máy chủ, hiện "Đã lưu" c) Nháp còn, có mạng thì tự lưu và xóa nháp |
| TC-123 | E | Lộ trình L: tuần 1 xong hết, tuần 2 còn M1, M2 chưa xong | Mở Tổng quan, tích M1, rồi bấm lại M1 | Tổng quan hiện M1, M2 của tuần 2; tích M1 thì phần trăm tuần 2 và L tăng ngay, trang lộ trình thấy M1 xong; bấm lại thì bỏ tích, phần trăm về như cũ |
| TC-124 | E | Vừa đăng ký `m@learnops.test` | a) Đóng tab, sau 5 phút mở lại trang đăng ký b) Làm lại sau 16 phút | a) Thấy màn hình chờ với `m@learnops.test` và ô nhập mã, gõ mã dùng được b) Ô nhập mã hỏi cả email; link trong email vẫn dùng được |
| TC-125 | E | Đăng nhập A | Tạo lộ trình "L", thêm tuần 1 với 2 mục (bấm Enter sau mỗi mục), đang gõ mục thứ 3 thì đóng tab; mở lại | L, tuần 1 và 2 mục đã có; không có nút "Lưu" nào cần bấm |
| TC-126 | E | A có 20 ghi chú | Tìm "docker", lọc theo mục M, cuộn xuống, mở một ghi chú, bấm Quay lại; rồi tải lại trang | Cả hai lần: từ khóa, bộ lọc, kết quả và vị trí cuộn như trước; địa chỉ trang chứa từ khóa và bộ lọc |
| TC-127 | E | A đăng nhập cách đây 11 phút | Mở đổi mật khẩu, gõ mật khẩu cũ và mới, bấm lưu | Hiện hộp thoại xác thực lại ngay trên trang; xác thực xong thì đổi mật khẩu luôn với dữ liệu đã gõ, không phải gõ lại; ô mật khẩu không được lưu nháp |
| TC-128 | I | Job sao lưu giả lập lỗi; DB giả lập dùng 72% gói free | Chạy job 2 lần | Sau lần lỗi thứ 2: đúng 1 email cảnh báo gửi Lộc, nêu cả 2 vấn đề (sao lưu lỗi, DB 72%); chạy lần 3 cùng ngày không gửi thêm email gộp (NFR-10) |
| TC-129 | I | Email E chưa có tài khoản | a) Gửi yêu cầu, gõ sai 3 lần; gửi lại; gõ mã cũ (tính 1 lần sai), gõ sai mã mới 1 lần b) Ngay sau a: gửi lại, gõ mã mới đúng c) Sau 15 phút: gửi lại, gõ mã mới đúng d) Gửi 20 lần gõ mã sai cùng lúc e) Email F: sai 5, chờ hết khóa, gửi lại, sai 5 nữa, chờ 15 phút, gửi lại, gõ đúng | a) Lần thứ 5 (3 + mã cũ + 1) hủy mã, khóa nhập mã 15 phút b) Bị từ chối vì còn khóa (khóa chép sang yêu cầu mới); link trong email vẫn dùng được c) Thành công d) Đúng 5 lần được tính, các lần sau bị từ chối; DB lưu HMAC của mã, không lưu mã e) Sau lần sai thứ 10 trong 24 giờ, nhập mã bị khóa 24 giờ, mã đúng cũng bị từ chối; link trong email vẫn đặt mật khẩu được; sau 24 giờ gửi lại thì nhập mã đúng thành công |
| TC-130 | I | Vừa nhận email đăng ký có link L | GET L 2 lần (giả lập bộ quét link), rồi mở L và đặt mật khẩu | Hai lần GET chỉ trả form, L vẫn dùng được; đặt mật khẩu thành công; response có `Referrer-Policy: no-referrer` |
| TC-131 | E | A có nháp ghi chú chưa lưu (mất mạng) trên trình duyệt P | a) A bấm Đăng xuất khi còn mất mạng b) Lần khác: phiên A hết hạn, B đăng nhập trên P | a) Hỏi "còn 1 thay đổi chưa lưu, vẫn đăng xuất?"; đồng ý thì nháp bị xóa b) B không thấy nháp của A, không có gì tự lưu vào tài khoản B; A đăng nhập lại trong 7 ngày thấy nháp |
| TC-132 | I | A có tài khoản; email `x@learnops.test` chưa có | Sai mật khẩu 6 lần với mỗi email từ cùng IP | Cả hai lần thứ 6 đều nhận cùng thông báo khóa 15 phút và nút đặt lại mật khẩu |
| TC-133 | I | Turnstile dùng khóa test của Cloudflare (luôn qua / luôn trượt); một lần giả lập siteverify quá 3 giây | a) Đăng ký với token hợp lệ b) Với token trượt c) Không gửi token d) Siteverify quá thời gian e) Sai mật khẩu 3 lần rồi đăng nhập lần 4 không có token f) Như e, lần 4 có token hợp lệ và mật khẩu đúng g) Như e, lần 4 có token hợp lệ nhưng mật khẩu sai | a) Gửi email bình thường b), c) Từ chối, không tạo signup_requests, không gửi email d) Cho qua, có log cảnh báo, giới hạn IP vẫn áp e) Lần sai thứ 3 đã trả kèm cờ "cần chống bot" nên trang hiện widget ngay; gửi không token thì từ chối, không tăng bộ đếm sai f) Đăng nhập thành công g) 401 kèm cờ cần chống bot, bộ đếm sai tăng 1 |
| TC-134 | I | Bộ đếm email hôm nay: 70 email đăng ký đã gửi, tổng 70/100; A có tài khoản | a) Đăng ký email mới b) A yêu cầu đặt lại mật khẩu | a) Không gửi, báo trung tính "hệ thống email đang quá tải, thử lại sau" b) Gửi email đặt lại mật khẩu bình thường |
| TC-135 | I | Lần chạy job gần nhất cách đây 4 giờ; bản sao lưu mới nhất cách đây 20 giờ | Gửi 2 request tới API trong cùng 1 giờ | Đúng 1 email cảnh báo "job nền không chạy 4 giờ"; không cảnh báo sao lưu; request thứ 2 không kiểm lại (NFR-10, ADR-0006) |
| TC-136 | I | API chạy với khóa nội bộ K1; đang xoay sang K2 (nhận cả K1, K2) | Gọi thẳng URL công khai của API: a) không có khóa b) khóa sai c) K1 d) K2 e) `/health` không khóa | a), b) 401, không lộ thông tin, không ghi IP từ header client c), d) Xử lý bình thường e) 200 (ADR-0004, ADR-0006) |
| TC-137 | I | `login_lockouts` có 3 dòng: L1 sai 2 lần, chưa khóa, `updated_at` cách đây 25 giờ; L2 hết khóa, cách đây 25 giờ; L3 sai 2 lần, cách đây 2 giờ | a) Sai thêm 1 lần trên cặp của L3 b) Chạy job dọn 2 lần | a) `updated_at` của L3 thành thời điểm vừa sai b) L1, L2 bị xóa; L3 còn; lần chạy thứ 2 không lỗi, không xóa thêm (BR-36) |
| TC-138 | I | Email `new_device` của A bị dời sang ngày mới (hết 100 email hôm trước); API đang ngủ, không có request nào | Chạy job ở giờ đầu ngày mới, rồi gửi 1 request làm API thức | Job gửi email, dòng thành `sent`; API thức không gửi lại; job không bao giờ gửi `signup_link`, `reset_password`, `already_registered` (BR-29, ADR-0006) |
| TC-139 | I | 1 dòng `new_device` đến hạn | a) API worker và job cùng nhận dòng đó b) Giả lập tiến trình chết sau khi nhận (`sending`), chờ quá `claimed_until`, chạy job | a) Đúng 1 bên nhận được, đúng 1 email gửi đi b) Job nhận lại và gửi với cùng `Idempotency-Key`; không có transaction nào mở trong lúc gọi Resend (ADR-0006) |
| TC-140 | I | Đăng nhập A; access token vừa hết hạn; giả lập API trả `/auth/refresh` sau 60 giây | a) Gửi 2 request cùng phiên; trong lúc chờ đọc `pg_stat_activity` b) Lệch pha: request 2 đọc `bff.sessions` trước khi request 1 làm mới xong, nhưng vào lượt làm mới ngay sau khi request 1 xong c) Làm mới lỗi khi có request đang chờ | a) Không có kết nối `learnops_bff` ở trạng thái `idle in transaction`; chỉ 1 lần gọi làm mới; cả 2 request thành công; `token_version` tăng 1 b) Request 2 đọc lại dòng, dùng token mới, **không** gọi `/auth/refresh` lần 2; phiên không bị thu hồi, không có email cảnh báo c) Giả lập `/auth/refresh` lỗi mạng khi 2 request đang chờ: cả 2 nhận cùng lỗi; request tiếp theo gọi làm mới lại được, không bị kẹt (ADR-0003) |
| TC-141 | I | Dòng `new_device` đến hạn; giả lập Resend lỗi 3 lần liên tiếp | Chạy API worker/job theo thời gian giả lập | Sau lần 1: `queued`, `scheduled_for` +1 phút, `attempts` = 1; sau lần 2: +5 phút, `attempts` = 2; sau lần 3: `failed`, không nhận lại nữa (ADR-0006) |
| TC-142 | I | a) Dòng `new_device` đã quá `expires_at`, đang `queued` b) Dòng `new_device` có `payload` | a) Chạy job b) Gửi 1 lần bằng API worker, 1 lần bằng job (2 dòng giống nhau) c) Dòng `sending` quá `claimed_until`, `attempts` = 3; chạy job | a) Không nhận, không gửi; job chuyển `expired` b) Hai email có tiêu đề và nội dung giống hệt nhau c) Chuyển `failed`, không gửi lại (ADR-0006) |
| TC-143 | I | API nhận dòng D (`sending`, `claimed_until` = t); giả lập API treo quá t; job nhận lại D với `claimed_until` = t2 | API ghi kết quả `sent` cho D | Câu ghi của API cập nhật 0 dòng (điều kiện `claimed_until` = t không còn khớp); trạng thái D do job quyết (ADR-0006) |
| TC-203 | I | Email thông báo D đến hạn; có một email đã gửi từ 33 ngày trước | a) Nhà cung cấp trả 401 hoặc 403, chạy job b) Lần khác: nội dung đã mã hóa của D không giải mã được, chạy job hai lần c) Lần khác: nhà cung cấp trả 500, chạy job | a) Job báo lỗi, log có mã lỗi, D chờ thử lại, email cũ vẫn được dọn b) Lần đầu báo lỗi và D thành `failed`; lần hai không báo lỗi c) Job không báo lỗi, D chờ thử lại (ADR-0006) |
| TC-144 | I | `email_outbox` có dòng `sent`, `failed`, `expired` tạo cách đây 33 ngày và 1 dòng `failed` tạo cách đây 31 ngày | Chạy job dọn 2 lần | 3 dòng quá 32 ngày bị xóa; dòng 31 ngày còn; lần 2 không xóa thêm (BR-36) |

## Vòng 16: nguồn IP trên Render và đổi tên miền email (ADR-0004, ADR-0007)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-145 | M | Web + BFF đã deploy lên Render; bật tạm endpoint trả lại header IP (chỉ bật bằng biến môi trường); 2 mạng có IP công khai khác nhau (wifi, 4G) | a) Từ mạng 1 gọi endpoint không kèm header lạ b) Từ mạng 1 gọi kèm `X-Forwarded-For: 9.9.9.9`, `CF-Connecting-IP: 9.9.9.9`, `True-Client-IP: 9.9.9.9` c) Lặp a, b từ mạng 2 d) Tắt endpoint, gọi lại | a), c) Ghi lại vị trí trong `X-Forwarded-For` và các header có IP thật của mạng gọi b) Có ít nhất một nguồn vẫn ra IP thật dù gửi `9.9.9.9`; nguồn đó thành cấu hình `TRUSTED_PROXY_HOPS`, ghi vào ADR-0004; không có nguồn nào thì giữ phần tử ngoài cùng bên phải và ghi rủi ro d) Endpoint trả 404 |
| TC-146 | M | Tên miền T2 đã xác minh trên Resend bên cạnh tên miền đang dùng T1; trong outbox có 1 email thông báo đang chờ | Đổi `EMAIL_FROM` sang địa chỉ thuộc T2 trong secret của Render, deploy lại (không sửa code, không chạy migration); đăng ký `x@learnops.test`; chờ email đang chờ được gửi | Email đăng ký và email đang chờ đều tới, người gửi thuộc T2, link trong email mở được (gốc lấy từ `APP_BASE_URL`); kiểm header email thấy SPF và DKIM `pass` (ADR-0007) |

## Vòng 17: nhóm API xác thực (Lộc chốt 20/12/2026)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-147 | I | `a@learnops.test` đã có tài khoản; `new@learnops.test` chưa có | Với mỗi email: đăng ký, chờ worker gửi, gõ mã sai 5 lần, rồi gõ lần 6 | Hai email nhận cùng chuỗi phản hồi: 400 `invalid_code` với số lần còn lại giảm dần, rồi 423; A không nhận mã nào, mật khẩu và phiên của A không đổi |
| TC-148 | I | Email E chưa có tài khoản, giả lập đồng hồ | a) Gõ đúng mã ở phút 14:50, đặt mật khẩu ở phút 20 b) Lần khác: đặt mật khẩu sau khi gõ đúng mã 15 phút 1 giây c) Gõ lại mã đã dùng d) Dùng lại vé đã tạo tài khoản e) Đọc DB | a) Tạo tài khoản, tự đăng nhập b), c), d) 410 `link_expired` e) Chỉ có hash của vé |
| TC-149 | I | A đăng nhập từ IP 1 cách đây 5 phút | a) Đổi mật khẩu, gõ sai mật khẩu cũ 5 lần, lần 6 gõ đúng b) Đăng nhập đúng mật khẩu từ IP 1, rồi từ IP 2 c) Gọi API khác bằng phiên hiện tại d) Sau 15 phút: xác thực lại bằng mật khẩu sai 1 lần rồi đúng, đổi mật khẩu | a) 5 lần đầu 400, lần 6 nhận 423 b) IP 1 nhận 423, IP 2 đăng nhập được c) Vẫn dùng bình thường d) Lần sai nhận 401, không bị khóa lại; lần đúng nhận 204 và đổi được |
| TC-150 | I | Email E chưa có tài khoản; đăng ký rồi bấm Gửi lại, có link L1 (cũ) và L2 | a) Kiểm L1 b) Đặt mật khẩu bằng L1 c) Kiểm L2 d) Kiểm lại L1 | a) 200 b) Tạo tài khoản c) 409 `already_registered` d) 410 `link_expired` |
| TC-151 | I | Từ IP 1, trong 1 phút | Gửi 30 request trộn 5 API (kiểm link đăng ký, kiểm link đặt lại, nhập mã, hoàn tất đăng ký, hoàn tất đặt lại) rồi gửi request thứ 31 | 30 lần đầu trả lỗi nghiệp vụ bình thường; lần 31 trả 429 + `Retry-After`; IP 2 không bị ảnh hưởng |
| TC-152 | I | Có link đăng ký, link đặt lại còn hạn; A đăng nhập | Đặt mật khẩu 7, 8, 128, 129 ký tự ở đăng ký, đặt lại và đổi mật khẩu | 7 và 129 ký tự: 400 `validation_failed`, link chưa bị dùng; 8 và 128 ký tự: được nhận |
| TC-153 | I | Đăng nhập A, access token vừa hết hạn; API đổi token xong nhưng giả lập mất phản hồi về BFF | a) Gửi request, rồi gửi lại b) Gửi tiếp token cũ lần nữa | a) Lần đầu báo lỗi tạm thời; lần sau nhận `reused`, phiên bị thu hồi, về trang đăng nhập, nháp còn nguyên; BFF ghi log cả hai lần b) 401 `expired`, vẫn chỉ 1 email cảnh báo |

## Vòng 18: lộ trình mẫu (FR-16)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-154 | I | A để giao diện tiếng Việt, B tiếng Anh | Mỗi người gọi danh sách mẫu; gọi lại khi chưa đăng nhập | Mỗi người thấy đủ 6 mẫu theo ngôn ngữ của mình, kèm tuần và mục; số tuần, số mục khớp nội dung; chưa đăng nhập thì 401 |
| TC-155 | I | Đăng nhập A | Dùng mẫu `devops` 2 lần, rồi mở từng lộ trình; B mở lộ trình của A | Có 2 lộ trình độc lập, đủ tuần và mục đúng thứ tự, mọi mục `todo`, 0%; link và mô tả của từng mục khớp mẫu theo ngôn ngữ người tạo; B nhận 404 |
| TC-156 | I | A và B cùng dùng mẫu `devops` | A đổi tên tuần 1, xóa tuần 2, tích xong 1 mục; xem lại danh sách mẫu và lộ trình của B; A đổi giao diện sang tiếng Anh | Mẫu và lộ trình của B không đổi; phần trăm của A tính đúng (BR-21); lộ trình của A vẫn giữ tiếng Việt |
| TC-157 | I | Đăng nhập A | a) Dùng mẫu `khong-co` b) Giả lập DB lỗi khi đang ghi mục | a) 404 `not_found` b) 500; không còn dòng `roadmaps`, `weeks`, `items` nào của lần đó |
| TC-158 | E | Tài khoản mới, chưa có lộ trình | Mở Tổng quan, bấm "Chọn lộ trình mẫu", mở một ga để xem trước, bấm đúp "Lên tàu" | Mở đúng lộ trình mới; chỉ tạo 1 lộ trình; làm hết được bằng bàn phím; axe không báo lỗi |
| TC-159 | U | Các file mẫu trong mã nguồn | Kiểm mọi mẫu ở cả hai ngôn ngữ | Mã mẫu không trùng; ≤ 12 tuần, ≤ 60 mục, không tuần rỗng; tên tuần ≤ 100, tên mục ≤ 200 ký tự; link là `https`, kể cả link trong mô tả; mô tả ≤ 10.000 ký tự; bản Việt và Anh cùng số tuần, số mục, cùng link |

## Vòng 19: chỗ hở trong STRIDE đăng nhập (Lộc duyệt 21/12/2026)

TC-79 sửa cùng vòng: đo 100 lần trên **một** email sẽ chạm giới hạn 3 email/giờ mỗi địa chỉ nên phản hồi đổi giữa chừng; đổi sang hai nhóm email, mỗi email thử 1 lần. Phép đo thời gian (TC-79, TC-160) chạy trong môi trường riêng đã nới các giới hạn khác (BR-24, BR-29, BR-37, BR-40) và dùng khóa test của Turnstile, để chỉ còn đúng một biến là email có tài khoản hay không.

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-160 | I | 100 email đã có tài khoản (tạo thẳng trong DB) và 100 email chưa có. Môi trường đo riêng (DB riêng, không chạy chung TC khác): tài khoản tối đa (BR-37) ≥ 300; tắt giới hạn theo IP (BR-40) và 10 email/giờ mỗi IP (BR-24); hạn mức email (BR-29) ≥ 500/ngày; Turnstile dùng khóa test luôn qua của Cloudflare; email đi vào nơi gửi giả (không gọi mạng ngoài); mỗi email chỉ thử 1 lần để không chạm khóa 5 lần, Turnstile sau 3 lần, 3 email/giờ mỗi địa chỉ | a) Đăng nhập sai mật khẩu bằng từng email b) Gửi quên mật khẩu cho từng email | a) Cùng mã và nội dung lỗi; trung vị thời gian phản hồi chênh < 50 ms (email không có tài khoản vẫn chạy băm mật khẩu giả) b) Cùng mã và nội dung; trung vị chênh < 50 ms (email gửi qua hàng đợi, không gửi trong request) |
| TC-161 | I | Có link đăng ký và link đặt lại còn hạn; bật đọc log của BFF và API | Mở 2 link trên trình duyệt (`/signup/set-password?token=...` và `/reset-password?token=...`, BFF gọi tiếp `GET /api/auth/signup/links/{token}` và `GET /api/auth/password-reset/links/{token}`), rồi quét toàn bộ log như TC-75 | Log của BFF che token trên query string, log của API che token trên đường dẫn (vd `/api/auth/signup/links/***`); không dòng log nào chứa chuỗi token, kể cả log truy cập của framework |

## Vòng 20: tranh chấp khi đưa mục vào tuần đang bị xóa

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-162 | I | Lộ trình có tuần 1, tuần 2 (tuần 2 có 2 mục), tuần 3 có mục M; mục N trong thùng rác, tuần cũ của N là tuần 2 | Chạy song song nhiều lần, mỗi lần với (b) xóa tuần 2 chọn "chuyển mục sang tuần 1": (a1) chuyển M vào tuần 2; (a2) thêm mục mới vào tuần 2; (a3) khôi phục N từ Thùng rác. Lặp riêng: (c) xóa tuần 1 chuyển mục sang tuần 2 đồng thời với xóa tuần 2 chuyển mục sang tuần 1 | Sau mỗi lần chạy không mục nào chưa xóa nằm trong tuần đã xóa, phần trăm lộ trình đúng (BR-21). (a1) chuyển xong trước thì M theo sang tuần 1, xóa xong trước thì chuyển trả 400 và M ở lại tuần 3; (a2) thêm xong trước thì mục mới theo sang tuần 1, xóa xong trước thì thêm trả 404; (a3) khôi phục xong trước thì N theo sang tuần 1, xóa xong trước thì N tự về cuối tuần liền trước còn tồn tại (tuần 1), không lỗi; (c) không có lỗi kẹt chéo (40P01): một lần 200, lần kia 404 hoặc 409 |
| TC-163 | I | Mục M có 2 ghi chú và 1 lỗi gắn vào; lộ trình L có mục N gắn 1 ghi chú; tuần W có mục P gắn 1 lỗi | (a) Xóa M rồi Hoàn tác trong hạn; (b) xóa L rồi Hoàn tác; (c) xóa W chọn "bỏ vào thùng rác" rồi Hoàn tác; (d) xóa M, trong hạn đổi ghi chú thứ nhất sang mục khác và xóa ghi chú thứ hai, rồi Hoàn tác; (e) xóa M, để quá hạn, khôi phục M từ Thùng rác | (a), (b), (c) mục trở lại, liên kết gắn lại đúng mục cũ, `unlinked_batch_id`, `prev_item_id`, `unlinked_at` xóa trắng, `updated_at` và phiên bản của ghi chú/lỗi không đổi; (d) chỉ lỗi được gắn lại, ghi chú đã đổi mục giữ mục mới, ghi chú đã xóa không bị đụng; (e) M trở lại nhưng ghi chú/lỗi không tự gắn lại (FR-13) |
| TC-164 | I | Ghi chú phiên bản 7; giả lập mất phản hồi sau khi API đã lưu (phiên bản 8) | Trình duyệt gửi lại đúng nội dung đó với phiên bản 7 | 200 kèm phiên bản 8, không hiện hộp xung đột, không ghi nhật ký ghi đè; gửi nội dung khác với phiên bản 7 thì vẫn 409 |
| TC-165 | I | Mục M chưa xóa | Chạy song song nhiều lần: (a) tạo ghi chú, tạo lỗi, hoặc tự lưu ghi chú/lỗi đổi sang gắn M; (b) xóa M | Không còn ghi chú/lỗi đang sống nào trỏ vào M đã xóa: hoặc lưu trước rồi bị gỡ liên kết (đếm trong `unlinkedNotes`, `unlinkedErrorLogs`), hoặc lưu sau: tạo mới nhận 400, tự lưu thì lưu nội dung và bỏ liên kết (TC-175, TC-189); không có lỗi kẹt chéo (deadlock) |
| TC-166 | I | Chưa có tag `docker`, `k8s`; tag `cu` không còn lỗi nào dùng | (a) Hai lỗi cùng lưu đồng thời với tag `Docker`; (b) hai lỗi lưu đồng thời với tag `[k8s, docker]` và `[docker, k8s]`; (c) lưu lỗi gắn tag `cu` đúng lúc job dọn tag chạy | (a), (b) cả hai lưu được (không 500, không deadlock), mỗi tag chỉ 1 dòng, gắn vào cả hai lỗi; (c) lỗi lưu được và gắn tag `cu` (dùng lại nếu job chưa xóa, tạo lại nếu đã xóa), job không xóa tag đang được gắn |
| TC-167 | I | Đầu tháng UTC đã gửi 2.901 email (các ngày trước, chưa chạm 100/ngày hôm nay); hàng đợi có 1 link đăng ký, 1 thông báo xóa tài khoản, 1 email đặt lại mật khẩu, 1 cảnh báo token bị dùng lại | Chạy worker gửi; rồi đặt số đã gửi trong tháng thành 3.000 và chạy lại; rồi sang tháng mới | 2.901: chỉ gửi đặt lại mật khẩu và cảnh báo, link đăng ký và thông báo xóa chờ (không tính lượt); 3.000: không gửi gì, thông báo dời sang ngày sau, email có link chờ tới lúc quá hạn; tháng mới: gửi lại bình thường (BR-29) |

## Vòng 24: tuần, mục học và ghi chú (Lộc chốt 25/12/2026)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-168 | I | Lộ trình có 3 tuần, tuần 2 tên "Docker" phiên bản 4 | a) Chèn tuần ở vị trí 2 b) Bỏ trống vị trí c) Vị trí 0; vị trí 9; tên 101 ký tự; thiếu `structureVersion`; `structureVersion` âm | a) Tuần mới số 2, "Docker" thành số 3, giữ tên và phiên bản 4; `structureVersion` tăng 1 b) Vào cuối c) 400 cả năm, không tuần nào được thêm |
| TC-169 | I | A có L1 sửa hôm qua, L2 sửa hôm nay; L1 có 3 mục, 2 xong | Lần lượt trên L1: thêm tuần, đổi tên tuần, thêm mục, tích mục; trước mỗi lần sửa L2 để L2 lên đầu | Sau mỗi thao tác L1 đứng đầu danh sách; lúc đầu 2/3 mục xong ra 66%, không làm tròn lên |
| TC-170 | I | Mục M gắn 2 ghi chú (1 không tiêu đề), 1 lỗi có hiện tượng 5.000 ký tự, 1 ghi chú trong thùng rác | Mở M | Trả 2 ghi chú, mới sửa trước; ghi chú không tiêu đề hiện dòng đầu; hiện tượng cắt còn 200 ký tự; không có ghi chú trong thùng rác |
| TC-171 | I | Mục M đang `todo`, có mô tả và link; tuần W | a) Sang `done`, đổi tên kèm `done`, rồi về `todo` b) Gửi mô tả và link là `null`; lần khác bỏ hai trường này c) Gửi lại đúng tên, trạng thái đang lưu của M và tên của W, cả khi phiên bản đã cũ d) Chỉ gửi `version`; `title: null`; `status: null`; trạng thái lạ; thiếu `version`; đổi tên W mà thiếu hẳn `name` | a) Ngày hoàn thành ghi lúc sang `done`, giữ nguyên khi gửi lại `done`, xóa trắng khi về `todo` b) `null` thì xóa trắng, bỏ trường thì giữ nguyên c) 200, phiên bản, nhật ký và thứ tự lộ trình không đổi d) 400 cả sáu, tên của W giữ nguyên |
| TC-172 | I | Đăng nhập A | Tạo và tự lưu ghi chú tiếng Việt có tiêu đề + nội dung đúng 204.800 byte, rồi 204.801 byte | 204.800 lưu được; 204.801 trả 413 kèm `limitBytes: 204800`, DB không đổi |
| TC-173 | I | A có 5 ghi chú, 3 cái cùng thời điểm sửa; mục M của B | a) Lấy từng trang `limit=2` tới hết b) `limit` 0 và 51; con trỏ hỏng; `itemId` sai dạng; từ khóa 201 ký tự c) Lọc theo M của B, theo mục trong thùng rác | a) Đủ 5, không lặp, không sót b) 400 cả năm c) 200, danh sách rỗng |
| TC-174 | I | A có ghi chú "Docker, node.js", "Cách cài C#" | Tìm `dock`, `node`, `C#`, `#`, `a & b`, `(test`, `foo:bar`, `it's` | `dock`, `node` ra ghi chú đầu; `C#` chỉ ra ghi chú thứ hai và không ra vì từ "Cách"; `#` rỗng; không từ khóa nào gây 500 |
| TC-175 | I | Ghi chú N gắn mục M, tab đang mở N | a) Xóa M ở tab khác, tự lưu N kèm `itemId` M, rồi Hoàn tác xóa M trong hạn b) Xóa N, xóa M, khôi phục N, rồi tự lưu N kèm M c) Tự lưu N với `itemId` của người khác d) N cũng đã xóa thì tự lưu | a) 200, nội dung đã lưu, `itemId: null`; Hoàn tác xong N gắn lại M b) 200, bỏ liên kết c) 200, `itemId: null`, giống mục không tồn tại d) 404 |
| TC-176 | I | Lộ trình có 2 tuần, mỗi tuần 2 mục | Chạy song song nhiều lần: thêm 2 mục vào cùng tuần; đổi tên tuần, sửa mục, thêm tuần và xóa lộ trình cùng lúc | Không kẹt chéo, không 500; hai mục mới có vị trí khác nhau; sửa sau khi lộ trình đã xóa nhận 404 |
| TC-177 | I | Đăng nhập A | Gửi ký tự NUL trong tên tuần, tên mục, tiêu đề ghi chú, từ khóa tìm; rồi trong mô tả mục và nội dung ghi chú | Tên, tiêu đề, từ khóa: bỏ ký tự đó và xử lý bình thường; mô tả và nội dung: 400; không có 500 |

## Vòng 25: cấu trúc lộ trình, nhật ký lỗi, thùng rác, tổng quan (Lộc chốt 26/12/2026)

TC-189 đến TC-198 chứng minh 12 quyết định của vòng 25; TC-199 đến TC-202 thêm sau khi soát spec.

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-178 | I | Lộ trình L có tuần 1 (M1, M2, M3), tuần 2 (P1, P2); M2 phiên bản 3; lộ trình khác có tuần X | a) Chuyển M2 lên vị trí 1 trong tuần 1 b) Chuyển M2 sang tuần 2 vị trí 3 c) Với M1 và phiên bản hiện tại: vị trí 0; vị trí 3 của tuần 1 (còn 2 mục); tuần đích là X, tuần ở thùng rác, tuần của B; thiếu `version` d) Chuyển M2 về tuần 1 với phiên bản cũ | a) Thứ tự M2, M1, M3; phiên bản M2 tăng 1 b) M2 cuối tuần 2; tuần 1 còn M1, M3 đánh số 1, 2; phiên bản và ngày sửa của các mục khác không đổi c) 400 cả sáu, cùng câu báo cho ba tuần đích sai d) 409, thứ tự không đổi |
| TC-179 | I | Tuần 1 và tuần 2 mỗi tuần 3 mục | Chạy song song nhiều lần: chuyển một mục tuần 1 sang tuần 2 cùng lúc chuyển một mục tuần 2 sang tuần 1, xóa một mục khác của tuần 1, thêm mục vào tuần 2 | Không kẹt chéo, không 500; sau mỗi lần, vị trí trong từng tuần là 1 đến n, không trùng, không hở |
| TC-180 | I | Lộ trình 3 tuần, tuần 3 tên "Docker" phiên bản 4 | a) Chuyển tuần 3 lên vị trí 1 b) Chuyển tiếp "Docker" xuống vị trí 2 với `structureVersion` cũ c) Đổi tên "Docker" với phiên bản 4 d) Vị trí 0; vị trí 4 với `structureVersion` hiện tại; thiếu `structureVersion` | a) "Docker" thành tuần 1, hai tuần kia thành 2, 3; `structureVersion` tăng 1; lộ trình lên đầu danh sách b) 409, thứ tự không đổi c) 200, không bị 409 vì đổi thứ tự không tăng phiên bản tuần d) 400 cả ba |
| TC-181 | I | L1 sửa hôm qua, L2 sửa hôm nay; L1 có tuần W và mục M đã vào thùng rác từ trước | a) Xóa L1 rồi Hoàn tác trong hạn b) Xóa L1 lần nữa, để quá hạn, khôi phục từ Thùng rác | Cả hai: W và M vẫn ở thùng rác, các tuần và mục khác của L1 trở lại; sau a) L1 vẫn đứng sau L2 |
| TC-182 | I | Đăng nhập A, chưa có tag | a) Tạo lỗi với tag ` Docker `, `docker`, rỗng, `EF-Core` b) 10 tag khác nhau sau khi gộp trùng; 11 tag; tag 30 ký tự; tag 31 ký tự | a) Lỗi có đúng 2 tag `docker`, `ef-core` b) 10 tag và tag 30 ký tự lưu được; 11 tag và tag 31 ký tự trả 400, không tạo lỗi, không tạo tag |
| TC-183 | I | A có tag `ef-core` (3 lỗi), `efcore` (1 lỗi), `ef_a` (chỉ trên lỗi ở thùng rác), `ef-cu` (không còn lỗi nào); B có `ef-b` | a) Gợi ý với `EF` b) Với `ef_`, `%` c) `limit` 0 và 21; `prefix` 31 ký tự | a) `ef-core` 3, `efcore` 1, `ef_a` 0; không có `ef-cu`, `ef-b` b) `ef_` chỉ ra `ef_a`; `%` rỗng c) 400 cả ba |
| TC-184 | I | Lỗi E phiên bản 5 có tag `cors`; hai tab cùng mở E | a) Tab 1 lưu nội dung và tag mới b) Tab 2 lưu nội dung khác với phiên bản 5 c) Hai tab lưu cùng lúc với cùng phiên bản, chạy nhiều lần | a) Phiên bản 6, tag là đúng danh sách vừa gửi b) 409, nội dung và tag của tab 1 giữ nguyên, không có cách ghi đè c) Đúng một lần được lưu, lần kia 409; nội dung và tag cùng thuộc một lần lưu |
| TC-185 | I | Lỗi E có 2 tag, gắn mục M, sửa hôm qua | a) Xóa E rồi Hoàn tác trong hạn b) Hai lần xóa E cùng lúc c) Đọc nhật ký hoạt động và log | a) E về đúng vị trí cũ, đủ 2 tag, vẫn gắn M, phiên bản không đổi b) Một lần thành công, một lần 404, chỉ một lô xóa c) Không chứa nội dung của E |
| TC-186 | I | A xóa riêng mục M của lộ trình L, sau đó xóa L (còn 3 tuần, 5 mục), rồi xóa ghi chú N; B có 1 ghi chú ở thùng rác | a) Mở Thùng rác b) Lấy từng trang `limit=1` tới hết c) `type` lạ, con trỏ hỏng | a) Đúng 3 dòng theo thứ tự N, L, M; L có `childCount` 5; không hiện từng tuần, mục con; ngày xóa hẳn = ngày xóa + 30 ngày b) Đủ 3, không lặp, không sót c) 400 cả hai |
| TC-187 | I | L ở thùng rác, có tuần, mục, lịch sử, mục M gắn ghi chú N lúc xóa; L2 đang dùng | a) Xóa vĩnh viễn L b) Xóa vĩnh viễn L lần nữa c) Xóa vĩnh viễn L2 | a) L cùng tuần, mục, lịch sử biến mất khỏi DB; N còn và không gắn mục nào; nhật ký còn một dòng xóa vĩnh viễn b), c) 404; L2 không đổi |
| TC-188 | I | L1: tuần 1 có 1 mục đã xong, tuần 2 có 1 xong 1 chưa, tuần 3 chưa có mục, thêm một tuần và một mục đã xong ở thùng rác; L2 xong hết; L3 chưa có mục; B có lộ trình riêng | Gọi API Tổng quan | L1: 66%, tuần hiện tại là tuần 2 và có đủ 2 mục, tuần 1 `done`, tuần 3 `empty` với phần trăm `null`; L2: 100%, tuần hiện tại `null`; L3: phần trăm và tuần hiện tại `null`; không có dữ liệu của B, không có tuần hay mục ở thùng rác |
| TC-189 | I | Lỗi E gắn mục M, có tag `cors`, tab đang mở E | a) Xóa M ở tab khác, tự lưu E kèm `itemId` M và nội dung mới, rồi Hoàn tác xóa M trong hạn b) Tự lưu E với `itemId` của người khác c) E cũng đã xóa thì tự lưu | a) 200, nội dung và tag đã lưu, `itemId: null`; Hoàn tác xong E gắn lại M b) 200, `itemId: null`, giống mục không tồn tại c) 404 |
| TC-190 | I | Lỗi E phiên bản 3 có 2 tag; mục M ở tuần 2 vị trí 1, phiên bản 4; tuần 3 của lộ trình có `structureVersion` 6; tất cả sửa hôm qua | a) Tự lưu E y hệt, tag đảo thứ tự, với phiên bản 3 rồi phiên bản 2 b) Chuyển M về tuần 2 vị trí 1, với phiên bản 4 rồi 3 c) Chuyển tuần 3 về vị trí 3, với `structureVersion` 6 rồi 5 | Cả sáu lần 200 kèm phiên bản hiện tại (3, 4, 6); ngày sửa, thứ tự và nhật ký hoạt động không đổi |
| TC-191 | I | Đăng nhập A | a) Tạo lỗi có hiện tượng 200 ký tự và 201 ký tự, xem danh sách và chi tiết b) Tạo lỗi không có trường `tags` c) Tự lưu lỗi đang có 2 tag: thiếu `tags`; `tags: null`; `tags: []` | a) Danh sách trả 200 ký tự cho cả hai; chi tiết trả đủ b) 201, không có tag c) 400, 400, tag còn nguyên; `[]` trả 200 và bỏ hết tag |
| TC-192 | I | Lộ trình L có 3 tuần, tuần 2 có mục M | Mỗi ý bắt đầu lại, mọi lời gọi trong hạn: a) Xóa tuần 2, thêm một tuần, rồi Hoàn tác b) Xóa M, xóa tuần 2, rồi Hoàn tác xóa M c) Xóa tuần 2, Hoàn tác hai lần d) Như c) nhưng lần hai gọi sau khi quá hạn đ) Xóa tuần 2, gửi hai lần Hoàn tác cùng lúc | a), b) 409 `undo_conflict`, dữ liệu không đổi, vẫn khôi phục được từ Thùng rác c), d), đ) 204 cả hai lần; chỉ một lần ghi DB, một dòng nhật ký khôi phục |
| TC-193 | I | Lộ trình L còn sống nhưng mọi tuần đã xóa; mục M đã xóa riêng từ trước | a) Khôi phục M b) Thêm một tuần rồi khôi phục M | a) 409 `week_required`, M vẫn ở thùng rác, không tự tạo tuần b) 200, M ở tuần vừa thêm |
| TC-194 | I | Lộ trình L có 3 tuần, 5 mục; xóa riêng 1 mục, rồi xóa L | a) Mở Thùng rác, xem dòng của L b) Xóa vĩnh viễn, rồi khôi phục, một tuần và một mục đi cùng lô của L c) Xóa vĩnh viễn mục đã xóa riêng d) Xóa vĩnh viễn L | a) `childCount` 4, `purgeWeekCount` 3, `purgeItemCount` 5 b) 404 cả bốn, không đổi DB c) 204 d) 204, 3 tuần và 4 mục còn lại biến mất |
| TC-195 | I | Lộ trình có tuần 1 (M1, M2, M3), tuần 2 (P1, P2), tuần 3 | a) Xóa M1, để quá hạn, khôi phục từ Thùng rác b) Xóa tuần 2 cùng mục, để quá hạn, khôi phục c) Đổi một tuần sang vị trí khác với `structureVersion` lấy trước khi khôi phục | a) Thứ tự M2, M3, M1 b) Tuần 2 thành tuần cuối, P1 rồi P2 c) 409 |
| TC-196 | I | Đồng hồ máy chủ 26/12/2026 10:00 giờ Việt Nam; lỗi tạo lúc 20/12 00:00:00 và 19/12 23:59:59 giờ Việt Nam | a) Gọi API Tổng quan b) Đặt giờ 27/12 00:00 rồi gọi lại | a) 1 b) 0 |
| TC-197 | I | Tuần 1 còn mục chưa xong, tuần 2 xong hết, tuần 3 xong một nửa | Gọi API Tổng quan | Tuần 1 `current`, tuần 2 `done` với 100%, tuần 3 `todo` với 50% |
| TC-198 | I | Tuần 1 có K; tuần 2 có M1, M2, M3, M4; xóa tuần 2, chọn chuyển mục sang tuần 1; lộ trình còn tuần khác là T | Trong hạn: đổi tên M1, chuyển M2 sang T, xóa M3, tích xong M4; rồi Hoàn tác xóa tuần | 204; tuần 2 về vị trí cũ với M1, M4 đánh số 1, 2, giữ tên mới và trạng thái xong; M2 vẫn ở T; M3 vẫn ở thùng rác; tuần 1 chỉ còn K |
| TC-199 | I | Tuần 1 có M1, M2, M3 | a) Xóa M3, xóa M2, rồi Hoàn tác xóa M3, rồi Hoàn tác xóa M2, đều trong hạn b) Xóa M1, chuyển M3 sang tuần khác, rồi Hoàn tác xóa M1 | a) Sau lần đầu: M1, M3 ở vị trí 1, 2; sau lần hai: M1, M2, M3 b) M1, M2 ở vị trí 1, 2. Vị trí luôn liền từ 1 đến n |
| TC-200 | I | Ghi chú N và lỗi E gắn mục M; M vừa bị xóa | Trong hạn, chạy đan xen theo cả hai thứ tự: tự lưu N, E kèm `itemId` M; Hoàn tác xóa M | Cả hai thứ tự: N, E có nội dung mới và vẫn gắn M; không kẹt chéo |
| TC-201 | I | A chưa có lộ trình, có 2 lỗi tạo hôm nay | Gọi API Tổng quan | 200, `roadmaps` rỗng, `errorLogsLast7Days` = 2 |
| TC-202 | I | Mục M ở tuần 2, phiên bản 3, đang mở ở tab 2 | a) Tab 1 xóa tuần 2, chuyển mục sang tuần 1; tab 2 lưu tên mới của M với phiên bản 3 b) Hoàn tác xóa tuần; tab 2 lưu với phiên bản 4 c) Tab 2 tải lại rồi lưu | a), b) 409 `version_conflict` kèm phiên bản hiện tại (4, rồi 5), tên M không đổi c) 200 |

## Vòng 32: bài tập về nhà (FR-17, Lộc chốt 28/12/2026)

| TC | Tầng | Tiền điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-212 | U+I | Mẫu có bài tập ở tuần 1, tiêu chí 1 gắn mục 2 | a) Dùng mẫu b) Đọc danh sách mẫu c) Nạp mẫu có tiêu chí trỏ mục không có, đề rỗng, link `http`, hai bản ngôn ngữ khác link | a) Đủ đề, gợi ý, tiêu chí; tiêu chí 1 gắn đúng mục 2 b) Không kèm đề và bài mẫu c) API không khởi động, nói rõ mẫu nào sai (BR-54) |
| TC-213 | I | L có 3 tuần, tuần 1 có bài tập 2 tiêu chí | Nộp khi: thiếu link, link trống, `http`, `javascript:`, quá 2.000 ký tự, thiếu phiên bản, mới tích 1 trong 2 | 400 nêu đúng chỗ thiếu, DB không đổi, tuần 2 và 3 vẫn đóng (BR-52) |
| TC-214 | I | Như TC-213, đã tích đủ | Nộp link `https` | Lưu giờ nộp, tuần 2 và 3 mở, `updated_at` của lộ trình đổi (BR-50) |
| TC-215 | I | Tuần 1 và 2 có bài tập chưa nộp; tuần 2 có một mục đã xong từ trước | a) Chuyển mục tuần 2, 3 sang xong b) Bỏ tích, chuyển sang đang làm, sửa tên, thêm ghi chú c) Tích xong mục tuần 1 | a) 409 `week_locked`, mục không đổi, chi tiết mục chỉ về bài tập tuần 1 b), c) Thành công (BR-51) |
| TC-216 | I | Chưa xong mục nào | Tích đủ tiêu chí rồi nộp | Nộp được, phần trăm vẫn 0 |
| TC-217 | I | Đã nộp từ 5 phút trước | a) Nộp lại đúng link với phiên bản cũ b) Đổi link c) Xóa trắng link | a) 200, phiên bản không tăng b) Link mới, giờ nộp cũ, tuần sau vẫn mở c) 400 |
| TC-218 | I | Tuần 1 có bài tập chưa nộp | Chuyển tuần 1 xuống vị trí 2 | Tuần đứng đầu mở, tuần đứng thứ ba đóng (BR-50) |
| TC-219 | I | Bài tập của A | B đọc, sửa, tích, nộp, xóa, thêm vào tuần của A, hoàn tác, khôi phục, xóa vĩnh viễn; A gắn tiêu chí vào mục của B | B luôn nhận 404, dữ liệu của A không đổi; A nhận 400 (NFR-02) |
| TC-220 | I | Bài tập mở ở hai tab | a) Hai tab tích hai ô khác nhau b) Tab 1 sửa đề và tiêu chí, tab 2 gửi bản cũ c) Hai tab cùng nộp hai link | a) Cả hai dấu tích còn b) Tab 2 nhận 409 kèm phiên bản hiện tại; dấu tích của dòng giữ lại không mất c) Một tab 200, một tab 409 (BR-23) |
| TC-221 | I | Tuần 1 có bài tập đang làm dở | a) Xóa tuần, hoàn tác b) Xóa lộ trình, khôi phục | Lúc đã xóa: 404, tuần còn lại mở. Sau đó: đề, tiêu chí, dấu tích, link như trước khi xóa |
| TC-222 | I | Lộ trình không có bài tập | Mở lộ trình | Mọi tuần mở |
| TC-223 | I | Tuần 1 có bài tập | a) Thêm bài tập thứ hai b) Xóa rồi hoàn tác c) Xóa, thêm bài mới, khôi phục bài cũ d) Xóa cả tuần khi đang có bài tập đã xóa riêng e) Xóa vĩnh viễn f) Job chạy khi quá 30 ngày | a) 409 `homework_exists` b) Bài về đủ, tuần sau đóng lại c) 409, bài cũ vẫn ở Thùng rác d) Bài đã xóa riêng ẩn theo tuần, tuần về thì hiện lại e), f) Mất hẳn cùng tiêu chí, bài khác còn nguyên |
| TC-224 | I | Tuần 1 có bài tập | a) Xong hết mục tuần 1, chưa nộp b) Nộp khi tuần 1 còn một mục c) Xong hết tuần 2 d) Xong nốt mục bỏ qua | Tuần hiện tại lần lượt là: a) tuần 1 b) tuần 2 c) tuần 1 d) không còn tuần nào (BR-50) |

## Vòng 33: chọn và học nhiều khóa (FR-18)

| Mã | Tầng | Điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-225 | E | Có khóa chưa học, đang học, tạm dừng, đã xong | Từ trang Ghi chú bấm "Khóa học" | Một chạm tới trang; mỗi khóa ghi đúng trạng thái; thanh dưới điện thoại vẫn đủ bốn mục |
| TC-226 | E | 6 khóa mẫu | a) Lọc Ngoại ngữ b) Thêm trình độ và số tuần c) Gõ "tieng nhat" d) Lọc không khớp khóa nào | a, b) Chỉ còn khóa khớp mọi điều kiện c) Ra Tiếng Nhật d) Nói không có khóa khớp, có nút bỏ lọc |
| TC-227 | I | a) Chưa học khóa X b) Đang học X c) Hai yêu cầu cùng lúc d) X đang tạm dừng e) X nằm trong Thùng rác | Lên tàu khóa X | a) 201, lộ trình mới b) 200, trả lộ trình đang có c) Chỉ một lộ trình được tạo d) 200, X đang học trở lại e) 201, bản trong Thùng rác không đổi (BR-56) |
| TC-228 | I | Đang học X được 40% | a) Bắt đầu lại b) Lỗi giữa chừng | a) Lộ trình mới 0%; lộ trình cũ tạm dừng, vẫn 40% b) Không tạo gì, lộ trình cũ vẫn đang học |
| TC-229 | I | Tuần hiện tại lần lượt: có mục đang làm; chỉ có mục chưa làm; hết mục, chưa nộp bài; khóa đã xong; khóa chưa có mục | Đọc bài nên học tiếp | Mục đang làm đầu tiên; mục chưa làm đầu tiên; bài tập; không có; không có (BR-57) |
| TC-230 | E | Đang mở bài của khóa A, khóa B đang học | a) Đổi sang B bằng chuột, bàn phím và ở màn 360 px b) B vừa bị xóa ở tab khác | a) Tới bài nên học tiếp của B trong hai chạm; Esc đóng danh sách và trả con trỏ về nút b) Báo khóa không còn, tải lại danh sách |
| TC-231 | I+E | Đang học X được 40% | a) Tạm dừng b) Hoàn tác c) Tạm dừng rồi bấm "Học tiếp" d) Tạm dừng hai lần | a) X rời Tổng quan và nút đổi khóa, vẫn 40%, thứ tự danh sách không đổi b, c) X đang học trở lại d) 200, thời điểm tạm dừng giữ nguyên (BR-58) |
| TC-232 | I | Lộ trình của A | B tạm dừng, học tiếp, bắt đầu lại | 404, dữ liệu của A không đổi (NFR-02) |
| TC-233 | I+E | Chưa học khóa X | a) Xem thử một bài b) Mã khóa hoặc số thứ tự bài không có | a) Đọc được mô tả và link, không tạo lộ trình, không có ô tích b) 404 |
| TC-234 | E | 3 khóa đang học, 1 khóa đã xong | a) Mở Tổng quan b) Lên tàu khóa thứ tư | a) Một bản đồ của khóa sửa gần nhất, hai dòng gọn cho hai khóa kia b) Lộ trình được tạo và có một câu nhắc (BR-59) |
| TC-235 | I | Lộ trình cũ: tạo từ mẫu còn nhật ký; tạo từ mẫu không còn nhật ký; tự tạo | Chạy migration | Có mã mẫu; không có mã; không có mã. Tên và tiến độ không đổi (BR-55) |

## Vòng 34: màn chơi trong bài học (FR-19, Lộc chốt 29/12/2026)

| Mã | Tầng | Điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-236 | I | Bài có màn chơi, chưa chơi | Lưu một lượt rồi mở lại bài | Thấy kết quả và đường ray vừa lưu; bài vẫn "chưa làm" (BR-61) |
| TC-237 | I | Đã lưu một lượt | a) Gửi lại cùng mã b) Chơi thêm 20 lượt | a) Vẫn một lượt, giữ kết quả đầu b) Còn 20 lượt mới nhất, bài trả lượt cuối (BR-62, BR-63) |
| TC-238 | I | Bài của A | a) B lưu lượt chơi b) Bài không có màn chơi c) B dùng lại mã lượt của A | 404, không lưu gì (NFR-02) |
| TC-239 | I | Bài có màn chơi | Gửi thiếu kết quả, mã trùng, số lần sai ngoài 0 đến 99, đường ray ngoài 0 đến 100 | 400 đúng trường sai, không lưu |
| TC-240 | I | Bài đã có lượt chơi | a) Cho vào thùng rác rồi lưu thêm b) Khôi phục c) Xóa hẳn | a) 404 b) Còn nguyên lượt cũ c) Lượt chơi mất theo |

## Vòng 37: giới hạn theo IP cho làm mới phiên và quên mật khẩu (BR-40, Lộc đồng ý giữ hai số 29/12/2026)

| Mã | Tầng | Điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-241 | I | Phiên đang sống ở IP khác; từ IP 1 trong 1 phút | a) Gửi 60 lần `POST /api/auth/refresh` từ IP 1, rồi gửi lần 61; sau đó gửi từ IP 2 b) Sau khi IP 1 đã chạm ngưỡng 60 lần/phút, gửi refresh token hợp lệ của phiên đang sống từ IP 1, rồi gửi lại đúng token đó từ IP 2 | a) 60 lần đầu không bị 429; lần 61 trả 429 `rate_limited` kèm `Retry-After` và `retryAfterSeconds` ≥ 1; IP 2 vẫn làm mới bình thường (BR-40) b) Lần gửi từ IP 1 trả 429 `rate_limited`, phiên không bị thu hồi, không gửi email cảnh báo; token cũ vẫn đổi được 200 từ IP 2 |
| TC-242 | I | Tài khoản A đã có; từ IP 1 trong 1 phút | Gửi 10 lần `POST /api/auth/password-reset` từ IP 1 (email chưa có tài khoản nên không xếp outbox, tránh chạm BR-24), rồi gửi lần 11 với email của A; sau đó gửi email của A từ IP 2 | 10 lần đầu trả 202 (không bị 429); lần 11 trả 429 `rate_limited` kèm `Retry-After` và `retryAfterSeconds` ≥ 1 (phân biệt với BR-24 trả 202 trung tính và BR-29 trả `email_quota_exhausted`), không xếp outbox; IP 2 trả 202 và xếp outbox bình thường (BR-40) |

## Vòng 38: thẻ Hôm nay và mục tiêu ngày (FR-21, 29/12/2026)

| Mã | Tầng | Điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-243 | U+I | Có bài xong, bài tập đã nộp và lượt ôn trước mốc 4:00 sáng theo múi giờ IANA | Gọi `/api/today?tz=...` lúc 03:59:59 rồi 04:00:00; gửi thiếu `tz`, `UTC+7`, tên múi giờ Windows | 03:59:59 vẫn tính vào ngày học cũ; 04:00:00 chuyển sang ngày học mới và tiến độ về 0; `tz` sai trả 400 `validation_failed` (BR-71) |
| TC-244 | U+I | Múi giờ `America/New_York` vào ngày đổi giờ mùa xuân (08/03/2026) và mùa thu (01/11/2026) | Kiểm khung ngày học quanh 03:59 và 04:00 địa phương | Ngày đổi giờ mùa xuân dài 23 giờ, mùa thu dài 25 giờ; bài hoàn thành lúc 03:15 EDT thuộc ngày học trước, tới 04:00 EDT sang ngày mới (BR-71) |
| TC-245 | I | Người dùng B có lộ trình, bài đã xong, thẻ đến hạn và lỗi cũ | Người dùng A gọi `/api/today?tz=Asia%2FHo_Chi_Minh` | A thấy tiến độ 0 và cả ba việc đều `null`, không lộ dữ liệu của B (NFR-02) |
| TC-246 | I | Có một mục học chưa xong | Tích xong, bỏ tích, rồi tích lại trong cùng ngày học | Sau tích lần 1: `itemsDone = 1`; sau bỏ tích: `itemsDone = 0`; sau tích lại: `itemsDone = 1`, không cộng hai lần (BR-70) |
| TC-247 | U+I | Đăng nhập A, mục tiêu mặc định 1 | Gửi `dailyGoal` bằng 0, 4, -1; gửi 2, 3, 1; xuất dữ liệu cá nhân; thử ghi DB `0` và `4` | 0, 4, -1 trả 400 ở trường `dailyGoal`; DB từ chối bởi ràng buộc CHECK; 1, 2, 3 lưu 204, cập nhật `goalReached` và có trong `account.json` (BR-70) |
| TC-248 | E | Trình duyệt Chromium 360px và WebKit 1280px, sáng và tối | Đủ 3 việc, thiếu từng việc, không còn việc, đổi mục tiêu, `/api/today` lỗi 503 | Việc không có bị ẩn; hết việc hiện lời khen ngắn và gợi ý; nút cao ≥ 44px, không cuộn ngang, axe sạch; lỗi 503 không làm hỏng phần còn lại của Tổng quan (FR-21) |

## Vòng 39: Ôn tập theo ngày học 4:00 sáng (BR-65, BR-71, Lộc đồng ý 29/12/2026)

| Mã | Tầng | Điều kiện | Bước | Kết quả mong đợi |
|---|---|---|---|---|
| TC-249 | I | Chấm một thẻ mới lúc 03:55 giờ Việt Nam | Gọi `/api/review/due` lúc 03:59:59 và 04:00:00 với `tz` Việt Nam, không có `tz`, và New York; gửi `tz=UTC+7` | 03:59:59: đã ôn 1, còn 9 thẻ mới; 04:00:00 ở Việt Nam và khi không gửi `tz`: 0 và 10; New York vẫn 1 và 9; `tz` sai trả 400 `validation_failed` |
