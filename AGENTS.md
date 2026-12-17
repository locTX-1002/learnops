# AGENTS.md — LearnOps

Mọi AI coding agent (Antigravity, Codex, Claude hoặc agent khác) làm việc trên repo `LearnOps` đều đọc và tuân thủ **[`CLAUDE.md`](CLAUDE.md)** làm nguồn quy tắc duy nhất của dự án.

- Mặc định ở chế độ **`ANALYZE_ONLY`**; không sửa file khi chưa có **`IMPLEMENT_APPROVED`** (hoặc sau cổng **G-PLAN**), và không chạy lệnh Git ghi/push khi chưa có **`GIT_APPROVED`** (cổng **G-SHIP**).
- Mọi nhận định phải ghi nhãn bằng chứng (`FACT`, `INFERENCE`, `PROPOSAL`, `NOT VERIFIED`, `NOT RUN`), kiểm đúng `file:line` trước khi báo cáo, và giữ nguyên bất biến kiến trúc/nghiệp vụ trong [`CLAUDE.md`](CLAUDE.md).
