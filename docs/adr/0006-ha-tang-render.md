# ADR-0006: Chạy app trên Render

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc chọn Render, 17/12/2026; chờ review chi tiết) · Thay phần nơi chạy trong [ADR-0001](0001-tach-service.md) (trước là Azure Container Apps) · Liên quan: NFR-01, NFR-04, NFR-10, BR-47; [ADR-0004](0004-truyen-ip-that.md), [ADR-0005](0005-sao-luu.md)

## Bối cảnh
- Cần nơi chạy Web + BFF (Next.js), API (.NET, Docker) và từ đợt 2 AI service (FastAPI), ngân sách 0 đồng (NFR-04). DB vẫn ở Neon, file ở Cloudflare R2.
- Gói free của Render (tra tài liệu Render 12/2026): web service ngủ sau 15 phút không có request, thức dậy mất tới khoảng 1 phút; mỗi workspace có 750 giờ chạy/tháng dùng chung cho mọi service free, hết giờ thì mọi service free bị tạm dừng tới đầu tháng sau; ổ đĩa của service mất khi ngủ; cron job và background worker **không** có gói free (cron tối thiểu 1 USD/tháng); Postgres free hết hạn sau 30 ngày (không dùng).

## Phương án
1. **Render cho Web + API, job theo lịch chạy trên GitHub Actions** (chọn).
2. Azure Container Apps như ADR-0001 cũ: có job theo lịch, gói free theo vCPU-giây, nhưng Lộc chọn Render.
3. Render cho API, Web + BFF lên Vercel Hobby (không ngủ): API một mình chạy 24/7 cũng chỉ ~730 giờ, nằm trong 750; nhưng thêm một nền tảng và điều khoản Hobby chỉ cho dùng phi thương mại. Để dành nếu phương án 1 hết giờ (xem "Khi nào xem lại").

## Quyết định
- Web + BFF và API là 2 web service free ở vùng Singapore (gần Neon Singapore). API chạy tối đa **1 bản** (BR-47). AI service (đợt 2) là service thứ 3: xem lại số giờ trước khi thêm.
- **Job nền** (dọn quá hạn, xóa tài khoản quá hạn, đánh dấu email quá hạn `expired`, gửi email cảnh báo cho Lộc) là một lệnh console trong cùng solution .NET, chạy bằng GitHub Actions **mỗi giờ** (cron UTC `0 * * * *`), kết nối thẳng Neon bằng user `learnops_job`, không đánh thức Render. Mỗi giờ thay cho 15 phút vì repo private có 2.000 phút Actions/tháng và mỗi lần chạy tính tròn lên 1 phút: 15 phút/lần là ~2.880 phút, mỗi giờ là ~720 phút + sao lưu (ADR-0005).
- **Gửi email:** worker gửi email chạy trong tiến trình API. Lỗi thì thử lại trong tiến trình sau 1 và 5 phút (tối đa 3 lần tính cả lần đầu), vì link đặt lại chỉ sống 30 phút. Đây là thử lại **không bền**: API bị deploy hoặc ngủ giữa chừng thì email chờ tới lần API thức kế tiếp, quá hạn thì job đánh dấu `expired`; người dùng thấy "kiểm tra email" mà không có thư thì dùng nút "Gửi lại" (đếm ngược 60 giây, TC-120). Job không gửi lại email người dùng, chỉ gửi email cảnh báo cho Lộc.
- **Việc dở khi tiến trình dừng:** lần sinh câu hỏi AI còn `pending` quá 10 phút (API bị deploy hoặc dừng giữa chừng) thì API đánh dấu `failed` ngay khi người dùng bấm sinh lại (không phải chờ job), không trừ hạn mức; job mỗi giờ chỉ là lưới an toàn. Trình duyệt coi 502/503 hoặc trang HTML lạ khi Render đang đánh thức service là mất mạng: giữ nháp và thử lại có backoff (BR-43).
- **Đánh thức song song:** BFF khởi động thì gọi ngay `/health` của API, để hai service thức cùng lúc thay vì nối tiếp (~1 phút thay cho ~2 phút).
- **Không dùng ổ đĩa của service:** mọi trạng thái lưu ở Postgres, file ở R2. API không phát cookie và không dùng token provider của Identity (`AddDefaultTokenProviders`), vì token một lần đã nằm trong bảng `one_time_tokens`/`signup_requests`, nên không cần lưu bền khóa Data Protection; nếu sau này cần thì lưu ở Postgres qua migration và mã hóa bằng khóa từ biến môi trường. Bộ đếm giới hạn tần suất trong RAM mất khi ngủ là chấp nhận (BR-47).
- **API có URL công khai:** Render free không có ingress nội bộ, nên API mở ra internet. Khóa nội bộ `X-LearnOps-Internal-Key` là lớp bảo vệ chính: API từ chối 401 mọi request thiếu hoặc sai khóa (trừ `/health`), so khóa bằng phép so thời gian cố định, xoay được bằng cách nhận 2 khóa trong lúc đổi (ADR-0004, TC-136).
- **Migration:** workflow deploy chạy EF Core migration bundle bằng chuỗi kết nối chủ DB (secret GitHub, không cấp cho app) rồi mới gọi deploy hook của Render; migration lỗi thì không deploy.
- **Theo dõi giờ chạy:** NFR-10 cảnh báo khi giờ chạy trong tháng vượt 70% của 750. API ghi mốc khởi động và request cuối cùng vào DB để ước lượng thời gian thức (không có gì gọi `/health` định kỳ, vì gọi định kỳ chính là giữ app thức); số chính xác xem trên dashboard Render.
- **Cảnh báo khi job hoặc sao lưu ngừng:** cả job lẫn sao lưu đều chạy trên GitHub Actions (cùng bị tắt nếu repo public không có hoạt động 60 ngày), nên dùng 2 lớp: (1) mỗi lần chạy xong, job và sao lưu gọi một URL của Healthchecks.io (gói free, chỉ là ping, không gửi dữ liệu người dùng); tạo 2 check: job chu kỳ 1 giờ + thời gian cho phép 2 giờ (báo sau 3 giờ không ping), sao lưu chu kỳ 1 ngày + thời gian cho phép 12 giờ (báo sau 36 giờ); thiếu ping thì Healthchecks.io gửi email cho Lộc, kể cả khi không ai dùng app; (2) API kiểm lại khi có request (tối đa 1 lần/giờ) và cảnh báo qua NFR-10.
- **Phút GitHub Actions** (repo private, 2.000 phút/tháng, mỗi job tính tròn lên phút): job chạy từ image build sẵn trên GitHub Container Registry, không build lại mỗi lần, mục tiêu < 1 phút (~720 phút); sao lưu ~3 phút × 30 (~90 phút); CI ~40 lần đẩy × ~10 phút (~400 phút), Playwright đủ 3 trình duyệt chỉ chạy trên `main`, PR chỉ chạy Chromium. Tổng ~1.210 phút (~60%); NFR-10 cảnh báo phút Actions ở 85% để không kêu ngay từ đầu. Kéo image mà job vượt 1 phút thì phần job thành ~1.440 phút: khi đó giảm job xuống 2 giờ/lần.
- Deploy: tắt auto-deploy của Render; workflow trên `main` chạy CI, rồi migration, rồi mới gọi deploy hook để Render build từ Dockerfile; lỗi thì rollback về bản deploy trước trên Render.

## Ước lượng giờ chạy
| Giả định | Web + BFF | API | Tổng/tháng |
|---|---|---|---|
| Có người dùng khoảng 10 giờ/ngày, rải rác | ~300 giờ | ~300 giờ | ~600 giờ (80%) |
| Có người dùng gần như cả ngày | ~730 giờ | ~730 giờ | ~1.460 giờ, **vượt** 750 |

## Hệ quả
- Tốt: 0 đồng; Docker chạy thẳng, deploy từ GitHub; không cần quản lý máy.
- Xấu: **ai cũng giữ được app thức**: một request mỗi 14 phút vào Web hoặc API làm service không ngủ, đủ đốt hết 750 giờ và cả app dừng tới đầu tháng; không chặn rẻ được (Turnstile chỉ đặt ở form; `/health` công khai cũng là một đường, nên `/health` trả ngay, không chạm DB), chỉ phát hiện qua cảnh báo 70% rồi chuyển phương án 3; máy free ~0,1 CPU, 512 MB (chưa kiểm) có thể không đạt p95 300 ms của NFR-01, đo ở tuần 2; request đầu sau khi ngủ chậm tới ~1 phút, trình duyệt chỉ thấy đang tải vì chính Web cũng ngủ (NFR-01 nới thành 90 giây); 750 giờ dùng chung là rủi ro lớn nhất: dùng nhiều thì cả app dừng tới đầu tháng; job theo lịch thưa hơn (mỗi giờ); thêm GitHub Actions thành nơi chạy job; log chỉ giữ 7 ngày (Render Hobby; Pro 14 ngày, Scale 30 ngày; tra tài liệu Render 17/12/2026), nên NFR-07 hạ hạn giữ log từ 30 xuống 7 ngày (Lộc đồng ý 17/12): lỗi phát hiện sau 7 ngày không còn log để tra.

## Khi nào xem lại
- Giờ chạy vượt 70% trước ngày 20 của tháng (hoặc có dấu hiệu bị giữ thức: thời gian thức tăng mà số request của người dùng thật không tăng): chuyển Web + BFF sang phương án 3 (Vercel) hoặc gộp bớt service.
- Trước khi thêm AI service (đợt 2): tính lại giờ; có thể gộp AI vào thời điểm API thức hoặc chạy theo yêu cầu.
- Repo chuyển public: Actions không giới hạn phút, có thể đưa job về 15 phút/lần.
- NOT VERIFIED cho tới khi dựng (tuần 2): số bước proxy của Render cho `TRUSTED_PROXY_HOPS` (ADR-0004); service free có dùng được mạng nội bộ giữa các service không (hiện giả định gọi qua HTTPS công khai kèm khóa nội bộ); Render có API đọc số giờ đã dùng không; gói free của Healthchecks.io; cấu hình máy free của Render.
