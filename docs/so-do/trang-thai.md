# Sơ đồ trạng thái

Bản 0.2 · 17/12/2026 · Dựa trên SRS v1.7, ERD 0.7.

## Tài khoản
Đợt 1 có "chưa xác minh" và "hoạt động"; "chờ xóa" ở đợt 2 (FR-09). Tài khoản chưa xác minh không chiếm chỗ trong giới hạn 50 (BR-37).

```mermaid
stateDiagram-v2
  [*] --> ChuaXacMinh: Đăng ký email/mật khẩu
  [*] --> HoatDong: Đăng ký bằng Google/GitHub (đợt 2)
  ChuaXacMinh --> HoatDong: Mở link xác minh còn hạn
  ChuaXacMinh --> ChuaXacMinh: Gửi lại email, hoặc đăng ký lại (link mới)
  ChuaXacMinh --> [*]: Quá 48 giờ, job xóa cứng
  HoatDong --> ChoXoa: Yêu cầu xóa tài khoản (đợt 2)
  ChoXoa --> HoatDong: Đăng nhập lại, hủy yêu cầu trong 7 ngày
  ChoXoa --> [*]: Quá 7 ngày, job xóa cứng
  ChuaXacMinh: Chưa xác minh
  HoatDong: Hoạt động
  ChoXoa: Chờ xóa
```

## Mục học
Trạng thái học của một mục (BR-21).

```mermaid
stateDiagram-v2
  [*] --> ChuaLam: Tạo mục
  ChuaLam --> DangLam
  ChuaLam --> Xong
  DangLam --> Xong
  DangLam --> ChuaLam
  Xong --> DangLam
  Xong --> ChuaLam
  ChuaLam: Chưa làm (tính 0)
  DangLam: Đang làm (tính 0)
  Xong: Xong (tính 1)
```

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
