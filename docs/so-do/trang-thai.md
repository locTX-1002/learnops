# Sơ đồ trạng thái

Bản 0.4 · 18/12/2026 · Dựa trên SRS v1.8, ERD 0.9.

## Tài khoản
Không có trạng thái "chưa xác minh": tài khoản chỉ được tạo sau khi mở link/gõ mã và đặt mật khẩu (BR-39). "Chờ xóa" ở đợt 2 (FR-09).

```mermaid
stateDiagram-v2
  [*] --> HoatDong: Đặt mật khẩu qua link/mã đăng ký
  [*] --> HoatDong: Đăng ký bằng Google/GitHub (đợt 2)
  HoatDong --> ChoXoa: Yêu cầu xóa tài khoản (đợt 2)
  ChoXoa --> HoatDong: Đăng nhập lại, hủy yêu cầu trong 7 ngày
  ChoXoa --> [*]: Quá 7 ngày, job xóa cứng
  HoatDong: Hoạt động
  ChoXoa: Chờ xóa
```

## Mục học
Trạng thái học của một mục (BR-21) và chỗ nó nằm khi bị xóa. Ở giao diện: tích ô là Xong, bỏ tích về Chưa làm, Đang làm chọn trong menu ⋯ của mục (wireframe Lộ trình). Mục vào thùng rác vẫn giữ trạng thái học; khôi phục thì trở lại đúng trạng thái đó và phần trăm tính lại.

![Hình: Trạng thái mục học](anh/trang-thai-muc-hoc.png)

Nguồn hình: [trang-thai-muc-hoc.html](trang-thai-muc-hoc.html).

## Bản ghi
Vòng đời bản ghi xóa mềm: ghi chú, lỗi, mục học, tuần, lộ trình (FR-13).

```mermaid
stateDiagram-v2
  [*] --> TonTai: Tạo
  TonTai --> ThungRac: Xóa (xóa mềm cả lô)
  ThungRac --> TonTai: Hoàn tác 10 giây hoặc Khôi phục
  ThungRac --> [*]: Xóa vĩnh viễn hoặc job sau 30 ngày (xóa cứng)
  TonTai: Đang tồn tại
  ThungRac: Trong thùng rác
```
