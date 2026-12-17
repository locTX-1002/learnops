# Sơ đồ trạng thái

Bản 0.3 · 17/12/2026 · Dựa trên SRS v1.8, ERD 0.8.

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
