# Nhật ký sửa lỗi

Mỗi lỗi thật tìm thấy trong lúc làm phiếu là một file trong thư mục này: lỗi gặp khi review, thử ngược, chạy CI hoặc do môi trường. Agent đọc cột "Cách phòng" trước khi code để không lặp lại lỗi cũ.

Trước 22/12/2026 nhật ký là một bảng chung trong `AGENTS.md`. Mỗi PR thêm một dòng vào cuối cùng bảng đó, nên hai PR chạy song song luôn conflict. Một lỗi một file thì mỗi PR chỉ tạo file mới, không đụng file của PR khác.

## Đọc trước khi code

Chạy script dưới trước mỗi phiếu. Bản `--phong` in mỗi lỗi một dòng, mở đầu bằng mã phiếu, để agent lướt hết 37+ quy tắc trong vài giây và áp dụng quy tắc nào liên quan tới phần sắp sửa (ví dụ phiếu có transaction thì đọc kỹ các dòng về khóa và thứ tự ghi).

```bash
python scripts/nhat-ky-sua-loi.py --phong   # mỗi lỗi một dòng "Cách phòng", đọc nhanh
python scripts/nhat-ky-sua-loi.py           # bảng đầy đủ 6 cột
```

Script thoát 1 nếu có file sai tên hoặc thiếu trường.

## Thêm một lỗi

1. Đặt tên `YYYY-MM-DD-<phiếu>-<số>.md`, ví dụ `2026-12-22-4d-04.md`. `<phiếu>` viết thường không dấu (`4c1b`, `moi-truong`, `cong-cu`); `<số>` hai chữ số, tăng dần trong cùng ngày và phiếu.
2. Chép mẫu dưới, điền đủ 5 trường. Một ô một câu hoặc hai câu, có tên file, mã lỗi hoặc số cụ thể.
3. Thêm một dòng tương ứng vào mục 6 của tài liệu kỹ thuật của phiếu.
4. Chạy `python scripts/nhat-ky-sua-loi.py` để kiểm định dạng.

```markdown
# <Lỗi: triệu chứng thấy được, ví dụ "Hai request cùng link đều trả 200">

| Trường | Nội dung |
|---|---|
| Ngày | 22/12/2026 |
| Phiếu | 4d |
| Nguyên nhân | <vì sao xảy ra> |
| Cách sửa | <đã sửa gì, ở file nào> |
| Cách phòng | <quy tắc để lần sau không lặp lại, viết thành câu mệnh lệnh> |
```
