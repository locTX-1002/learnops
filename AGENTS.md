# AGENTS.md — LearnOps

Mọi AI coding agent (Antigravity, Codex, Claude hoặc agent khác) làm việc trên repo `LearnOps` đều đọc và tuân thủ **[`CLAUDE.md`](CLAUDE.md)** làm nguồn quy tắc duy nhất của dự án.

- Mặc định ở chế độ **`ANALYZE_ONLY`**; không sửa file khi chưa có **`IMPLEMENT_APPROVED`** (hoặc sau cổng **G-PLAN**), và không chạy lệnh Git ghi/push khi chưa có **`GIT_APPROVED`** (cổng **G-SHIP**).
- Mọi nhận định phải ghi nhãn bằng chứng (`FACT`, `INFERENCE`, `PROPOSAL`, `NOT VERIFIED`, `NOT RUN`), kiểm đúng `file:line` trước khi báo cáo, và giữ nguyên bất biến kiến trúc/nghiệp vụ trong [`CLAUDE.md`](CLAUDE.md).

## Tài liệu học cho mỗi chức năng (bắt buộc)

Lộc đang học qua dự án này. Mỗi phiếu việc phải kèm `docs/ky-thuat/<NN>-<ten>.md` viết theo [mẫu](docs/ky-thuat/_mau.md): nghiệp vụ trước (có ví dụ cụ thể), luồng đi từng bước, code đã viết gì, kỹ thuật kèm bảng "cách khác và vì sao không chọn" và "có tối ưu hơn được không", lỗi đã gặp và đã sửa. Toàn cảnh dự án và từ điển thuật ngữ: [docs/ky-thuat/README.md](docs/ky-thuat/README.md) (cập nhật bảng chức năng khi xong phiếu). Thiếu tài liệu là phiếu chưa xong.

## Nhật ký sửa lỗi (đọc trước khi code, thêm file sau mỗi lần sửa)

Mỗi lỗi thật tìm thấy khi review, thử ngược, chạy CI hoặc do môi trường là **một file** trong [`docs/quy-trinh/nhat-ky-sua-loi/`](docs/quy-trinh/nhat-ky-sua-loi/README.md), kèm một dòng ở mục 6 của tài liệu kỹ thuật của phiếu. Mỗi lỗi một file để hai PR chạy song song không conflict như bảng chung trước đây.

- **Trước khi code:** chạy `python scripts/nhat-ky-sua-loi.py --phong` và áp dụng mọi dòng "Cách phòng" liên quan.
- **Sau khi sửa lỗi:** tạo file `YYYY-MM-DD-<phiếu>-<số>.md` theo mẫu trong README của thư mục, rồi chạy `python scripts/nhat-ky-sua-loi.py` để kiểm định dạng (0 file sai).
