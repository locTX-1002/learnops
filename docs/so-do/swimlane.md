# Swimlane – 6 luồng đợt 1

Bản 0.5 · 20/12/2026 · Dựa trên SRS v1.8 (UC-01..UC-06).

Vẽ bằng [scripts/so-do/ve-swimlane.py](../../scripts/so-do/ve-swimlane.py) (`python scripts/so-do/ve-swimlane.py`), một bảng liền theo lane: Người dùng/Khách · Web + BFF · API · Email hoặc Job nền (chỉ có khi lane đó làm ít nhất 2 việc). Ô vàng là điểm rẽ, ô đỏ là kết cục thất bại, chỉ một ô Kết thúc màu xanh. Nhãn dây chỉ có Có/Không, nằm sát ô thoi. Không ghi mã BR/TC trên hình; chi tiết từng bước và test case xem luồng trong SRS, mã phản hồi xem bộ thiết kế API (`docs/api/`).

## UC-01
Đăng ký kiểu xác minh email trước: tài khoản chỉ được tạo khi đặt mật khẩu.

![Hình: Swimlane UC-01](anh/swimlane-uc-01.png)

## UC-02
Đăng nhập bằng email/mật khẩu.

![Hình: Swimlane UC-02](anh/swimlane-uc-02.png)

## UC-03
Quên mật khẩu.

![Hình: Swimlane UC-03](anh/swimlane-uc-03.png)

## UC-04
Xóa một tuần trong lộ trình.

![Hình: Swimlane UC-04](anh/swimlane-uc-04.png)

## UC-05
Soạn ghi chú và tự lưu. Phần xử lý khi hai nơi cùng sửa vẽ ở [sơ đồ tuần tự](tuan-tu.md#tự-lưu).

![Hình: Swimlane UC-05](anh/swimlane-uc-05.png)

## UC-06
Xóa, khôi phục và xóa vĩnh viễn.

![Hình: Swimlane UC-06](anh/swimlane-uc-06.png)
