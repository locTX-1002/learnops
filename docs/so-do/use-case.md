# Sơ đồ use case – LearnOps

Bản 0.6 · 20/12/2026 · Dựa trên SRS v1.11. Vẽ kiểu UML: actor hình người, use case hình elip gom theo gói, chỉ gồm đợt 1. Chức năng đợt 2–3 (đăng nhập Google/GitHub, nhập/xuất file, AI, thiết bị, xóa tài khoản, tải dữ liệu) xem bảng FR trong SRS.

- Mã UC trùng tên luồng trong SRS. UC-03 vẽ thành 2 elip vì hai actor dùng hai nhánh khác nhau của cùng luồng: Khách quên mật khẩu, Người dùng đổi mật khẩu.
- Job nền không phải actor: nó là container bên trong LearnOps (C4 mức 2). Phần xóa cứng sau 30 ngày nằm trong UC-06, xem [swimlane UC-06](swimlane.md#uc-06).
- Nguồn hình: [use-case.html](use-case.html), chụp bằng `scripts/ban-chot/chup.cjs`.

![Hình: Sơ đồ use case đợt 1](anh/use-case-dot-1.png)
