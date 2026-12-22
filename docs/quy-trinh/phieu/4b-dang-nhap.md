# Phiếu 4b – Đăng nhập bằng email và mật khẩu

Nhánh: `feat/api-login` (xếp trên `feat/api-session`, PR #20 của repo cũ; repo hiện tại: PR #1) · Worktree: `F:/learnops-wt/api-login` · Người làm: agy · Người review: Claude (+ review độc lập agy) · Trạng thái: Đang review (đã sửa sau review độc lập)

Mục 4 (xác thực): 4a phiên và token → **4b đăng nhập** → 4c đăng ký → 4d quên/đặt lại mật khẩu → 4e đổi mật khẩu, xác thực lại, thông tin tài khoản.

## 1. Mục tiêu
`POST /api/auth/login` chạy đúng spec: giới hạn IP, khóa theo cặp email + IP, Turnstile sau 3 lần sai, kiểm mật khẩu bằng hasher của ASP.NET Core Identity, đúng thì gọi `SessionService.CreateAsync` (phiếu 4a) và trả token. Phần khóa đăng nhập và Turnstile viết thành dịch vụ dùng lại được, vì 4c, 4d, 4e cần đến.

## 2. Nguồn bắt buộc đọc
- Spec: `docs/api/xac-thuc/dang-nhap.md` (toàn bộ), `docs/api/README.md` (quy ước, lỗi chung)
- SRS: FR-01 (acceptance criteria về khóa, Turnstile; luồng chính; E1, E5, E6, E7), BR-01, BR-02, BR-40, BR-46, BR-47, NFR-02, NFR-07
- ERD: bảng `login_lockouts`, `users`, `sessions` (`docs/erd.dbml`); entity có sẵn `Modules/Accounts/LoginLockout.cs`, `User.cs`
- ADR-0004 (IP thật, IPv6 gộp `/64`), ADR-0003
- STRIDE: `docs/bao-mat/stride-dang-nhap.md` (nhất là I2: băm mật khẩu giả)
- Code có sẵn: `Modules/Accounts/Sessions/*` (4a), `Common/Http/InternalKeyMiddleware.cs` (đặt `RemoteIpAddress` từ header BFF, xóa `X-Forwarded-For`), `Common/Http/WriteRateLimit.cs`, `Common/Errors/*`
- Tài liệu kỹ thuật 4a: `docs/ky-thuat/04a-phien-va-token.md` (cách viết, cách dựng test tranh chấp)

## 3. Phạm vi
**Làm:**
- `POST /api/auth/login` đủ các nhánh 200, 400, 401, 403, 423, 429 trong spec.
- `LoginLockoutService` (kiểm khóa, ghi lần sai, xóa bộ đếm) dùng chung cho xác thực lại và đổi mật khẩu sau này.
- `ITurnstileVerifier` gọi Cloudflare siteverify.
- Hàm chuẩn hóa IP cho khóa và giới hạn: IPv4 giữ nguyên, IPv6 lấy địa chỉ đầu dải `/64`.

**Không làm:** đăng ký (4c), đặt lại mật khẩu mở khóa (TC-03d, 4d), xác thực lại và đổi mật khẩu (4e), job dọn `login_lockouts` (TC-137, mục 7), đăng nhập Google/GitHub/passkey (đợt 2), phía BFF, chặn tài khoản `pending_deletion` (đợt 2, giống 4a), kiểm mật khẩu lộ HIBP (chỉ ở đặt mật khẩu).

## 4. Quyết định kỹ thuật đã chốt
- **Package:** không thêm. `PasswordHasher<User>` / `IPasswordHasher<User>` có sẵn trong shared framework (`Microsoft.Extensions.Identity.Core`), `IHttpClientFactory` cũng vậy. Nếu build cần package mới thì dừng, ghi câu hỏi.
- **Thứ tự kiểm** đúng như spec: giới hạn IP → dữ liệu hợp lệ → khóa email + IP → Turnstile (khi bộ đếm ≥ 3) → mật khẩu.
- **Giới hạn IP (BR-40):** policy rate limiter riêng tên `login-ip`, gắn vào endpoint bằng `RequireRateLimiting`. Fixed window 20 lần/phút, phân vùng theo IP đã chuẩn hóa. Trả 429 `rate_limited` + header `Retry-After` + `retryAfterSeconds` như `WriteRateLimit` đang làm (dùng lại `OnRejected`). Đếm cả request sai dạng. Sửa `WriteRateLimit.cs` để thêm policy, không đổi hành vi giới hạn 60 lần/phút hiện có.
- **Thiếu IP:** `RemoteIpAddress` null (BFF không gửi IP hợp lệ) thì không khóa được theo IP. Trả 500 `internal_error`, ghi log cảnh báo, không đọc DB. Không dùng IP của BFF, không dùng IP giả kiểu `0.0.0.0` (sẽ khóa chung mọi người).
- **Chuẩn hóa IP:** một hàm tĩnh trong `Common/Http/` (ví dụ `ClientIp.ToLimitKey(IPAddress)`): IPv4-mapped về IPv4; IPv6 giữ 64 bit đầu, 64 bit sau về 0. Dùng cho cả rate limiter lẫn cột `login_lockouts.ip`. `sessions.ip` vẫn lưu địa chỉ đầy đủ (4a đã làm).
- **Kiểm dữ liệu (400 `validation_failed`):** `email` bắt buộc, đúng dạng email, tối đa 254 ký tự; `password` bắt buộc, tối đa 128 ký tự (BR-01). Không kiểm tối thiểu 8 ở đăng nhập. Lỗi trả theo trường như mẫu spec. `userAgent` thiếu thì để null, dài quá 400 ký tự thì cắt (cột `varchar(400)`), theo cách 4a đang nhận user agent.
- **Email:** so không phân biệt hoa thường nhờ cột `citext` (BR-02). Trim khoảng trắng hai đầu trước khi dùng.
- **Khóa (bảng `login_lockouts`):**
  - Dòng có `locked_until` đã qua coi như bộ đếm = 0 (hết 15 phút khóa thì về 0).
  - `locked_until > now` → 423 `locked`, `retryAfterSeconds` = số giây còn lại làm tròn lên. Không kiểm mật khẩu, không tăng bộ đếm.
  - Ghi lần sai bằng **một câu** `INSERT ... ON CONFLICT (email, ip) DO UPDATE ... RETURNING` (SQL qua `Database.SqlQuery`/`ExecuteSql`, có tham số), không load rồi `SaveChanges`. Trong câu đó: dòng đã hết khóa thì đếm lại từ 1; đếm đến 5 thì đặt `locked_until = now + 15 phút`; luôn đặt `updated_at = now`. Hai request sai chạy song song không được mất lần đếm.
  - Lần sai thứ 5 vẫn trả 401; từ lần thứ 6 trả 423 (kể cả mật khẩu đúng).
  - Đăng nhập đúng: xóa dòng của cặp email + IP (`ExecuteDelete`).
  - Email chưa có tài khoản vẫn ghi lần sai và vẫn bị khóa (TC-132).
  - `turnstileRequired: true` trong 401 khi bộ đếm sau lần sai này ≥ 3.
  - Chấp nhận: nhiều request song song cùng qua bước kiểm khóa trước khi khóa được đặt; rate limiter 20 lần/phút chặn trần. Ghi đánh đổi này vào tài liệu kỹ thuật.
- **Turnstile (BR-46):**
  - Interface `ITurnstileVerifier` trong `Modules/Platform/Contracts/` (để module khác dùng qua contract), bản cài trong `Modules/Platform/` gọi `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` (form: `secret`, `response`, `remoteip`) qua `IHttpClientFactory`, timeout 3 giây.
  - Kết quả 3 trạng thái: `Passed`, `Failed`, `Unavailable`. Lỗi mạng, timeout, HTTP khác 200, JSON hỏng → `Unavailable`: cho qua và ghi log cảnh báo (không ghi token, không ghi secret).
  - Token thiếu hoặc rỗng → `Failed` ngay, không gọi mạng.
  - Bộ đếm ≥ 3 và kết quả `Failed` → 403 `turnstile_required`, không tăng bộ đếm, không kiểm mật khẩu.
  - Secret: biến `Turnstile__SecretKey`, thiếu thì API không khởi động (giống `Auth__JwtSigningKey`). `.env.example` ghi khóa test luôn qua của Cloudflare `1x0000000000000000000000000000000AA` kèm ghi chú khóa luôn trượt `2x0000000000000000000000000000000AA`.
  - Test thay `HttpMessageHandler` giả qua `ConfigurePrimaryHttpMessageHandler` hoặc thay hẳn `ITurnstileVerifier`; test riêng bản cài với handler giả (trả success true/false, chậm hơn 3 giây, 500, JSON hỏng). Không gọi mạng thật trong test.
- **Mật khẩu (NFR-02, STRIDE I2):**
  - Đăng ký `IPasswordHasher<User>` = `PasswordHasher<User>` mặc định.
  - Email không có tài khoản, hoặc tài khoản có `password_hash` null: vẫn gọi `VerifyHashedPassword` với một hash giả tạo sẵn một lần khi khởi động (cùng tham số hasher), kết quả luôn coi là sai. Trả đúng cùng mã, cùng `title`, cùng các trường như sai mật khẩu.
  - `SuccessRehashNeeded`: coi là đúng và cập nhật `password_hash` mới bằng `ExecuteUpdate`.
- **Thành công:** xóa dòng khóa, gọi `SessionService.CreateAsync(userId, userAgent, ip đầy đủ)` của 4a, trả 200 đúng mẫu spec (`sessionId`, token, `user.id`, `user.email`, `user.uiLanguage`, `user.uiTheme`). Ghi `activity_logs` không thuộc phiếu này.
- **Mã lỗi mới:** thêm `invalid_credentials` (401), `turnstile_required` (403), `locked` (423) vào `ApiError` và chuỗi `title` vi/en vào `ErrorTexts.resx`, `ErrorTexts.en.resx`, lấy đúng câu trong spec cho bản vi. Trường mở rộng `turnstileRequired` thêm vào `ApiProblemWriter` giống cách 4a thêm `reason`.
- **Log (NFR-07):** không ghi mật khẩu, email, token Turnstile, IP đầy đủ ra log. Log cảnh báo được ghi loại sự kiện (ví dụ "Turnstile không phản hồi"), không ghi dữ liệu người dùng.
- **Thời gian:** lấy từ `TimeProvider` (test dùng `FakeTimeProvider` của 4a).
- Code đặt trong `Modules/Accounts/Login/` (endpoint, `LoginService`, `LoginLockoutService`). `ModuleBoundaryTests` phải qua.

## 5. File được sửa / tạo
- `apps/api/src/LearnOps.Api/Modules/Accounts/Login/*` (mới), `Modules/Accounts/AccountsSetup.cs`
- `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/ITurnstileVerifier.cs` (mới), `Modules/Platform/Turnstile/*` (mới), `Modules/Platform/PlatformSetup.cs`
- `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs` (mới), `Common/Http/WriteRateLimit.cs`
- `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs`, `ApiProblemWriter.cs`, `ErrorTexts.resx`, `ErrorTexts.en.resx`
- `apps/api/src/LearnOps.Api/Program.cs` (chỉ khi cần map endpoint)
- `apps/api/tests/LearnOps.Api.Tests/*` (test mới; `ApiFactory` thêm secret Turnstile test, cho test chọn IP qua header `X-LearnOps-Client-IP`)
- `.env.example`
- `docs/ky-thuat/04b-dang-nhap.md` (theo mẫu `F:/learnops-wt/quy-trinh/docs/ky-thuat/_mau.md`)
- `docs/quy-trinh/phieu-4b-cau-hoi.md` (câu hỏi phát sinh)

## 6. Test phải có
Test tích hợp với Postgres thật (fixture có sẵn), không dùng InMemory. Mỗi test dùng email và IP riêng để bộ đếm rate limiter (trong RAM, dùng chung cả factory) không làm test khác đỏ.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| — | Đúng email + mật khẩu | 200, đủ trường như spec; `sessions` có 1 dòng với `ip` đầy đủ và `user_agent`; access token gọi được `/test/whoami` |
| — | Email khác hoa thường và có khoảng trắng hai đầu | 200 (BR-02) |
| — | Thiếu email; email sai dạng; thiếu mật khẩu; mật khẩu 129 ký tự | 400 `validation_failed`, `errors` đúng trường; bộ đếm sai không tăng |
| — | Mật khẩu đúng dài đúng 128 ký tự | 200 |
| — | Sai mật khẩu 1, 2 lần | 401 `invalid_credentials`, không có `turnstileRequired` (hoặc false) |
| TC-133 e | Sai lần 3 | 401 kèm `turnstileRequired: true`; lần 4 không token → 403 `turnstile_required`, `failed_count` vẫn 3 |
| TC-133 f | Như e, lần 4 token hợp lệ + mật khẩu đúng | 200; dòng khóa đã xóa |
| TC-133 g | Như e, lần 4 token hợp lệ + mật khẩu sai | 401 kèm `turnstileRequired: true`; `failed_count` = 4 |
| TC-133 d | Như e, Turnstile `Unavailable` + mật khẩu đúng | 200; có log cảnh báo |
| TC-03a | Sai 5 lần (có token từ lần 4) rồi lần 6 mật khẩu đúng | Lần 5: 401; lần 6: 423 `locked`, `retryAfterSeconds` ≈ 900 (trong khoảng 1..900) |
| TC-03b | Như TC-03a, IP khác, mật khẩu đúng | 200 |
| TC-03c | Như TC-03a, tua `FakeTimeProvider` quá 15 phút, IP 1 mật khẩu đúng | 200; dòng khóa đã xóa |
| — | Như TC-03a, tua quá 15 phút, sai 1 lần | 401 không kèm `turnstileRequired`; `failed_count` = 1 (đếm lại từ đầu) |
| TC-132 | Email có tài khoản và email chưa có, mỗi email sai 6 lần từ cùng IP | Hai email nhận cùng mã, `title` và tập trường ở từng lần (so JSON bỏ `traceId`, `retryAfterSeconds` cho phép lệch ≤ 1 giây); lần 6 đều 423 |
| TC-160 (phần làm được trong test) | Email chưa có tài khoản; tài khoản có `password_hash` null | Hasher vẫn được gọi đúng 1 lần mỗi request (bọc `IPasswordHasher<User>` đếm số lần gọi); trả 401 như sai mật khẩu |
| TC-110 | Khóa từ `2001:db8:1:1::10` | `2001:db8:1:1::99` mật khẩu đúng → 423; `2001:db8:1:2::10` → 200; `login_lockouts.ip` = `2001:db8:1:1::` |
| TC-102 | Khóa từ IP 1; gửi lại từ IP 1 kèm `X-Forwarded-For: 9.9.9.9` | 423 |
| TC-107 | Từ một IP, 21 lần đăng nhập sai, mỗi lần một email khác | Lần 1–20: 401; lần 21: 429 `rate_limited`, có header `Retry-After`; IP khác vẫn 200 |
| — | Một IPv6 trong cùng dải `/64` với IP vừa bị 429 | Cũng 429 (giới hạn gộp `/64`) |
| — | Thiếu IP (khóa nội bộ đúng, không gửi `X-LearnOps-Client-IP`) | 500 `internal_error`; `login_lockouts` không có dòng mới |
| — | 10 request sai song song cùng email + IP (bộ đếm bắt đầu 0, Turnstile giả luôn qua) | Sau cùng `failed_count` = 10 hoặc dòng đang khóa với số đếm đúng bằng số request đã ghi; không mất lần đếm. Thử ngược bằng cách đổi sang load rồi `SaveChanges` phải thấy đỏ |
| — | Hash cũ cần rehash (tạo bằng `PasswordHasherOptions.CompatibilityMode = IdentityV2`) | 200; `password_hash` trong DB đã đổi sang định dạng mới; đăng nhập lần sau vẫn 200 |
| — | `TurnstileVerifier` với handler giả: success true; success false; chậm 4 giây; HTTP 500; JSON hỏng; token rỗng | `Passed`; `Failed`; `Unavailable` (không chờ quá ~3 giây); `Unavailable`; `Unavailable`; `Failed` không gửi request |
| — | Thiếu `Turnstile__SecretKey` | API không khởi động, lỗi nói rõ thiếu biến (kiểm qua `IStartupValidator` như 4a, không dựng cả host) |
| — | Log của các request trên | Không chứa mật khẩu, email, token Turnstile, refresh token |

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
dotnet list package --vulnerable --include-transitive
```
Không cần migration mới (bảng `login_lockouts` đã có). Thấy cần đổi schema thì dừng, ghi câu hỏi ở `docs/quy-trinh/phieu-4b-cau-hoi.md`.

## 8. Tiêu chí xong
- Đủ test mục 6, lệnh mục 7 qua.
- `docs/ky-thuat/04b-dang-nhap.md` đủ 7 phần theo mẫu, trích `file:dòng` đúng. Ít nhất phải giải thích: hasher của ASP.NET Core Identity (PBKDF2, salt, số vòng, vì sao không SHA-256 trần) và rehash; băm giả để không lộ email qua thời gian phản hồi; khóa theo cặp email + IP thay vì theo tài khoản (vì sao không khóa cả tài khoản); UPSERT nguyên tử `ON CONFLICT ... RETURNING` và đánh đổi kiểm-rồi-làm; rate limiter fixed window (đánh đổi so với sliding window, bộ đếm trong RAM, BR-47); gộp IPv6 `/64`; Turnstile cho qua khi lỗi (fail open) và vì sao chấp nhận được ở đây.
- Không sửa file ngoài mục 5 (hoặc đã ghi lý do trong file câu hỏi).
- agy không commit, không push.

## 9. Câu hỏi của agy
Ghi vào `docs/quy-trinh/phieu-4b-cau-hoi.md`.

## 10. Kết quả review

### Review độc lập (agy, 21/12/2026)

| # | Mức độ | Phát hiện | Trạng thái |
|---|---|---|---|
| 1 | Vừa (cần Lộc chốt) | `TurnstileVerifier.ClassifyFailure` fail-open cả khi `missing-input-secret` / `invalid-input-secret` (chỉ `LogError`, chưa có cảnh báo/healthcheck). Mục #5 trong `docs/quy-trinh/phieu-4b-cau-hoi.md` đang ghi `ĐÃ CHỐT (Claude)` — chờ Lộc xác nhận trực tiếp. | Chờ Lộc chốt |
| 2 | Thấp–Vừa | `LoginService` gọi `lockouts.ResetAsync` ngoài transaction trước `sessions.CreateAsync`, và `SessionService.NormalizeUserAgent` chưa lọc byte `\0` (PostgreSQL `varchar(400)` lỗi `22021`). Nếu tạo phiên lỗi thì trả `500` nhưng bộ đếm khóa đã bị xóa. | **Đã sửa** (bỏ `\0` trong `NormalizeUserAgent` trước khi cắt độ dài; bọc `CreateAsync` + `ResetAsync` trong cùng transaction; thêm test trong `LoginTests.cs`) |
| 3 | Thấp | `scripts/kiem-api.py` (commit `aee0e8c`) âm thầm bỏ qua kiểm khi thiếu `ErrorTexts.resx`, chưa đối chiếu `ErrorTexts.en.resx`, chưa kiểm `code`/`status` của mẫu JSON và `ApiError.cs` với bảng `docs/api/README.md`. | **Đã sửa** (báo lỗi rõ khi thiếu `ErrorTexts*.resx`/`ApiError.cs`; kiểm đồng bộ khóa vi/en & giá trị không rỗng; đối chiếu `code`/`status` với `docs/api/README.md` và kiểm đủ `.title`/`.detail`) |
| 4 | Thấp | `/api/auth/login` chưa có `RequestSizeLimit` riêng và `Trim()` trước kiểm `254` ký tự; `JsonDocument.ParseAsync(stream)` ở `TurnstileVerifier` chưa giới hạn kích thước body phản hồi. | Ghi nhận để xử lý ở phiếu hardening sau |
| 5 | Thấp (quy trình) | Trạng thái và mục 10 của phiếu 4b bỏ trống; các mục #2, #3, #4 trong `docs/quy-trinh/phieu-4b-cau-hoi.md` chờ Lộc chốt, #1 và #5 mới ghi Claude chốt. | **Đã cập nhật** phiếu này; chờ Lộc duyệt câu hỏi mở |
