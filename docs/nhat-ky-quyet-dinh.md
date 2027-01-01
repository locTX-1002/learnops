# Nhật ký quyết định của SRS

Mỗi vòng ghi câu hỏi nảy ra và điều Lộc chốt, mới nhất ở cuối. Quy tắc đang áp dụng nằm ở [SRS](srs.md); file này chỉ để tra vì sao và từ khi nào. Vòng 10 không có trong bản gốc.

## Vòng 1 (16/12/2026)

- thêm quên mật khẩu (FR-10); nhiều lộ trình; ghi chú/lỗi gắn tùy chọn 1 mục học; hết 100 MB thì từ chối file; PDF scan từ chối; hạn mức đặt lại 0:00 UTC+7; giữ giả định 1, 3, 4.
- Lộc đổi: giao diện **song ngữ Việt/Anh** (FR-11).
- Mở lại sau đó theo quy tắc "luôn hỏi xóa mềm hay cứng": xóa nội dung → **xóa mềm + thùng rác 30 ngày** (FR-13); xóa tài khoản → **xóa mềm 7 ngày** (FR-09); có nhật ký xóa.
- Phiên đăng nhập mở lại sau khi tra chuẩn mới: **BFF theo RFC 10017**, phiên 7 ngày không dùng / tối đa 30 ngày, xoay vòng refresh token, trang thiết bị + email cảnh báo (FR-12), passkey (Should), kiểm mật khẩu lộ (Must), chưa làm DBSC và TOTP.

## Vòng 2 (16/12/2026)

- Lộc đồng ý hết: xóa mục học giữ ghi chú/lỗi, chỉ gỡ liên kết;
- tài khoản OAuth đặt được mật khẩu qua email;
- đổi mật khẩu gộp vào FR-10;
- chưa cho đổi email;
- hạn mức AI bằng **token** (thanh %, kiểm trước khi gọi, số câu theo độ dài 3–10);
- lưu câu hỏi đã sinh;
- .docx giữ tiêu đề/danh sách;
- dashboard không biểu đồ;
- giữ con số NFR;
- ngôn ngữ mặc định theo trình duyệt, lưu cookie + tài khoản;
- email theo ngôn ngữ tài khoản, câu hỏi AI theo ngôn ngữ ghi chú.

## Vòng 3–4 (16/12/2026)

"lộ trình luôn thay đổi": Lộc chọn kiểu (A) sửa tay + tự tính lại + lịch sử; không làm tự dời lịch, AI gợi ý lộ trình, đồng bộ từ kho học. Đồng ý hết 8 câu: lịch sử chỉ xem; phần trăm theo số mục bằng nhau, "đang làm" = 0; tự đánh số tuần; kéo thả + menu bàn phím; xóa tuần xóa mềm, mặc định chuyển mục sang tuần trước; tuần rỗng ghi "chưa có mục"; chống ghi đè bằng optimistic concurrency → FR-14.

## Vòng 5 (16/12/2026)

- kiểm lại bằng danh sách kiểm yêu cầu, Lộc đồng ý hết 12 câu: chống zip bomb (50 MB / 1.000 file);
- tự lưu ghi chú 2 giây + cảnh báo đóng tab;
- chống ghi đè cho ghi chú (hiện 2 bản) và lỗi;
- tìm kiếm ghi chú full-text;
- đăng xuất thường;
- giới hạn gửi email 3/giờ/email, 10/giờ/IP;
- FR-15 tải toàn bộ dữ liệu + trang chính sách quyền riêng tư;
- AI tạm ngưng khi hết gói free toàn hệ thống;
- NFR-06 chất lượng AI, NFR-07 log, NFR-08 WCAG 2.2 AA;
- gộp nhật ký xóa và lịch sử lộ trình thành một bảng;
- giữ vị trí FR-14 (đã đứng sau FR-03).

## Vòng 6 (16/12/2026)

Lộc đồng ý: giới hạn 60 lần/phút cho API tạo/sửa (NFR-02); NFR-09 trình duyệt và màn hình. Không còn câu hở → **duyệt v1.0**.

## Vòng 7 (16/12/2026)

Đọc lại toàn bộ bản 1.0, Lộc đồng ý hết: chia 3 đợt phát hành (mục 2.5) vì 15 FR vượt ~70 giờ của tuần 2–8; tách nhật ký hoạt động (xóa cùng tài khoản) và log hệ thống (id ẩn danh, 30 ngày); BR-28 xuất zip theo streaming; khóa đăng nhập theo tài khoản + IP, chỉ khóa mật khẩu; đánh số lại test case (TC-01..TC-77) → **v1.1**.

## Vòng 8 (16/12/2026)

- Kiểm 3 lớp (máy kiểm, ISO/IEC/IEEE 29148 + tra gói free, viết test case đợt 1), Lộc đồng ý hết 11 câu: FR-10 lên đợt 1 (đợt 1 không có quên mật khẩu là mất tài khoản);
- AI phải đồng ý trước, tắt được, chặn EEA/Thụy Sĩ/Anh vì điều khoản gói free Gemini (BR-32);
- hạn mức email toàn hệ thống (BR-29);
- NFR-01 cho phép request đầu sau khi ngủ ≤ 10 giây;
- kiểm phiên bản theo từng tuần/mục;
- tìm không dấu;
- link xác minh 24 giờ, không tự đăng nhập, đăng ký trùng không lộ email;
- trường mục học, quy tắc tag, trường unique;
- khôi phục mục khi tuần trong thùng rác;
- nháp khi mất mạng + 2 nút xung đột;
- TC-63 dời sang đợt 2 → **v1.2**.

## Vòng 9 (17/12/2026)

Câu hỏi nảy ra khi vẽ ERD 0.1, Lộc đồng ý hết 6 câu: thiết bị mới = cookie thiết bị dài hạn (BR-33); tiêu đề ghi chú tùy chọn ≤ 200 ký tự, trống thì hiện dòng đầu (BR-34); số lỗi 7 ngày theo ngày tạo; nguyên nhân gốc và cách sửa là markdown (BR-35); câu hỏi AI cũ giữ lại, gắn nhãn khi ghi chú đã sửa; dữ liệu hệ thống xóa cứng bằng job theo hạn giữ (BR-36). Thêm TC-89..TC-94 → **v1.3**.

## Vòng 11 (17/12/2026)

Câu hỏi nảy ra khi viết C4 + ADR, Lộc đồng ý hết 5 câu: tối đa 50 tài khoản, đủ thì đóng đăng ký (BR-37); job nền chạy bằng Container Apps Job (đổi sang GitHub Actions ở ADR-0006) 15 phút/lần, email gửi ngay sau commit; BFF giữ token mã hóa trong schema `bff` riêng, access token 5 phút mang id phiên; kho file Cloudflare R2; chặn sinh câu hỏi trùng (409). Thêm TC-95, TC-96 → **v1.4**. Lộc dặn thêm: cẩn thận bảo mật và mã độc khi cài công cụ.

## Vòng 12 (17/12/2026)

Lộc phát hiện SRS thiếu luồng chính và sơ đồ, đồng ý hết 4 câu: thêm luồng UC-01..UC-10 (chính, phụ, lỗi, mỗi nhánh trỏ test case) cho mọi FR đợt 1; sơ đồ use case, swimlane 6 luồng, tuần tự 3 luồng, trạng thái 3 đối tượng ở `docs/so-do/`; ghi W2 sáng/tối vào FR-11 (BR-38, TC-97) → **v1.5**. Danh sách kiểm yêu cầu thêm mục kiểm "đủ loại nội dung".

## Vòng 13 (17/12/2026)

- Lộc soát lại vòng 11–12 theo quy tắc của repo và cho phép sửa: ADR-0001 cho BFF chạm schema `bff`;
- BR-20 viết lại theo cơ chế DB thật (không cần partial index hiện tại, dùng lại tag);
- ADR-0004 truyền IP thật;
- ADR-0003 làm mới token một lần mỗi phiên;
- 3 user DB;
- FK ghép cho bảng con của ghi chú;
- TC-88 chọn tuần liền trước;
- sơ đồ bối cảnh đưa vào mục 2.1 làm nguồn duy nhất;
- đánh lại số mục 4–6;
- thêm TC-65d, TC-98..TC-102;
- vẽ lại swimlane và sơ đồ tuần tự → **v1.6**.

## Vòng 14 (17/12/2026)

- Lộc soát sâu sau vòng 13, đồng ý mọi đề xuất (Q1–Q7, hoàn tác theo phương án a): outbox không lưu token, worker tạo link lúc gửi, yêu cầu có hạn và email có link không dời ngày (BR-29);
- giới hạn 50 chỉ đếm tài khoản đã xác minh, tài khoản chưa xác minh xóa sau 48 giờ, đăng ký lại thì gửi link mới (BR-36, BR-37, BR-39);
- giới hạn theo IP cho đăng nhập/đăng ký, IPv6 gộp /64 (BR-40);
- link chỉ nhận http/https (BR-30, BR-41);
- hoàn tác xóa tuần đưa mục đã chuyển về tuần cũ (UC-04 A2);
- `last_seen_at` ghi tối đa 5 phút/lần (BR-17);
- Identity dùng store tự viết, EF Core migration là công cụ duy nhất (ADR-0002, ADR-0003);
- sửa 2 user story FR-01, FR-11;
- thêm TC-103..TC-112 → **v1.7**.
- Rủi ro còn lại ghi để Lộc theo dõi: người khác đăng ký trước bằng email của bạn rồi bạn bấm link xác minh mà không đăng ký thì tài khoản mang mật khẩu của họ;
- email xác minh có dòng "nếu bạn không đăng ký, bỏ qua email này" và BR-39 cho chủ email đăng ký lại để ghi đè.

## Vòng 15 (17/12/2026)

- Lộc review sau vòng 14, hỏi "app thông thường xử lý thế nào" và chọn ưu tiên tiện lợi;
- đồng ý hết: đăng ký kiểu **xác minh email trước** (nhập email → link hoặc mã 6 số → đặt mật khẩu → tự đăng nhập), thay BR-39 của vòng 14 vì BR-39 cũ cho kẻ xấu ghi đè mật khẩu tài khoản chưa xác minh;
- bỏ trạng thái "chưa xác minh" và job xóa sau 48 giờ;
- đổi quyết định vòng 8 "xác minh xong không tự đăng nhập" thành tự đăng nhập (an toàn vì người đặt mật khẩu là người mở được email);
- xóa vào thùng rác không hỏi lại, chỉ có Hoàn tác (vẫn xóa mềm 30 ngày; hỏi lại chỉ khi phải chọn hoặc không quay lại được);
- thông báo Hoàn tác dừng đếm khi rê chuột/focus;
- bị khóa có nút đặt lại mật khẩu;
- đặt lại mật khẩu xong tự đăng nhập;
- hết phiên đăng nhập lại thì quay về trang cũ;
- Tổng quan trống có nút tạo lộ trình đầu tiên;
- phiên tối đa 90 ngày (thay 30);
- hoàn tác nhớ vị trí cũ, máy chủ kiểm hạn 10 giây;
- khóa đăng nhập theo dải IPv6 /64;
- sau đó soát tiện dụng theo vai người dùng, làm luôn 5 điểm ít công: gửi lại có đếm ngược 60 giây + nhắc spam, yêu cầu mật khẩu hiện ngay khi gõ, thông báo xung đột có nút Tải lại và giữ phần đang nhập (BR-42), tạo lỗi/ghi chú từ mục học tự gắn mục, đăng ký trùng email đang chờ xóa trả lời trung tính;
- theo đề xuất về U6–U10: bản ghi lỗi tự lưu và danh sách tuần hiện tại trên Tổng quan (đợt 1), ô tìm chung Ctrl/⌘+K và dán ảnh (đợt 2), thanh công cụ markdown (đợt 3);
- Lộc hỏi "đang làm dở thoát ra có mất không" → BR-43 rời trang không mất việc đang làm (nhớ đăng ký chờ mã, lộ trình lưu từng thao tác, tìm/lọc trong địa chỉ trang, xác thực lại tại chỗ, sinh AI chạy tiếp ở máy chủ);
- soát điểm mù: Neon free chỉ giữ 6 giờ lịch sử nên tự sao lưu 7 ngày (ADR-0005), thêm NFR-10 cảnh báo vận hành, BR-44 quy tắc múi giờ;
- review độc lập bằng một reviewer khác: vá mã 6 số (tính sai theo email, gửi lại hủy mã cũ, HMAC: BR-45), khóa đăng nhập theo email + IP kể cả email không tồn tại, đủ chỗ trả cùng câu cho mọi email, link GET không tiêu thụ, nháp gắn tài khoản và xử lý khi đăng xuất, cảnh báo khi sao lưu cũ hơn 36 giờ, chính sách ghi hạn giữ email người chưa đăng ký;
- Lộc đồng ý thêm Cloudflare Turnstile (BR-46) và để riêng 30 email/ngày cho đặt lại mật khẩu (BR-29);
- Lộc đồng ý đếm giới hạn tần suất trong RAM, API tối đa 1 bản ở đợt 1 (BR-47);
- Lộc chọn Render làm nơi chạy (ADR-0006): NFR-01 nới request đầu sau khi ngủ thành 90 giây, job nền chạy mỗi giờ trên GitHub Actions, NFR-10 thêm giờ chạy Render và cảnh báo job ngừng;
- Render free chỉ giữ log 7 ngày nên Lộc đồng ý hạ NFR-07 từ 30 xuống 7 ngày;
- theo review ngoài, Lộc đồng ý cho job gửi email thông báo không có token đã đến hạn (email dời sang ngày mới không phải chờ ai mở app) và bỏ khóa DB khi làm mới token (single-flight trong BFF 1 bản, ADR-0003) → **v1.8**.
- Rủi ro "người khác đăng ký trước bằng email của bạn" ghi ở vòng 14 không còn.

## Vòng 16 (18/12/2026)

- Xử lý các việc còn treo sau tuần 1, Lộc chọn tên miền is-a.dev và yêu cầu đổi được về sau: tên miền gửi email là tên miền con `<tên>.is-a.dev`, Lộc tự viết PR, đổi tên miền hay nhà cung cấp chỉ bằng cấu hình (ADR-0007, TC-146);
- Render free chặn SMTP nên chỉ gửi qua HTTPS API;
- nguồn IP thật trên Render chưa có tài liệu, chốt bằng TC-145 ở tuần 2 (ADR-0004);
- đã tra cấu hình máy free 0,1 CPU/512 MB, Healthchecks.io free 20 check, Resend có `Idempotency-Key` (ADR-0006).
- Không đổi FR, BR, NFR.

## Vòng 17 (20/12/2026)

- Đối chiếu 12 API xác thực với SRS, ERD, ADR, Lộc đồng ý cả 7 điểm: bước nhập mã không lộ email đã có tài khoản (BR-45);
- vé đặt mật khẩu 15 phút từ lúc gõ đúng mã (BR-45);
- đổi mật khẩu tính chung bộ đếm khóa với đăng nhập (FR-10);
- link đăng ký cũ vẫn dùng được sau khi gửi lại (BR-39);
- 30 lần/phút mỗi IP cho các API dùng link, mã, vé (BR-40);
- mật khẩu tối đa 128 ký tự (BR-01);
- chấp nhận phải đăng nhập lại khi mất phản hồi lúc làm mới token (ADR-0003).
- Thêm TC-147..TC-153 → **v1.10**.

## Vòng 18 (20/12/2026)

Lộc muốn kết hợp web với roadmap và đồng ý thêm lộ trình mẫu vào đợt 1: FR-16, BR-48, UC-11, TC-154..TC-159; mẫu là file đi kèm API nên ERD không đổi. Để đợt sau: dán markdown để tạo lộ trình (đợt 2), bản đồ dạng cây có quan hệ học trước/học sau (đợt 3), AI gợi ý lộ trình (sau phần AI) → **v1.11**.

## Vòng 19 (21/12/2026)

Duyệt cụm 2 (STRIDE, SRS v1.9–v1.11, ERD 0.10, lộ trình mẫu), Lộc duyệt cả 4 mục: chấp nhận 5 rủi ro trong STRIDE; thêm TC-160 (thời gian phản hồi của đăng nhập và quên mật khẩu không lộ email có tài khoản) và TC-161 (log không chứa token trên đường dẫn của 2 API kiểm link) → **v1.12**.

## Vòng 20 (21/12/2026)

- Review 34 API còn lại: chuyển, thêm, khôi phục mục chỉ kiểm phiên bản của mục, còn xóa tuần kiểm phiên bản của lộ trình, nên chạy cùng lúc thì mục có thể rơi vào tuần vừa xóa mà không thuộc lô xóa nào (mất khỏi giao diện nhưng vẫn tính vào phần trăm).
- BR-23 thêm khóa dòng tuần; thêm TC-162.
- Review độc lập thêm: khóa `FOR UPDATE` theo thứ tự id, khóa dòng mục khi gắn ghi chú/lỗi, cập nhật có điều kiện rồi đọc lại để phân biệt 404/409;
- Hoàn tác gắn lại liên kết ghi chú/lỗi đã gỡ (trước đây spec hoàn tác hứa mà ERD không lưu được: ERD 0.11 thêm cột);
- TC-163…166. Soát lại phần sửa: thêm cột `unlinked_at` (hạn hoàn tác không dựa vào `updated_at`), BR-36 dọn liên kết chờ hoàn tác, thứ tự khóa chung có tag, xóa mục trước khi gỡ liên kết → **v1.13**, chờ Lộc duyệt.

## Vòng 21 (21/12/2026)

- Lộc duyệt các câu chờ quyết: chọn A cho cả năm câu.
- Trần email tháng: BR-29 thêm 3.000/tháng, 100 email cuối tháng chỉ dành cho đặt lại mật khẩu và cảnh báo bảo mật (TC-167, code ở PR #14).
- Repo còn private nên không bật được branch protection: giữ quy ước CI xanh mới merge, kiểm CI trước khi báo PR sẵn sàng.
- BR-23 khóa dòng tuần và Hoàn tác gắn lại liên kết (ERD 0.11) giữ như bản nháp.
- BR-30 mô tả mục học ≤ 10.000 ký tự.
- Duyệt ADR-0007 và hình C4 0.4.
- Review độc lập thêm: BR-23 ghi rõ xóa tuần khóa lộ trình trước (không kẹt chéo khi xóa tuần ngược chiều), TC-162 tách kết quả theo từng thao tác.

## Vòng 22 (22/12/2026)

- Đối chiếu tài liệu với code, Lộc duyệt sửa cho đúng: BR-29 ghi "còn dưới 100 email của tháng" trong khi `EmailQuota` chặn email đăng ký và thông báo khi `đã gửi + đang gửi ≥ 2.900`, tức còn 100 email trở xuống; ADR-0007 và `EmailPolicy` cũng tính như code.
- Sửa chữ BR-29 thành "còn 100 email trở xuống", không đổi hành vi.
- Đổi mật khẩu khi đang đăng nhập nay vô hiệu link đặt lại mật khẩu còn hạn và hủy email đặt lại đang chờ gửi, như hoàn tất đặt lại mật khẩu (FR-10): ASP.NET Core Identity và Django cũng làm token đặt lại mất hiệu lực khi mật khẩu đổi.
- Email báo "mật khẩu đã đổi" để đợt 2 cùng email báo thiết bị mới.

## Vòng 23 (25/12/2026)

Chuẩn bị code phần lộ trình, Lộc duyệt 2 câu: BR-21 làm tròn phần trăm xuống số nguyên (199/200 ra 99%); danh sách lộ trình xếp theo lần sửa gần nhất, tính cả sửa tuần và mục → **v1.15**.

## Vòng 24 (25/12/2026)

Soát 10 spec tuần, mục học và ghi chú trước khi code, Lộc duyệt 10 spec và chốt 3 câu → **v1.16**:

- Tìm ghi chú khớp cả phần đầu của từ, vì gõ dở "dock" mà không ra "Docker" thì khó dùng.
- Tự lưu ghi chú khi mục học đã bị xóa: vẫn lưu nội dung và bỏ liên kết. Trước đó mọi lần tự lưu sau khi xóa mục đều bị từ chối.
- Lưu mà không đổi gì (tuần, mục, ghi chú): báo thành công, không tăng phiên bản, không ghi nhật ký, giống đổi tên lộ trình.
- Đổi tên tuần mà thiếu hẳn trường tên: báo lỗi, để một lỗi ở giao diện không xóa mất tên tuần. Muốn xóa tên thì gửi rỗng. Chốt khi soát code, SRS không đổi.

## Vòng 25 (26/12/2026)

Soát 18 spec còn lại (cấu trúc lộ trình, nhật ký lỗi, thùng rác, tổng quan), Lộc chốt 12 câu → **v1.17**, ERD 0.14:

- Tự lưu bản ghi lỗi khi mục học đã xóa: vẫn lưu và bỏ liên kết, giống ghi chú.
- Lưu bản ghi lỗi, chuyển mục hoặc tuần mà không đổi gì: báo thành công, không ghi DB.
- Danh sách lỗi chỉ trả 200 ký tự đầu của hiện tượng.
- Tự lưu bản ghi lỗi thiếu danh sách tag: báo lỗi, để một lỗi ở giao diện không xóa mất tag. Tạo mới thì được bỏ trống.
- Thêm index cho danh sách lỗi xếp theo lần sửa gần nhất.
- Không hoàn tác được vì cấu trúc lộ trình đã đổi: mã lỗi riêng `undo_conflict`. Lô đã hoàn tác nhận ra bằng nhật ký hoạt động, không thêm cột.
- Khôi phục mục học khi lộ trình không còn tuần nào: từ chối, không tự tạo tuần.
- Xóa vĩnh viễn chỉ nhận dòng đang hiện trong Thùng rác; hộp hỏi lại nêu tên và số tuần, số mục sẽ mất, không bắt gõ lại tên.
- Khôi phục tuần hoặc mục từ Thùng rác: đưa về cuối. Chỉ Hoàn tác mới trả về vị trí cũ.
- "Lỗi 7 ngày" là 7 ngày lịch giờ Việt Nam, gồm hôm nay.
- Tuần đứng sau tuần hiện tại mà đã xong hết thì hiện là đã xong.
- Hoàn tác xóa tuần khi vài mục đã bị sửa ở tab khác: hoàn tác phần còn hợp lệ, giữ các mục đã sửa.
- Xóa tuần chuyển mục sang tuần khác, hoặc hoàn tác việc đó: tăng phiên bản của mục. Tab đang sửa mục bị báo xung đột dù nội dung chưa đổi, đổi lại người dùng biết mục đã sang tuần khác.

## Vòng 26 (26/12/2026)

Làm job dọn dữ liệu, Lộc chốt 1 câu → **v1.18**: giữ nhật ký gửi email 32 ngày thay vì 30. Hạn mức 3.000 email mỗi tháng đếm từ bảng này, nên giữ 30 ngày thì ngày 31 đếm thiếu email của ngày mùng 1.

## Vòng 27 (26/12/2026)

Lộc xem trang mẫu 3D và form tạo tài khoản → **v1.19**, ERD 0.15:

- Thêm tên hiển thị, bắt buộc khi tạo tài khoản. Câu "Bạn muốn học gì trước?" trong trang mẫu để đợt sau.
- Duyệt trang mẫu 3D làm căn cứ dựng trang giới thiệu, đăng nhập và đăng ký.
- Job gửi email báo lỗi khi sai khóa dịch vụ gửi hoặc không giải mã được nội dung, để không bỏ sót. Lỗi tạm thời thì không báo.
- Tên từ 1 đến 50 ký tự, được trùng, đổi được trong Cài đặt. Đăng nhập Google/GitHub (đợt 2) thì lấy tên bên đó, không có thì lấy phần trước `@` của email.

## Vòng 28 (27/12/2026)

Làm lịch chạy job và cảnh báo vận hành, Lộc chốt 5 câu → **v1.20**, ERD 0.16, sửa ADR-0002, ADR-0005, ADR-0006:

- Thêm bảng `job_runs` ghi kết quả từng lần chạy, xóa cứng sau 32 ngày.
- API biết sao lưu đã cũ bằng cách đọc `job_runs`, không đọc R2, để Render không giữ khóa R2.
- User sao lưu chỉ đọc dữ liệu, thêm đúng quyền thêm dòng vào `job_runs`.
- Giờ compute của Neon và giờ chạy Render kiểm tay mỗi tháng, không đưa khóa quản trị lên GitHub.
- Việc khẩn gồm job ngừng quá 3 giờ và sao lưu cũ hơn 36 giờ: gửi ngay dù hôm đó đã có email gộp, mỗi loại tối đa một email mỗi ngày.

Cùng ngày, Lộc chốt: đổi mật khẩu khi đã đăng nhập quá 10 phút thì dùng luôn mật khẩu hiện tại vừa gõ để xác thực lại, người dùng chỉ gõ một lần.

## Vòng 29 (28/12/2026)

Dùng thử bản chạy thật, Lộc thấy lộ trình mẫu chưa có tài liệu: 64 trong 82 mục chỉ có tên → **v1.21**:

- Mỗi mục trong mẫu có link chính, mô tả ngắn và 1–2 link đọc thêm, đủ tiếng Việt và tiếng Anh.
- Làm Fullstack .NET trước để duyệt cách viết, rồi mới làm DevOps và AI Engineer.
- Lộ trình đã tạo từ mẫu cũ không tự đổi theo (BR-48).

## Vòng 30 (28/12/2026)

Dùng bản chạy thật, Lộc không thấy tài liệu ở đâu và không rõ Ghi chú, Nhật ký lỗi để làm gì → **v1.22**:

- Mục học mở ra tại chỗ ở Tổng quan và trang lộ trình, không phải sang trang khác.
- Đầu trang Ghi chú và Nhật ký lỗi có lời giới thiệu; chưa có bản ghi nào thì kèm một ví dụ.

## Vòng 32 (28/12/2026)

Muốn học xong mỗi tuần phải làm bài rồi mới đi tiếp, Lộc đồng ý cả 4 đề xuất về bài tập → **v1.24**, ERD 0.17:

- Bài tập không tính vào phần trăm, tuần chỉ hiện "Chưa nộp bài", để tiến độ cũ không nhảy số.
- Xóa bài tập là xóa mềm, có Hoàn tác, giữ 30 ngày trong Thùng rác.
- Khóa tuần sau ở cả máy chủ lẫn giao diện, vì chỉ khóa ở giao diện thì tab cũ vẫn tích được.
- Muốn bỏ khóa thì xóa bài tập của tuần đó, không thêm cài đặt.

## Vòng 33 (28/12/2026)

Đang học một khóa thì Lộc không xem hay chuyển sang khóa khác được, và không thấy trang tổng để chọn khóa → **v1.25**, ERD 0.18:

- Mục "Khóa học" thay mục "Lộ trình" trên thanh chính, gộp khóa của bạn và sân ga vào một trang. Để cả hai mục thì hai trang gần giống nhau, dễ nhầm.
- Không giới hạn số khóa học cùng lúc, chỉ nhắc nhẹ từ khóa thứ tư.
- Lên tàu khóa đang học thì về bài đang dở. "Bắt đầu lại" tạo lộ trình mới và tạm dừng lộ trình cũ, không xóa.

## Vòng 34 (29/12/2026)

Lộc thấy học vẫn dễ chán vì vào bài chỉ có đọc rồi tích. Sau khi chơi thử màn "Kẻ đường ray" → **v1.26**, ERD 0.19:

- Màn chơi nằm ngay đầu bài, trên phần bài giảng, bỏ qua được.
- Chơi xong không tự tích bài, để luật nộp bài tập mở tuần giữ nguyên.
- Lưu kết quả từng câu và đường ray đã kẻ. Chơi lại thì đường ray mới thay đường ray cũ, kết quả cũ vẫn giữ.

## Vòng 36 (29/12/2026)

Lộc chốt 5 câu hỏi về ôn thẻ ngắt quãng (FR-20) → **v1.28**, ERD 0.20:

- Mỗi lượt ôn 5 câu. Mỗi ngày tối đa 10 thẻ mới, thẻ đến hạn không giới hạn.
- Bấm "Quên" thì 10 phút sau hỏi lại, thay cho mốc khoảng 580 phút của công thức gốc.
- Câu thử nhanh chỉ lấy từ khóa có sẵn, không lấy từ bài tự tạo.
- Chưa thêm "Ôn tập" lên thanh chính. Vào từ Tổng quan, trang Ghi chú và ô tìm nhanh.

## Vòng 37 (29/12/2026)

Lộc đồng ý giữ hai giới hạn theo IP từ PR #123 và bổ sung vào BR-40 → **v1.29**:

- Làm mới phiên (`POST /api/auth/refresh`): tối đa 60 lần/phút mỗi IP; bị 429 không thu hồi phiên.
- Yêu cầu quên mật khẩu (`POST /api/auth/password-reset`): tối đa 10 lần/phút mỗi IP (áp trước giới hạn 10 email/giờ mỗi IP của BR-24).

## Vòng 38 (29/12/2026)

Lộc duyệt ba quy tắc cho thẻ "Hôm nay" và mục tiêu ngày (FR-21) → **v1.30**, ERD 0.21:

- Thẻ có tối đa ba việc: ôn thẻ đến hạn, học tiếp bài dở, gặp lại một lỗi cũ. Việc nào không có thì ẩn.
- Người học chọn mục tiêu 1, 2 hoặc 3 việc mỗi ngày, mặc định 1. Không đạt thì không trừ gì.
- Ngày mới bắt đầu lúc 4 giờ sáng theo giờ nơi người học ở.

## Vòng 39 (29/12/2026)

Lộc đồng ý ba điểm còn lại của thẻ "Hôm nay" → **v1.31**:

- Ôn tập cũng sang ngày mới lúc 4 giờ sáng theo giờ người học, thay cho 0 giờ Việt Nam, để hai nơi khớp nhau.
- Chưa thêm mục tiêu ngày vào trang Cài đặt, vì đổi ngay trên thẻ chỉ cần một lần bấm.
- Việc "gặp lại lỗi cũ" tiếp tục chọn lỗi lâu nhất chưa động tới.

## Vòng 40 (01/01/2027)

Lộc yêu cầu trang Luyện tập xếp theo khóa học, mỗi khóa là một bộ ôn riêng → **v1.32**:

- API hàng đợi thẻ nhận thêm `roadmapId` và trả số thẻ của từng khóa. Không đổi bảng dữ liệu.
- Trang Ôn thẻ bỏ hàng nút lọc theo nguồn, đổi sang thẻ lật. Đường dẫn cũ có `sourceType` hoặc `noteId` vẫn chạy.

## Vòng 41 (01/01/2027)

Lộc yêu cầu ghi chú và nhật ký lỗi phải do app tự ghi, người học không phải gõ → **v1.33**:

- Ghi chú: mỗi bài đã xong có một trang app tự ghi, rút thẳng từ bài học.
- Nhật ký lỗi: câu chơi sai và câu chấm Quên khi ôn tự vào, kèm đáp án đúng. Nhớ lại được thì sang nhóm "Đã nhớ".
- Tính lúc đọc từ dữ liệu đã có, không thêm bảng hay cột. Phần tự gõ vẫn giữ, làm phần thêm.
