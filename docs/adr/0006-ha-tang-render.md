# ADR-0006: Chạy app trên Render

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc chọn Render và duyệt, 17/12/2026) · Thay phần nơi chạy trong [ADR-0001](0001-tach-service.md) (trước là Azure Container Apps) · Liên quan: NFR-01, NFR-04, NFR-10, BR-47; [ADR-0004](0004-truyen-ip-that.md), [ADR-0005](0005-sao-luu.md), [ADR-0007](0007-ten-mien-email.md)

## Bối cảnh
- Cần nơi chạy Web + BFF (Next.js), API (.NET, Docker) và từ đợt 2 AI service (FastAPI), ngân sách 0 đồng (NFR-04). DB vẫn ở Neon, file ở Cloudflare R2.
- Gói free của Render (tra tài liệu Render 12/2026): web service ngủ sau 15 phút không có request, thức dậy mất tới khoảng 1 phút; mỗi workspace có 750 giờ chạy/tháng dùng chung cho mọi service free, hết giờ thì mọi service free bị tạm dừng tới đầu tháng sau; ổ đĩa của service mất khi ngủ; cron job và background worker **không** có gói free (cron tối thiểu 1 USD/tháng); Postgres free hết hạn sau 30 ngày (không dùng). Máy free có 0,1 CPU, 512 MB RAM (bảng compute plans của Render, tra 18/12/2026). Từ 09/2025 web service free bị chặn kết nối ra cổng SMTP 25, 465, 587 (changelog Render), nên email phải gửi qua HTTPS API (Resend), không qua SMTP.

## Phương án
1. **Render cho Web + API, job theo lịch chạy trên GitHub Actions** (chọn).
2. Azure Container Apps như ADR-0001 cũ: có job theo lịch, gói free theo vCPU-giây, nhưng Lộc chọn Render.
3. Render cho API, Web + BFF lên Vercel Hobby (không ngủ): API một mình chạy 24/7 cũng chỉ ~730 giờ, nằm trong 750; nhưng thêm một nền tảng và điều khoản Hobby chỉ cho dùng phi thương mại. Để dành nếu phương án 1 hết giờ (xem "Khi nào xem lại").

## Quyết định
- Web + BFF và API là 2 web service free ở vùng Singapore (gần Neon Singapore). API chạy tối đa **1 bản** (BR-47); Web + BFF cũng tối đa **1 bản** vì làm mới token dùng single-flight trong bộ nhớ (ADR-0003). AI service (đợt 2) là service thứ 3: xem lại số giờ trước khi thêm.
- **Job nền** (dọn quá hạn, xóa tài khoản quá hạn, đánh dấu email quá hạn `expired`, gửi email thông báo không chứa link hay mã đã đến hạn, gửi email cảnh báo cho Lộc) là một lệnh console trong cùng solution .NET, chạy bằng GitHub Actions **mỗi giờ** (cron UTC `17 * * * *`; không đặt ở phút 0 vì đầu giờ GitHub hay chạy trễ hoặc bỏ lịch), kết nối thẳng Neon bằng user `learnops_job`, không đánh thức Render. Mỗi giờ thay cho 15 phút vì repo private có 2.000 phút Actions/tháng và mỗi lần chạy tính tròn lên 1 phút: 15 phút/lần là ~2.880 phút, mỗi giờ là ~720 phút + sao lưu (ADR-0005).
- **Gửi email:** worker gửi email chạy trong tiến trình API.
  - Lỗi thì thử lại sau 1 và 5 phút (tối đa 3 lần tính cả lần đầu, ghi lịch thử lại vào outbox như mô tả dưới), vì link đặt lại chỉ sống 30 phút.
  - Với email có link hay mã, thử lại chỉ do API làm: API bị deploy hoặc ngủ giữa chừng thì email chờ tới lần API thức kế tiếp, quá hạn thì job đánh dấu `expired`; người dùng thấy "kiểm tra email" mà không có thư thì dùng nút "Gửi lại" (đếm ngược 60 giây, TC-120).
  - Job **không** gửi email có link hay mã (đăng ký, đặt lại mật khẩu, đã có tài khoản);
  - job chỉ gửi email thông báo không có token đã đến hạn (`new_device`, `token_reuse_alert`, `deletion_scheduled`, Lộc đồng ý 17/12), để email bị dời sang ngày mới (BR-29) hay email xếp hàng lúc API ngủ vẫn đi trong vòng 1 giờ mà không cần ai mở app.
  - API và job **nhận việc** trước khi gửi: một câu UPDATE ngắn chọn dòng bằng `FOR UPDATE SKIP LOCKED`, đặt `status = sending`, `claimed_until = now() + 2 phút`, commit ngay; không giữ transaction trong lúc gọi Resend.
  - Chỉ nhận dòng còn hạn (`expires_at > now()`) và `attempts < 3`, đang `queued`/`deferred` có `scheduled_for <= now()` hoặc đang `sending` đã quá `claimed_until`.
  - Job báo lỗi (trả mã khác 0, lần chạy trên GitHub Actions hiện đỏ) khi nhà cung cấp từ chối khóa hoặc tên miền gửi (401, 403), hoặc khi không giải mã được nội dung email: thử lại không tự hết, phải có người sửa. Lỗi tạm thời (5xx, quá giờ, hết hạn mức) thì không. Phần dọn dữ liệu vẫn chạy (Lộc chốt 26/12/2026).
  - Nhận việc thì `attempts` tăng 1 (trần 3 lần dùng chung cho API và job). Gửi xong: `sent`, `sent_at`.
  - Gửi lỗi khi `attempts` < 3: về `queued`, `scheduled_for = now() + 1 phút` (sau lần 1) hoặc `+ 5 phút` (sau lần 2), `claimed_until` trống, ghi `last_error`; đây cũng là thử lại bền (API chết giữa chừng thì job hoặc lần API thức sau nhận tiếp).
  - Một quy tắc cho `failed`: `attempts` đã 3 mà lần đó gửi lỗi, hoặc dòng `sending` quá `claimed_until` mà `attempts` đã 3.
  - Rủi ro chấp nhận: tiến trình chết sau khi Resend đã nhận mà chưa kịp ghi `sent` thì người dùng vẫn nhận email nhưng dòng thành `failed` (hoặc được nhận lại khi `attempts` < 3, gửi lại cùng `Idempotency-Key`), hạn mức ngày đếm thiếu 1.
  - Gọi Resend có timeout 30 giây, nhỏ hơn nhiều so với `claimed_until` 2 phút, để bên khác không nhận lại dòng đang gửi dở.
  - Mọi câu ghi kết quả có điều kiện `WHERE status = 'sending' AND claimed_until = giá trị đã nhận`, để không ghi đè dòng vừa bị bên khác nhận lại hay bị đánh `expired`.
  - Job chỉ đánh `expired` dòng `sending` khi cũng đã quá `claimed_until`.
  - Nội dung email dựng từ cột `payload` (dữ liệu hiển thị ghi lúc xếp hàng, không token, không mật khẩu) để API và job ra cùng một email.
  - Gửi kèm header `Idempotency-Key` = `outbox/<id dòng>` để lần nhận lại không thành email trùng.
  - Resend hỗ trợ khóa này (tài liệu Resend, tra 18/12/2026): cùng khóa và cùng nội dung trong 24 giờ thì trả lại email đã gửi, không gửi lần nữa; vì nội dung dựng lại từ `payload` nên các lần gửi lại giống hệt nhau.
  - Riêng email có link hay mã: link tạo lúc gửi nên mỗi lần một nội dung khác, khóa không chặn được trùng, chấp nhận vì trùng chỉ xảy ra khi tiến trình chết đúng lúc.
  - Hạn mức 100/ngày đếm chung từ các dòng `sent` của cả API và job; hai bên cùng gửi email cuối của ngày có thể vượt 1 email, Resend từ chối thì dòng chờ ngày sau.
- **Việc dở khi tiến trình dừng:** lần sinh câu hỏi AI còn `pending` quá 10 phút (API bị deploy hoặc dừng giữa chừng) thì API đánh dấu `failed` ngay khi người dùng bấm sinh lại (không phải chờ job), không trừ hạn mức; job mỗi giờ chỉ là lưới an toàn. Trình duyệt coi 502/503 hoặc trang HTML lạ khi Render đang đánh thức service là mất mạng: giữ nháp và thử lại có backoff (BR-43).
- **Đánh thức song song:** BFF khởi động thì gọi ngay `/health` của API, để hai service thức cùng lúc thay vì nối tiếp (~1 phút thay cho ~2 phút).
- **Không dùng ổ đĩa của service:** mọi trạng thái lưu ở Postgres, file ở R2. API không phát cookie và không dùng token provider của Identity (`AddDefaultTokenProviders`), vì token một lần đã nằm trong bảng `one_time_tokens`/`signup_requests`, nên không cần lưu bền khóa Data Protection; nếu sau này cần thì lưu ở Postgres qua migration và mã hóa bằng khóa từ biến môi trường. Bộ đếm giới hạn tần suất trong RAM mất khi ngủ là chấp nhận (BR-47).
- **API có URL công khai:** Render free không có ingress nội bộ, nên API mở ra internet. Khóa nội bộ `X-LearnOps-Internal-Key` là lớp bảo vệ chính: API từ chối 401 mọi request thiếu hoặc sai khóa (trừ `/health`), so khóa bằng phép so thời gian cố định, xoay được bằng cách nhận 2 khóa trong lúc đổi (ADR-0004, TC-136).
- **Migration:** workflow deploy chạy EF Core migration bundle bằng chuỗi kết nối chủ DB (secret GitHub, không cấp cho app) rồi mới gọi deploy hook của Render; migration lỗi thì không deploy.
- **Theo dõi giờ chạy:** NFR-10 cảnh báo khi giờ chạy trong tháng vượt 70% của 750. API ghi mốc khởi động và request cuối cùng vào DB để ước lượng thời gian thức (không có gì gọi `/health` định kỳ, vì gọi định kỳ chính là giữ app thức); số chính xác xem trên dashboard Render.
  - Cập nhật 27/12/2026 (vòng 28): không đo tự động nữa. Giờ chạy Render và giờ compute của Neon kiểm tay mỗi tháng (TC-72), để khỏi ghi DB mỗi request hoặc đưa khóa quản trị lên GitHub.
- **Cảnh báo khi job hoặc sao lưu ngừng:** cả job lẫn sao lưu đều chạy trên GitHub Actions (cùng bị tắt nếu repo public không có hoạt động 60 ngày), nên dùng 2 lớp: (1) mỗi lần chạy xong, job và sao lưu gọi một URL của Healthchecks.io (gói Hobbyist free: 20 check, mỗi check giữ 100 dòng log, tra 18/12/2026; chỉ cần 2 check; chỉ là ping, không gửi dữ liệu người dùng); tạo 2 check: job chu kỳ 1 giờ + thời gian cho phép 2 giờ (báo sau 3 giờ không ping), sao lưu chu kỳ 1 ngày + thời gian cho phép 12 giờ (báo sau 36 giờ); thiếu ping thì Healthchecks.io gửi email cho Lộc, kể cả khi không ai dùng app; (2) API kiểm lại khi có request (tối đa 1 lần/giờ) và cảnh báo qua NFR-10.
- **Phút GitHub Actions** (repo private, 2.000 phút/tháng, mỗi job tính tròn lên phút): job chạy từ image build sẵn trên GitHub Container Registry, không build lại mỗi lần, mục tiêu < 1 phút (~720 phút); sao lưu ~3 phút × 30 (~90 phút); CI ~40 lần đẩy × ~10 phút (~400 phút), Playwright đủ 3 trình duyệt chỉ chạy trên `main`, PR chỉ chạy Chromium. Tổng ~1.210 phút (~60%); NFR-10 cảnh báo phút Actions ở 85% để không kêu ngay từ đầu. Kéo image mà job vượt 1 phút thì phần job thành ~1.440 phút: khi đó giảm job xuống 2 giờ/lần.
  - Cập nhật 25/12/2026: repo đã public từ 22/12/2026 nên GitHub Actions không còn tính phút với máy chạy chuẩn. Con số ở trên là lý do lúc chọn; lịch mỗi giờ vẫn giữ.
  - Cập nhật 27/12/2026: vì không tính phút, workflow job build thẳng từ mã nguồn trên `main`, không cần image trên GitHub Container Registry; bỏ cảnh báo phút Actions.
- Deploy: tắt auto-deploy của Render; workflow trên `main` chạy CI, rồi migration, rồi mới gọi deploy hook để Render build từ Dockerfile; lỗi thì rollback về bản deploy trước trên Render.
  - Cập nhật 27/12/2026: `deploy.yml` gọi deploy hook kèm đúng commit (`ref`), API trước rồi tới web, và chờ tới khi địa chỉ thật trả đúng commit đó ở header `X-LearnOps-Version`. Render giữ bản cũ khi bản mới hỏng, nên chỉ xem "200" thì không biết deploy đã thất bại. Migration chỉ được thêm, không xóa hay đổi tên, để bản cũ vẫn chạy khi rollback.

## Ước lượng giờ chạy
| Giả định | Web + BFF | API | Tổng/tháng |
|---|---|---|---|
| Có người dùng khoảng 10 giờ/ngày, rải rác | ~300 giờ | ~300 giờ | ~600 giờ (80%) |
| Có người dùng gần như cả ngày | ~730 giờ | ~730 giờ | ~1.460 giờ, **vượt** 750 |

## Hệ quả
- Tốt: 0 đồng; Docker chạy thẳng, deploy từ GitHub; không cần quản lý máy.
- Xấu: **ai cũng giữ được app thức**: một request mỗi 14 phút vào Web hoặc API làm service không ngủ, đủ đốt hết 750 giờ và cả app dừng tới đầu tháng;
  - không chặn rẻ được (Turnstile chỉ đặt ở form; `/health` công khai cũng là một đường, nên `/health` trả ngay, không chạm DB), chỉ phát hiện qua cảnh báo 70% rồi chuyển phương án 3;
  - máy free 0,1 CPU, 512 MB có thể không đạt p95 300 ms của NFR-01: API .NET chạy Workstation GC (`DOTNET_gcServer=0`, Server GC không hợp với 0,1 CPU) và bật ReadyToRun để khởi động nhanh hơn, vẫn phải đo bằng TC-69 ở tuần 2;
  - request đầu sau khi ngủ chậm tới ~1 phút, trình duyệt chỉ thấy đang tải vì chính Web cũng ngủ (NFR-01 nới thành 90 giây);
  - 750 giờ dùng chung là rủi ro lớn nhất: dùng nhiều thì cả app dừng tới đầu tháng; job theo lịch thưa hơn (mỗi giờ); thêm GitHub Actions thành nơi chạy job;
  - log chỉ giữ 7 ngày (Render Hobby; Pro 14 ngày, Scale 30 ngày; tra tài liệu Render 17/12/2026), nên NFR-07 hạ hạn giữ log từ 30 xuống 7 ngày (Lộc đồng ý 17/12): lỗi phát hiện sau 7 ngày không còn log để tra.

## Khi nào xem lại
- Giờ chạy vượt 70% trước ngày 20 của tháng (hoặc có dấu hiệu bị giữ thức: thời gian thức tăng mà số request của người dùng thật không tăng): chuyển Web + BFF sang phương án 3 (Vercel) hoặc gộp bớt service.
- Trước khi thêm AI service (đợt 2): tính lại giờ; có thể gộp AI vào thời điểm API thức hoặc chạy theo yêu cầu.
- Repo chuyển public: Actions không giới hạn phút, có thể đưa job về 15 phút/lần.
- Đã tra 18/12/2026: cấu hình máy free (0,1 CPU, 512 MB), gói free Healthchecks.io (20 check), Resend hỗ trợ `Idempotency-Key`, Render free chặn SMTP. Tên miền gửi email: [ADR-0007](0007-ten-mien-email.md).
- NOT VERIFIED cho tới khi dựng (tuần 2): nguồn IP thật trên Render cho `TRUSTED_PROXY_HOPS` (tài liệu Render không nói, kiểm bằng TC-145, ADR-0004); service free có dùng được mạng nội bộ giữa các service không (hiện giả định gọi qua HTTPS công khai kèm khóa nội bộ); Render có API đọc số giờ đã dùng không.
