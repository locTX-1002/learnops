# ADR-0002: PostgreSQL làm database duy nhất

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc, vòng 11, 17/12/2026) · Liên quan: SRS BR-19, BR-20, BR-25; [ERD](../erd.dbml)

## Bối cảnh
Cần lưu: tài khoản, phiên, lộ trình, nhật ký lỗi, ghi chú markdown, nhật ký hoạt động, outbox email, hạn mức AI. Yêu cầu đặc thù:
- Tìm kiếm full-text không phân biệt dấu tiếng Việt (BR-25).
- Ràng buộc unique không được chặn việc tạo lại dữ liệu đã xóa mềm (BR-20).
- Tìm theo ý nghĩa (vector) ở giai đoạn RAG.
- Ngân sách 0; gói free phải đủ ~0,4 GB (C4 mục 1).

## Phương án
1. **PostgreSQL** (Neon gói free 1 GB, Docker khi dev) (chọn). Phiên bản: **Postgres 18** (mặc định của Neon cho project mới, tra 18/12/2026); Docker local ghim `postgres:18.7-alpine3.25` cùng major, khi tạo project Neon chọn đúng 18 (đổi major trên Neon phải tạo project mới).
2. **SQL Server** (Azure SQL Database gói free): Lộc đã quen từ dự án khác, EF Core hỗ trợ tốt. Nhưng full-text không dấu phải tự xử lý collation; vector chưa phổ biến bằng pgvector; không học thêm được gì mới.
3. **MongoDB**: ghi chú hợp dạng document. Nhưng dữ liệu có quan hệ chặt (lộ trình → tuần → mục, khóa ngoại ghép chống lệch chủ), cần transaction và ràng buộc; mất cả ràng buộc khóa ngoại.

## Quyết định
- PostgreSQL là **nơi lưu duy nhất** cho dữ liệu có cấu trúc, kể cả những thứ thường đưa sang Redis/queue: outbox email, khóa đăng nhập (`login_lockouts`), hạn mức AI, cờ hệ thống.
- Dùng tính năng riêng của Postgres: `citext` (email), `unaccent` + `tsvector` sinh tự động qua hàm `immutable_unaccent` (tìm không dấu), khóa ngoại ghép, pgvector khi làm RAG.
- File (ảnh, file gốc) **không** lưu trong DB mà ở kho file **Cloudflare R2** (gói free 10 GB không hết hạn, S3 API; Azure Blob phải dùng credit sinh viên có hạn). Khi dev lưu vào thư mục local qua cùng interface. 10 GB ÷ 100 MB mỗi người là lý do giới hạn 50 tài khoản (BR-37); DB chỉ giữ metadata (`attachments`).
- Unique (BR-20): 3 trường unique hiện có (email, tài khoản Google/GitHub, tên tag) đều ở bảng **không xóa mềm** nên dùng unique thường. Bảng xóa mềm nào sau này cần unique thì bắt buộc dùng partial index `WHERE deleted_at IS NULL`.
- Quyền DB tối thiểu (vòng 13): 3 user DB. `learnops_api` chỉ schema `public`; `learnops_bff` chỉ schema `bff`; `learnops_job` có schema `public` và đúng quyền `SELECT, DELETE` trên `bff.sessions` để dọn dòng sót (BR-36). Riêng `job_runs` (NFR-10): job được đọc, thêm, xóa; API chỉ được đọc. Job là tiến trình riêng nên dùng chuỗi kết nối riêng; runtime API không chạm schema `bff`.
- Migration (vòng 14): **EF Core migration của API là công cụ duy nhất** đổi cấu trúc DB, kể cả schema `bff` và bảng `bff.sessions` (BFF chỉ đọc/ghi, không tự tạo bảng). 3 user DB tạo bằng file `db/roles.sql` chạy lặp an toàn (`CREATE ROLE` trong khối kiểm tồn tại, `GRANT` theo schema). Cùng một lệnh chạy cho Docker local, Testcontainers và Neon; migration chạy bằng user chủ sở hữu riêng, không bằng 3 user runtime.
- Giới hạn API 60 lần/phút (NFR-02) dùng rate limiter có sẵn của ASP.NET Core, lưu trong bộ nhớ, vì chỉ có 1 instance.
- Dev và CI dùng PostgreSQL thật qua Docker/Testcontainers, không dùng SQLite hay in-memory, để test chạy đúng full-text, `citext`, khóa ngoại ghép.

## Hệ quả
- Tốt: một chỗ lưu, một chỗ sao lưu; ràng buộc nằm trong DB nên app có lỗi cũng không ghi sai được; học Postgres sâu (index, full-text, vector).
- Xấu: Neon ngủ sau 5 phút, request đầu chậm (NFR-01 cho request đầu sau khi ngủ ≤ 90 giây, tính cả Render, ADR-0006); gói free 1 GB phải theo dõi dung lượng; hàng đợi bằng bảng (outbox) phải tự viết phần khóa dòng (`FOR UPDATE SKIP LOCKED`); bản sao lưu giữ được bao lâu phụ thuộc gói free (NFR-05 cần kiểm khi deploy).

## Khi nào xem lại
- API chạy > 1 instance → rate limiter và khóa đăng nhập chuyển sang lưu chung (Redis hoặc bảng DB).
- DB vượt 70% gói free, hoặc bảng `activity_logs` > vài triệu dòng → xem lại hạn giữ hoặc partition.
- Outbox > vài nghìn email/ngày → dùng queue thật.
