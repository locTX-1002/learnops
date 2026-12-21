# Câu hỏi mở – Phiếu 4c1 (Yêu cầu đăng ký và email đăng ký)

Phiếu: `docs/quy-trinh/phieu/4c1-yeu-cau-dang-ky.md` · Nhánh: `feat/api-signup`

Các điểm dưới đây spec chưa quy định rõ hoặc có sai khác nhỏ giữa các tài liệu. Mỗi mục ghi rõ lựa chọn tạm thời an toàn nhất (dễ đảo lại) và câu cần Lộc/Claude chốt.

## 1. Tên biến môi trường gốc URL web: `APP_BASE_URL` hay `App__PublicUrl`?
- **Bằng chứng (`CONFLICT`):**
  - `.env.example` và `docs/adr/0007-ten-mien-email.md:22` ghi tên biến là `APP_BASE_URL`.
  - Phiếu `docs/quy-trinh/phieu/4c1-yeu-cau-dang-ky.md` mục 4 ghi biến bắt buộc là `App__PublicUrl`.
- **Đã chọn tạm:** Cài đặt đúng `App__PublicUrl` theo phiếu 4c1 (`SignupOptions.cs`), thêm `App__PublicUrl`, `Auth__CodeHmacKey`, `Signup__MaxAccounts` vào `.env.example` và giữ nguyên dòng `APP_BASE_URL` cũ để không phá tham chiếu tài liệu hiện có.
- **Cần chốt:** Thống nhất một tên biến duy nhất (đổi ADR-0007 / `.env.example` sang `App__PublicUrl`, hoặc đổi code sang `APP_BASE_URL`) trước khi làm 4d và BFF.

## 2. Giá trị `language` có khoảng trắng hoặc chữ hoa (`"VI"`, `" en "`, `"   "`)
- **Bằng chứng:** `docs/api/xac-thuc/dang-ky.md` chỉ liệt kê `vi`, `en`. Phiếu mục 4 ghi "thiếu thì `vi`, giá trị khác → 400".
- **Đã chọn tạm:** Chỉ coi `null` hoặc `""` là thiếu (mặc định `vi`); khớp chính xác `"vi"` hoặc `"en"` (phân biệt hoa thường, không trim). Mọi giá trị khác (`"fr"`, `"VI"`, `" "`) trả `400 validation_failed`.
- **Cần chốt:** Có muốn trim/chuyển chữ thường trước khi so không?

## 3. Cho phép `Signup__MaxAccounts = 0` hay yêu cầu `>= 1`?
- **Bằng chứng:** SRS BR-37 ghi "tối đa 50 tài khoản (con số trong cấu hình)". Phiếu mục 4 ghi "mặc định 50".
- **Đã chọn tạm:** Cho phép số nguyên `>= 0` (để có thể chủ động đóng đăng ký khẩn cấp qua biến môi trường nếu cần); số âm hoặc không phải số nguyên thì API không khởi động, lỗi nêu tên `Signup__MaxAccounts`.
- **Cần chốt:** Giữ `>= 0` hay siết `>= 1`?

## 4. Lưu địa chỉ IPv4-mapped IPv6 (`::ffff:a.b.c.d`) ở `email_outbox.request_ip`
- **Bằng chứng:** `SignupService.ToNetworkCidr` gọi `ClientIp.ToLimitKey(ip)` để đưa IPv4-mapped về IPv4 `/32` khi đếm BR-24, nhưng `email_outbox.request_ip` và `signup_requests.request_ip` vẫn lưu nguyên `HttpContext.Connection.RemoteIpAddress` do `InternalKeyMiddleware` gán.
- **Đã chọn tạm:** Không sửa `InternalKeyMiddleware` (nằm ngoài danh sách file mục 5 của phiếu).
- **Cần chốt:** Khi có request mang `::ffff:203.0.113.10`, toán tử PostgreSQL `<<=` với `203.0.113.10/32` sẽ không khớp `::ffff:203.0.113.10`. Có cần chuẩn hóa `MapToIPv4()` ngay trong `InternalKeyMiddleware` hoặc khi ghi `request_ip` ở phiếu sau không?

## 5. Thứ tự ưu tiên `Retry-After` khi đồng thời chạm trần ngày và trần tháng
- **Bằng chứng:** Phiếu mục 4 ghi trả `retryAfterSeconds` tới 00:00 UTC hôm sau (hết hạn mức ngày) hoặc tới đầu tháng sau (hết hạn mức tháng).
- **Đã chọn tạm:** Trong `EmailQuota.EvaluateAsync`, kiểm `sentMonth >= EmailPolicy.MonthlyLimit` trước `sent >= EmailPolicy.DailyLimit` để nếu cả tháng đã hết thì báo chờ tới đầu tháng sau (tránh hẹn thử lại lúc 00:00 UTC ngày mai nhưng vẫn bị chặn).
- **Cần chốt:** Đồng ý thứ tự ưu tiên này?

## 6. Tranh chấp nhẹ ở mốc email thứ 70/100 lúc xếp hàng
- **Bằng chứng:** `SignupService.RequestSignupAsync` kiểm `IEmailQuota.GetStateAsync` (chỉ đọc, không giữ `QuotaLockKey`) trước khi xếp outbox; lúc worker gửi thật, `EmailDispatcher` vẫn kiểm lại hạn mức trong `pg_advisory_xact_lock(QuotaLockKey)`.
- **Đã chọn tạm:** Không giữ `QuotaLockKey` ở API request đăng ký để tránh chặn lẫn nhau với worker gửi email. Trường hợp hiếm 2 request đua nhau đúng email thứ 70 thì worker vẫn chỉ gửi 1 email, email kia nằm chờ tới 00:00 UTC (hoặc `expired` sau 24 giờ theo BR-29).
- **Cần chốt:** Đồng ý chấp nhận đánh đổi này ở quy mô `< 1 QPS`?
