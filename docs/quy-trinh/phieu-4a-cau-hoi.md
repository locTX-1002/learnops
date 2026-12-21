# Câu hỏi mở & ghi chú quyết định – Phiếu 4a (Phiên và token)

Phiếu: `docs/quy-trinh/phieu/4a-phien-va-token.md` · Nhánh: `feat/api-session`

Các điểm dưới đây spec hoặc phiếu chưa nói rõ, hoặc phát sinh trong quá trình triển khai. Đã chọn phương án an toàn và dễ đảo lại nhất, chờ Lộc / review chốt.

## 1. Phụ thuộc gián tiếp `Microsoft.Bcl.Cryptography` có lỗ hổng High (NU1903)
- **Thực trạng:** Thêm `Microsoft.AspNetCore.Authentication.JwtBearer` bản `10.0.16` kéo theo `Microsoft.IdentityModel.Tokens` `8.19.2` → `Microsoft.Bcl.Cryptography` `10.0.2`. NuGet audit báo lỗi `NU1903` (bản 10.0.2 dính `GHSA-jhxf-6qff-p2jg`, bản vá là `10.0.16`). Do `TreatWarningsAsErrors=true`, `dotnet restore` không qua.
- **Đã chọn (an toàn, đảo lại được):** Bật `<CentralPackageTransitivePinningEnabled>true</CentralPackageTransitivePinningEnabled>` và ghim `Microsoft.Bcl.Cryptography` lên `10.0.16` (cùng bản vá runtime trong `apps/api/Directory.Packages.props`), không thêm `<PackageReference>` mới vào `LearnOps.Api.csproj`.
- **Cần chốt:** Đồng ý giữ pin gián tiếp này trong `Directory.Packages.props` cho tới khi `Microsoft.IdentityModel.Tokens` tự nâng lên bản phụ thuộc `>= 10.0.16`?

## 2. `refreshToken` rỗng hoặc sai tiền tố `rt_` trên `POST /api/auth/refresh`
- **Câu hỏi:** Khi BFF gửi `refreshToken` null/rỗng/không bắt đầu bằng `rt_`, spec `docs/api/xac-thuc/lam-moi-token.md` chỉ liệt kê lỗi `401 unauthenticated` (`expired` / `reused`), không liệt kê `400 validation_failed`. Trả `401 expired` hay `400 validation_failed`?
- **Đã chọn:** Trả `401 unauthenticated` kèm `reason: "expired"` (`SessionService.cs:52-56`), không để lộ thông tin về định dạng token và khớp mô tả "token không có, hết hạn hoặc phiên đã thu hồi".

## 3. `POST /api/auth/logout` khi phiên đã hết hạn 7 ngày / 90 ngày nhưng JWT vẫn còn hạn
- **Câu hỏi:** Phiếu ghi "bỏ qua kiểm `revoked_at`" cho endpoint logout. Vậy trường hợp phiên đã hết hạn 7 ngày không dùng hoặc 90 ngày tuyệt đối (hoặc đã bị dọn khỏi DB) nhưng JWT vẫn còn hạn chữ ký/thời gian, có trả `204` luôn không?
- **Đã chọn:** Bỏ qua toàn bộ kiểm tra trạng thái phiên trong DB ở bước xác thực JWT riêng cho logout (`SessionAuthentication.cs:118-122`), vẫn kiểm chữ ký ES256, `alg`, `iss`, `aud`, `exp` và định dạng `sub`/`sid`. Trong `LogoutAsync`, UPDATE có điều kiện `user_id = sub AND revoked_at IS NULL` nên gọi lại vẫn trả `204` (idempotent).

## 4. Định dạng `Auth__JwtSigningKey` nhiều dòng trong file `.env` local
- **Thực trạng:** `EnvFile.cs` đọc file `.env` theo từng dòng nên không chứa được khóa PEM nhiều dòng nguyên bản (ngoài phạm vi sửa của phiếu).
- **Đã chọn:** Trong `JwtOptions.TryLoadSigningKey` (`JwtOptions.cs:38`), đổi chuỗi `\n` thành ký tự xuống dòng thật trước khi gọi `ImportFromPem`, để local viết được trên 1 dòng trong `.env`, còn trên Render dán PEM nhiều dòng trực tiếp vẫn chạy. Không sửa `EnvFile.cs`.
- **Cần chốt:** Giữ cách chuẩn hóa `\n` này hay tách sang phiếu khác để nâng cấp `EnvFile.cs` hỗ trợ multiline?

## 5. Cập nhật `last_seen_at` khi `POST /api/auth/refresh` thành công
- **Câu hỏi:** Spec và phiếu yêu cầu throttle `last_seen_at` (≥ 5 phút) khi kiểm access token (`OnTokenValidated`). Khi làm mới token thành công có cập nhật `last_seen_at` theo cùng ngưỡng 5 phút không?
- **Đã chọn:** Có (`SessionService.cs:115-118`). Ngay đầu transaction nhánh làm mới bình thường, code khóa dòng `sessions` không điều kiện bằng `SELECT revoked_at FROM sessions WHERE id = @sid FOR NO KEY UPDATE` (`SessionService.cs:103-112`) để giữ chặt thứ tự khóa `sessions → refresh_tokens` và ngăn sót refresh token mới `used_at IS NULL`, rồi cập nhật `last_seen_at` khi đã cách lần trước ≥ 5 phút (giữ `last_seen_at` chính xác cho TC-59 c).

## 6. Trạng thái tài khoản `users.status` (`PendingDeletion`)
- **Câu hỏi:** Có chặn xác thực/làm mới token khi `users.status != Active` không?
- **Đã chọn:** Chưa kiểm trong phiếu 4a vì xóa tài khoản chờ 7 ngày là tính năng Đợt 2 (ngoài phạm vi MVP tuần 2–8).

## 7. Môi trường kiểm thử
- Docker Desktop đã chạy (PostgreSQL `18.7-alpine3.25` qua Testcontainers); toàn bộ `127/127` test trong `apps/api` đều xanh.
