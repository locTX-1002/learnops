# ADR-0005: Sao lưu cơ sở dữ liệu

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc duyệt 17/12/2026) · Liên quan: SRS NFR-05, BR-13, NFR-10; [ADR-0002](0002-postgresql.md)

## Bối cảnh
- NFR-05 yêu cầu sao lưu mỗi ngày, giữ 7 ngày, khôi phục trong ≤ 2 giờ; BR-13 hứa với người dùng dữ liệu còn trong bản sao lưu tối đa 7 ngày.
- Gói free của Neon chỉ cho khôi phục trong 6 giờ gần nhất (history window; tra tài liệu Neon 12/2026). Gói trả phí mới giữ 1–7 ngày. Chỉ dựa vào Neon thì xóa nhầm hoặc migration lỗi phát hiện sau 6 giờ là mất.
- Ngân sách 0 đồng (NFR-04).

## Phương án
1. **Nâng gói Neon** để có 7 ngày lịch sử: đơn giản nhất nhưng tốn tiền, trái NFR-04.
2. **Tự sao lưu bằng `pg_dump` mỗi ngày** chạy trên GitHub Actions theo lịch, mã hóa rồi lưu vào Cloudflare R2, tự xóa bản quá 7 ngày (chọn).
3. **Job nền của Container Apps chạy `pg_dump`** (nền tảng cũ, đã đổi sang Render ở ADR-0006): không cần thêm nơi chạy, nhưng tốn vCPU của gói free và job lỗi cùng lúc app lỗi thì mất cả sao lưu.

## Quyết định
- GitHub Actions chạy lúc 02:00 giờ Việt Nam mỗi ngày (cron theo UTC: `0 19 * * *`): `pg_dump --format=custom` bằng một user DB chỉ đọc dữ liệu, thêm đúng quyền `INSERT` vào `job_runs` để ghi kết quả, bản `pg_dump` cùng major version với Neon.
- Mã hóa file bằng khóa công khai (`age`) trước khi tải lên; khóa bí mật chỉ Lộc giữ, không nằm trên GitHub. Secret của workflow: chuỗi kết nối chỉ đọc và khóa ghi R2.
- Lưu vào bucket R2 riêng cho sao lưu, quy tắc vòng đời tự xóa bản quá 7 ngày; workflow kiểm có đủ 7 bản gần nhất.
- Workflow lỗi 2 lần liên tiếp thì gửi cảnh báo (NFR-10). GitHub tắt workflow theo lịch của repo public sau 60 ngày không có hoạt động, và workflow bị tắt thì không tự báo được; vì vậy workflow sao lưu ping Healthchecks.io mỗi lần xong (thiếu ping 36 giờ thì Healthchecks.io gửi email), và API kiểm thêm lần sao lưu thành công gần nhất trong `job_runs` khi có request (tối đa 1 lần/giờ), cũ hơn 36 giờ thì cảnh báo (job nền cũng chạy trên GitHub Actions nên không dùng job để kiểm, ADR-0006). Neon 6 giờ vẫn dùng cho khôi phục nhanh lỗi vừa xảy ra.
  - Cập nhật 27/12/2026 (vòng 28): API đọc `job_runs` thay vì đọc R2, để Render không phải giữ khóa R2. Workflow chỉ ghi "thành công" sau khi kiểm file đã có trên R2. Đánh đổi: file bị xóa trên R2 sau đó thì API không biết; bước kiểm đủ 7 bản của workflow sẽ thấy ở lần chạy kế tiếp.
  - Cập nhật 27/12/2026 (phiếu 9d): `job_runs` ghi "thành công" ngay khi bản mới đã nằm trên R2. Kho thiếu bản cũ hoặc còn bản quá 8 ngày thì workflow đỏ (GitHub gửi email) nhưng không ghi là sao lưu lỗi, vì bản mới vẫn dùng được. Ping Healthchecks.io chỉ gửi khi có bản mới. Bản sao lưu không mang theo quyền của user DB nên khôi phục xong phải chạy lại `db/roles.sql`.
- Diễn tập khôi phục (`pg_restore` vào Postgres Docker local, chạy test đọc dữ liệu mẫu) 1 lần trước khi public và sau mỗi lần đổi major version Postgres.

## Hệ quả
- Tốt: đủ 7 ngày như đã hứa mà vẫn 0 đồng (GitHub Actions free cho repo private có hạn phút/tháng, một lần dump DB < 1 GB tốn vài phút; R2 free 10 GB); bản sao lưu nằm ngoài Neon nên Neon gặp sự cố vẫn còn.
  - Cập nhật 25/12/2026: repo đã public từ 22/12/2026 nên GitHub Actions không còn tính phút với máy chạy chuẩn.
- Xấu: thêm một workflow và 3 secret phải quản lý; mất khóa bí mật `age` là mất khả năng khôi phục (phải cất khóa ở 2 nơi); RPO thực tế đến 24 giờ cho sự cố phát hiện sau 6 giờ.

## Khi nào xem lại
- DB vượt ~1 GB hoặc thời gian dump > 10 phút: chuyển sang sao lưu tăng dần hoặc nâng gói Neon.
- Có người dùng trả phí hoặc dữ liệu quan trọng hơn: cân nhắc phương án 1.
- NOT VERIFIED cho tới khi dựng: hạn phút GitHub Actions hiện hành và quy tắc vòng đời của R2 (kiểm khi viết workflow ở tuần 2).
