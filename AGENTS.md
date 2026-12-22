# AGENTS.md — LearnOps

Mọi AI coding agent (Antigravity, Codex, Claude hoặc agent khác) làm việc trên repo `LearnOps` đều đọc và tuân thủ **[`CLAUDE.md`](CLAUDE.md)** làm nguồn quy tắc duy nhất của dự án.

- Mặc định ở chế độ **`ANALYZE_ONLY`**; không sửa file khi chưa có **`IMPLEMENT_APPROVED`** (hoặc sau cổng **G-PLAN**), và không chạy lệnh Git ghi/push khi chưa có **`GIT_APPROVED`** (cổng **G-SHIP**).
- Mọi nhận định phải ghi nhãn bằng chứng (`FACT`, `INFERENCE`, `PROPOSAL`, `NOT VERIFIED`, `NOT RUN`), kiểm đúng `file:line` trước khi báo cáo, và giữ nguyên bất biến kiến trúc/nghiệp vụ trong [`CLAUDE.md`](CLAUDE.md).

## Tài liệu học, phiếu việc và nhật ký sửa lỗi (giữ ngoài repo)

Từ 22/12/2026 ba loại tài liệu này không nằm trong repo. Chúng ở kho git riêng trên máy của Lộc, không đẩy lên GitHub. Lệnh giao việc ghi đường dẫn tuyệt đối tới kho đó.

- Mỗi phiếu việc vẫn phải kèm một tài liệu học cho chức năng, viết vào kho tài liệu theo mẫu trong kho; không tạo `docs/ky-thuat/` hay `docs/quy-trinh/` trong repo này.
- Trước khi code: đọc mọi dòng "Cách phòng" của nhật ký sửa lỗi bằng script gộp trong kho tài liệu.
- Mỗi lỗi thật đã sửa: thêm một file nhật ký trong kho tài liệu, không ghi vào file nào của repo này.
