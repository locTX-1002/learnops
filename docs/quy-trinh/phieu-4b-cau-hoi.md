# Câu hỏi phát sinh – Phiếu 4b (Đăng nhập)

Các điểm spec/phiếu chưa nói rõ; tạm chọn phương án an toàn nhất và dễ đảo ngược để không tự quyết nghiệp vụ.

1. **Ngôn ngữ thông báo lỗi theo trường trong `errors` (`400 validation_failed`)** — **LỘC CHỐT 22/12: đồng ý kết luận bên dưới**
   - *Chỗ chưa rõ:* `docs/api/xac-thuc/dang-nhap.md` minh họa lỗi theo trường bằng tiếng Việt (`"Email không đúng định dạng."`), trong khi `title`/`detail` của Problem Details đã song ngữ `vi`/`en` qua `ErrorTexts*.resx` (FR-11).
   - *Kết luận:* Chuyển toàn bộ chuỗi lỗi theo trường của `LoginEndpoints.Validate` vào `ErrorTexts.resx` và `ErrorTexts.en.resx` (các khóa `login.*`) và trả theo ngôn ngữ request (`Accept-Language`) giống `title`/`detail`. Đã bổ sung test `Accept-Language: en` cho `400` và 3 mã lỗi mới (`invalid_credentials`, `turnstile_required`, `locked`).

2. **Thứ tự `Trim()` và kiểm độ dài email 254 ký tự** — **LỘC CHỐT 22/12: giữ như đã tạm chọn**
   - *Chỗ chưa rõ:* Phiếu yêu cầu `Trim` khoảng trắng hai đầu trước khi dùng và tối đa 254 ký tự, không nói rõ kiểm 254 trước hay sau khi `Trim`.
   - *Đã tạm chọn:* `Trim()` trước rồi kiểm độ dài `<= 254` và định dạng email (`LoginEndpoints.cs:31-32`, `67-78`). Đảo lại rất gọn nếu cần chặn chuỗi khoảng trắng quá dài.

3. **Giữ nguyên hay kéo dài `locked_until` khi có request sai song song lúc đã khóa** — **LỘC CHỐT 22/12: giữ như đã tạm chọn**
   - *Chỗ chưa rõ:* Khi nhiều request sai chạy đồng thời vượt qua bước kiểm khóa trước lúc request thứ 5 kịp đặt `locked_until`, các request sau vẫn chạy vào `UPSERT` (`failed_count` tăng thành 6, 7...). Spec chưa nói có đẩy `locked_until` về `now + 15 phút` mới không.
   - *Đã tạm chọn:* Giữ nguyên mốc `locked_until` ban đầu (`WHEN login_lockouts.locked_until IS NOT NULL THEN login_lockouts.locked_until` tại `LoginLockoutService.cs:78`), vẫn tăng `failed_count` và cập nhật `updated_at = now`. Nhờ vậy đợt request song song không vô tình gia hạn khóa quá 15 phút.

4. **Có cập nhật `users.updated_at` khi tự động rehash `password_hash` không** — **LỘC CHỐT 22/12: giữ như đã tạm chọn**
   - *Chỗ chưa rõ:* Phiếu nói cập nhật `password_hash` mới bằng `ExecuteUpdate` khi gặp `SuccessRehashNeeded`, không nhắc `updated_at`.
   - *Đã tạm chọn:* Chỉ cập nhật cột `password_hash` có điều kiện CAS `u.PasswordHash == user.PasswordHash` (`LoginService.cs:81-88`). Có thể thêm `.SetProperty(u => u.UpdatedAt, now)` nếu cần vết thời gian.

5. **Phân loại `error-codes` khi Turnstile trả HTTP 200 với `success: false`** — **LỘC CHỐT 22/12: đồng ý kết luận bên dưới**
   - *Chỗ chưa rõ:* Cloudflare đôi khi trả HTTP 200 kèm `{"success": false, "error-codes": ["internal-error"]}` thay vì trả HTTP 5xx. Spec chưa tách mã lỗi phía Cloudflare.
   - *Kết luận:* Phân loại tại `TurnstileVerifier.ClassifyFailure` (`TurnstileVerifier.cs:86-126`):
     - `error-codes` chứa `missing-input-secret` hoặc `invalid-input-secret` → `Unavailable` (cho qua) + `LogError` (không ghi secret) để báo cấu hình sai.
     - `error-codes` chứa `internal-error` → `Unavailable` (lỗi phía Cloudflare, fail open theo BR-46) + `LogWarning`.
     - Các mã khác (`invalid-input-response`, `timeout-or-duplicate`, ...) → `Failed` (`403 turnstile_required`).

6. **`title` của lỗi 429 `rate_limited` lệch nhẹ giữa spec đăng nhập và `ErrorTexts.resx`** — **LỘC CHỐT 21/12: mỗi mã lỗi một tiêu đề, code theo spec**
   - *Chỗ chưa rõ:* `docs/api/xac-thuc/dang-nhap.md` ghi `"title": "Thử quá nhiều lần"`, còn `ErrorTexts.resx` dùng chung của repo đang là `"Bạn thao tác quá nhanh"`.
   - *Kết luận:* Tiêu đề chọn theo mã lỗi nên mỗi mã chỉ một câu ở mọi API; câu riêng theo màn hình (vd nút "Đặt lại mật khẩu" khi bị khóa ở trang đăng nhập) do BFF hiện. Đã sửa `ErrorTexts.resx`/`.en.resx` theo spec: `validation_failed` "Dữ liệu không hợp lệ", `unauthenticated` "Chưa đăng nhập hoặc phiên đã hết", `rate_limited` "Thử quá nhiều lần", `locked` "Tạm khóa" (detail bỏ vế đặt lại mật khẩu vì mã này cũng dùng cho khóa nhập mã). Spec `dang-nhap.md` đổi "Tạm khóa đăng nhập" thành "Tạm khóa"; `ghi-chu/tu-luu.md` về câu chung của `payload_too_large`, `version_conflict`. `scripts/kiem-api.py` kiểm trong CI: cùng mã cùng tiêu đề ở mọi spec và khớp `ErrorTexts.resx`.

## Ghi chú ngoài mục 5 phiếu 4b

- **Sửa `InternalKeyMiddleware.ParseIp` (`apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:52-68`):** Mục review #12 phát hiện `ParseIp` chấp nhận địa chỉ IPv6 kèm `%scopeId` (vd `2001:db8:1:1::42%1`), khiến `SessionService.CreateAsync` nhận `IPAddress` còn `ScopeId` và có nguy cơ lỗi khi Npgsql ghi cột `inet` của `sessions`. Đã dựng lại `new IPAddress(ip.GetAddressBytes())` để bỏ `ScopeId` cho IPv6 (sau bước chuẩn hóa IPv4-mapped) và thêm test tích hợp đăng nhập với IP có `%1`.
