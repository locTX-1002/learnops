# Phiếu 4c1 – Yêu cầu đăng ký và email đăng ký

Nhánh: `feat/api-signup` (xếp trên `feat/api-login`, PR #21 của repo cũ; repo hiện tại: PR #2) · Worktree: `F:/learnops-wt/api-signup` · Người làm: agy · Người review: Claude · Trạng thái: Xong code, chờ Lộc merge (PR #22)

Mục 4 (xác thực): 4a phiên và token → 4b đăng nhập → **4c đăng ký** (4c1 yêu cầu đăng ký và email → 4c2 kiểm link, nhập mã, hoàn tất) → 4d quên/đặt lại mật khẩu → 4e đổi mật khẩu, xác thực lại, thông tin tài khoản.

## 1. Mục tiêu
`POST /api/auth/signup` chạy đúng spec: khách nhập email, API kiểm giới hạn rồi xếp email vào outbox. Worker gửi email (link 24 giờ + mã 6 số 15 phút, hoặc "bạn đã có tài khoản"); **link và mã tạo lúc gửi**, DB chỉ lưu hash. Chưa tạo tài khoản. Xong phiếu này, 4c2 chỉ còn đọc `signup_requests` để kiểm link, mã và tạo tài khoản.

## 2. Nguồn bắt buộc đọc
- Spec: `docs/api/xac-thuc/dang-ky.md` (toàn bộ), đọc lướt `kiem-link-dang-ky.md`, `nhap-ma-dang-ky.md`, `hoan-tat-dang-ky.md` để biết 4c2 sẽ dùng gì; `docs/api/README.md`
- SRS: FR-01 (đăng ký), UC-01, BR-02, BR-24, BR-29, BR-37, BR-39, BR-40, BR-44, BR-45, BR-46, BR-47, NFR-07
- ERD: `signup_requests`, `email_outbox`, `users` (`docs/erd.dbml`, đọc kỹ note của từng cột)
- ADR-0004 (IP, IPv6 `/64`, `request_ip <<= dải /64`), ADR-0006 (worker, gửi lại), ADR-0007 (tên miền email)
- Code có sẵn: `Modules/Platform/Email/*` (outbox, dispatcher, hạn mức, renderer), `Modules/Platform/Contracts/*`, `Modules/Accounts/Emails/TokenReuseAlertEmail.cs` (mẫu composer), `Modules/Accounts/Login/*` và `Common/Http/WriteRateLimit.cs`, `ClientIp.cs` (phiếu 4b)
- Tài liệu kỹ thuật `docs/ky-thuat/04b-dang-nhap.md` (cách viết, cách dựng test)

## 3. Phạm vi
**Làm:**
- `POST /api/auth/signup` đủ các nhánh 202, 400, 403 `turnstile_required`, 403 `signup_closed`, 429 `rate_limited`, 429 `email_quota_exhausted`.
- Composer `SignupLink` và `AlreadyRegistered` trong module Accounts: tạo dòng `signup_requests` lúc gửi, dựng nội dung email vi/en.
- Contract hạn mức email để API hỏi trước khi xếp hàng.
- Cấu hình mới: khóa HMAC của mã, địa chỉ công khai của web (BFF) để dựng link, số tài khoản tối đa.

**Không làm:** kiểm link, nhập mã, hoàn tất đăng ký, HIBP (4c2); đặt lại mật khẩu (4d); đăng ký Google/GitHub (đợt 2); job dọn `signup_requests` (mục 7); phía BFF.

## 4. Quyết định kỹ thuật đã chốt
- **Thứ tự kiểm** đúng sơ đồ hoạt động của spec: IP quá 5 lần/giờ → dữ liệu → Turnstile → còn chỗ (BR-37) → còn hạn mức email (BR-29) → vượt BR-24 thì bỏ qua không gửi → xếp outbox → 202.
- **Giới hạn IP (BR-40):** policy rate limiter `signup-ip`, fixed window 5 lần/giờ, phân vùng theo `ClientIp.ToLimitKey`, cách làm và `OnRejected` dùng lại như `login-ip`. Thiếu IP: 500 `internal_error` như 4b.
- **Dữ liệu:** `email` bắt buộc, trim, tối đa 254 ký tự, đúng dạng (dùng lại hàm kiểm email của 4b, đưa ra chỗ dùng chung nếu cần). `language`: `vi` hoặc `en`, thiếu thì `vi`, giá trị khác → 400. Chuỗi lỗi theo trường lấy từ `ErrorTexts*.resx`.
- **Turnstile:** luôn bắt buộc. `Failed` → 403, `Unavailable` → cho qua (đã có log trong verifier).
- **Còn chỗ (BR-37):** đếm toàn bộ dòng `users` (mọi tài khoản đều đã xác minh, BR-39). Số tối đa từ cấu hình `Signup__MaxAccounts`, mặc định 50. Đủ thì 403 `signup_closed`, cùng câu cho mọi email, không xếp email.
- **Hạn mức email (BR-29):** tách phần **chỉ đọc** của `EmailDispatcher.FindKindsOverQuotaAsync` ra một lớp dùng chung trong Platform (ví dụ `EmailQuota`), công khai qua contract `IEmailQuota` trong `Platform/Contracts`. Dispatcher vẫn gọi lớp đó và giữ nguyên việc dời email thông báo (`DeferNoticesAsync`); hành vi dispatcher không đổi, test `EmailDispatcherTests` cũ phải qua nguyên. Email loại đăng ký bị chặn → 429 `email_quota_exhausted` + `Retry-After` + `retryAfterSeconds` = số giây tới 00:00 UTC hôm sau (hết hạn mức ngày) hoặc tới đầu tháng sau (hết hạn mức tháng). Ghi log cảnh báo (không ghi email).
- **BR-24 (vượt thì vẫn 202, không xếp email):** đếm dòng `email_outbox` tạo trong 1 giờ qua, loại `SignupLink`, `AlreadyRegistered`, `ResetPassword`: theo `to_email` (citext) tối đa 3; theo `request_ip <<= dải /64` (IPv4: đúng địa chỉ) tối đa 10. Đếm và xếp hàng trong **một transaction có `pg_advisory_xact_lock` theo email** để hai request cùng email không cùng lọt qua mốc 3. Theo IP không khóa (chấp nhận lệch vài email khi đua, ghi vào tài liệu kỹ thuật).
- **Xếp hàng:** email chưa có tài khoản → `SignupLink`; đã có (so `users.email` citext) → `AlreadyRegistered` kèm `UserId`. Cả hai đều ghi `RequestIp` = IP đầy đủ, ngôn ngữ = `language`. Payload không chứa token, link, mã (contract đã ghi rõ).
- **Phản hồi 202:** `codeExpiresAt` = now + 15 phút, `resendAvailableAt` = now + 60 giây, tính lúc nhận request. Cùng phản hồi cho cả 3 trường hợp (email mới, email đã có, vượt BR-24).
- **Composer (chạy lúc worker gửi, trong module Accounts):**
  - Mỗi lần soạn: mở transaction, `pg_advisory_xact_lock` theo email, đọc dòng `signup_requests` mới nhất của email, tạo dòng mới, **chép** `code_attempts`, `code_fails_24h`, `code_fails_since`, `code_locked_until` từ dòng trước, và vô hiệu mã của mọi dòng cũ của email (đặt `code_expires_at` = now). Link cũ **không** bị vô hiệu (BR-39). Commit rồi mới trả nội dung.
  - Hết hạn khóa nhập mã thì bộ đếm `code_attempts` về 0 khi chép; cửa sổ 24 giờ quá hạn thì `code_fails_24h` về 0 và `code_fails_since` null (theo note ERD).
  - Link token: `sg_` + base64url(32 byte ngẫu nhiên), `token_hash` = SHA-256. Mã: `RandomNumberGenerator.GetInt32(0, 1_000_000)` định dạng 6 chữ số. `code_hash` = HMAC-SHA256(khóa, `"{id dòng}:{mã}"`).
  - `expires_at` = now + 24 giờ, `code_expires_at` = now + 15 phút (tính từ lúc gửi), `language` theo email, `request_ip` lấy từ email trong hàng đợi.
  - `AlreadyRegistered`: vẫn ghi một dòng như trên nhưng `token_hash` và `code_hash` tính từ chuỗi ngẫu nhiên 32 byte không gửi cho ai (note ERD), để 4c2 nhập mã phản hồi như email mới. Email chứa link đăng nhập và link quên mật khẩu, không chứa link hay mã đăng ký.
  - Gửi lỗi rồi worker thử lại: lần soạn sau tạo dòng mới (mã của lần trước chưa ai nhận được nên vô hiệu là đúng). Chấp nhận.
- **Link trong email:** `{App__PublicUrl}/signup/set-password?token=...`; email đã có tài khoản: `{App__PublicUrl}/login` và `{App__PublicUrl}/forgot-password`. `App__PublicUrl` bắt buộc, phải là URL `https` tuyệt đối (cho phép `http://localhost` khi môi trường Development), thiếu hoặc sai thì API không khởi động.
- **Nội dung email:** thêm khóa vào `AccountEmailTexts.resx` / `.en.resx`. Email đăng ký có: link, mã 6 số, hạn (24 giờ / 15 phút), dòng "nếu bạn không đăng ký, bỏ qua email này". Nếu `EmailRenderer` chưa dựng được nút bấm cho link, được phép thêm trường tùy chọn (ví dụ `ActionUrl`, `ActionLabel`) vào `EmailContent` và renderer, không đổi email đang có.
- **Khóa HMAC:** biến `Auth__CodeHmacKey`, base64 của ≥ 32 byte; thiếu hoặc ngắn thì API không khởi động, lỗi không in giá trị. `.env.example` ghi lệnh tạo (`openssl rand -base64 32`).
- **Log (NFR-07):** không ghi email, link, token, mã, IP đầy đủ.
- **Thời gian:** `TimeProvider`. Code đặt trong `Modules/Accounts/Signup/` (endpoint, service, composer). `ModuleBoundaryTests` phải qua.

## 5. File được sửa / tạo
- `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/*` (mới), `Modules/Accounts/AccountsSetup.cs`, `Modules/Accounts/Emails/AccountEmailTexts*.resx`
- `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailQuota.cs` (mới), `Modules/Platform/Email/EmailQuota.cs` (mới), `EmailDispatcher.cs`, `PlatformSetup.cs`; `EmailContent`/`EmailRenderer.cs` chỉ khi cần nút bấm
- `apps/api/src/LearnOps.Api/Modules/Accounts/Login/LoginEndpoints.cs` (chỉ để đưa hàm kiểm email ra chỗ dùng chung)
- `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs`, `Common/Errors/ApiError.cs`, `ErrorTexts*.resx`
- `apps/api/src/LearnOps.Api/Program.cs` (map endpoint)
- `apps/api/tests/LearnOps.Api.Tests/*`
- `.env.example`
- `docs/ky-thuat/04c1-yeu-cau-dang-ky.md`, `docs/quy-trinh/phieu-4c1-cau-hoi.md`

## 6. Test phải có
Postgres thật (fixture có sẵn). Mỗi test dùng email, IP riêng. Test đếm hạn mức hoặc đếm mọi dòng outbox dùng DB riêng (`CreateSeparateDatabaseAsync`, nhớ `ReleasePool`). Chạy worker/dispatcher thật với nơi gửi giả (`IEmailSender` giả có sẵn trong test email) để đọc email nhận được.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| TC-01 (bước 1–2) | Email mới đăng ký | 202 đúng 2 trường; outbox 1 dòng `signup_link`; **không có dòng `users`** |
| TC-106 | a) Trước khi worker chạy b) Chạy worker | a) Không có dòng `signup_requests`; không cột nào của outbox chứa token/mã b) Đúng 1 dòng, chỉ có hash; email nhận được có link chứa token mà SHA-256 khớp `token_hash` và mã mà HMAC khớp `code_hash`; hạn 24 giờ / 15 phút tính từ lúc gửi (tua đồng hồ giữa lúc xếp và lúc gửi để thấy khác biệt) |
| TC-05c, TC-79 (phần phản hồi) | Đăng ký `A@...` khi đã có `a@...` | 202 giống hệt email mới (so JSON); outbox `already_registered`; email có link đăng nhập + quên mật khẩu, không có link/mã đăng ký; vẫn có 1 dòng `signup_requests` với hash ngẫu nhiên; không tạo `users` |
| TC-05 | Cùng email gửi 4 lần trong 1 giờ | 4 lần 202; outbox 3 dòng |
| — | 2 request cùng email chạy song song khi đã có 2 dòng trong giờ | Chỉ thêm 1 dòng (khóa theo email). Thử ngược bỏ khóa → thấy đỏ (dựng tất định như 4a/4b, không sleep) |
| TC-05b (phần đếm theo IP) | Đặt sẵn 10 dòng outbox (loại đăng ký/đặt lại) trong giờ với `request_ip` cùng IPv4 Y | Đăng ký email mới từ Y: 202, không thêm dòng. Xem ghi chú dưới bảng |
| TC-110 (phần BR-24) | Đặt sẵn 10 dòng outbox trong giờ với `request_ip` trong cùng dải `/64` của IPv6 X | Đăng ký từ một địa chỉ khác cùng dải: 202, không thêm dòng; từ dải `/64` khác: thêm dòng |
| TC-108 | Cùng IP, 6 lần đăng ký trong 1 giờ, 6 email | Lần 6: 429 `rate_limited`, `Retry-After`; không thêm dòng outbox |
| — | Thiếu email, email sai dạng, email 255 ký tự, `language` = `fr` | 400 đúng trường; không ghi outbox |
| TC-133 a, b, c, d | Token hợp lệ; token trượt; không token; Turnstile `Unavailable` | a) 202, có outbox b), c) 403 `turnstile_required`, không outbox, không `signup_requests` d) 202, có log cảnh báo |
| TC-95 (bước 1) | `Signup__MaxAccounts` = 3, đã có 3 `users`; đăng ký email mới và email đã có | Cả hai 403 `signup_closed` cùng JSON; không outbox |
| TC-134 (phần a) | DB riêng: hôm nay đã gửi 70 email đăng ký | 429 `email_quota_exhausted`, `retryAfterSeconds` = số giây tới 00:00 UTC; không outbox; có log cảnh báo |
| — | DB riêng: đã gửi 100/100 hôm nay | 429 `email_quota_exhausted` |
| — | Gửi lại (2 lần đăng ký cùng email, worker gửi cả hai) | 2 dòng `signup_requests`; dòng cũ `code_expires_at` đã về thời điểm gửi lần 2, `expires_at` (link) giữ nguyên; dòng mới chép `code_attempts`, `code_fails_24h`, `code_fails_since`, `code_locked_until` của dòng cũ (đặt sẵn giá trị khác 0 cho dòng cũ để kiểm) |
| — | Dòng cũ có `code_locked_until` đã qua và `code_attempts` = 5 | Dòng mới `code_attempts` = 0 |
| — | Email `language` = `en` | Email tiếng Anh, `signup_requests.language` = `en` |
| — | Thiếu `Auth__CodeHmacKey`, khóa ngắn hơn 32 byte, thiếu `App__PublicUrl`, `App__PublicUrl` là `http://` ngoài Development | API không khởi động, lỗi nói rõ biến nào (kiểm qua `IStartupValidator`) |
| — | Log của các request và lần gửi trên | Không chứa email, token, mã, IP đầy đủ |
| — | `EmailDispatcherTests` cũ | Qua nguyên, không sửa kỳ vọng |

Ghi chú TC-05b: giới hạn 5 lần/giờ mỗi IP (BR-40) chặn trước khi tới 10 email/giờ của BR-24, nên với đăng ký thì BR-24 theo IP chỉ thấy được khi tính chung với đặt lại mật khẩu (4d). Ở phiếu này kiểm phần đếm theo IP bằng cách đặt sẵn dòng outbox (hai dòng TC-05b, TC-110 trong bảng), không cần gửi 11 request.

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
dotnet list package --vulnerable --include-transitive
```
Chạy `dotnet test` đủ 2 lần liền đều xanh (tránh test chập chờn vì kết nối DB). Không cần migration (bảng đã có). Thấy cần đổi schema thì dừng, ghi câu hỏi.

## 8. Tiêu chí xong
- Đủ test mục 6, lệnh mục 7 qua, thử ngược các quy tắc: khóa theo email khi đếm BR-24, chép bộ đếm sang dòng mới, vô hiệu mã cũ nhưng giữ link cũ, HMAC gắn id dòng, chặn khi hết hạn mức đăng ký, giới hạn 5/giờ.
- `docs/ky-thuat/04c1-yeu-cau-dang-ky.md` đủ 7 phần theo mẫu `docs/ky-thuat/_mau.md`, trích `file:dòng` đúng. Ít nhất giải thích: xác minh email trước (vì sao chưa tạo tài khoản), outbox và tạo link lúc gửi (vì sao DB không giữ token gốc), HMAC cho mã 6 số (vì sao không băm trần), advisory lock theo email, chép bộ đếm xuyên các lần gửi, phản hồi giống nhau để không dò email, hạn mức email để dành cho người đã có tài khoản.
- Không sửa file ngoài mục 5 (hoặc đã ghi lý do).
- agy không commit, không push.

## 9. Câu hỏi của agy
Ghi vào `docs/quy-trinh/phieu-4c1-cau-hoi.md`.

## 10. Kết quả review
- **Vòng 1 (Claude, 21/12/2026):** 6 lỗi, agy sửa ở `ecf5589`: email lỗi `SaveChanges` làm entity rò sang email sau trong cùng lượt (mỗi email một scope riêng); IP dạng `::ffff:a.b.c.d`; test `TC05c_TC79` kiểm thiếu trường; `SeedOutboxAsync` để `Queued` trên DB dùng chung; `int.TryParse` thiếu `InvariantCulture`; ngôn ngữ email lấy ngầm từ `CurrentUICulture`. Xem bảng Nhật ký sửa lỗi trong `AGENTS.md`.
- **P1-1 (gửi lại sau lỗi mơ hồ ra mã khác):** Lộc chọn cách D, làm ở phiếu `4c1b-giu-noi-dung-email.md` (`3b7214b`, `959fe50`), ADR-0008, ERD 0.12 Lộc duyệt 22/12/2026.
- **agy soát độc lập (22/12/2026, chế độ chỉ đọc):** xác nhận ADR-0008 không còn gửi 2 nội dung khác nhau. Một mục thấp: ghi `Sent` không kiểm số dòng, nên khi đã mất quyền giữ vẫn log "Đã gửi email". Claude sửa: kiểm `updated == 0` và log cảnh báo, kèm test `Gui_xong_nhung_mat_quyen_giu_truoc_khi_ghi_sent_thi_log_canh_bao_khong_bao_da_gui` (đỏ trước khi sửa). Thêm chú thích thứ tự byte của Guid trong AAD (`EmailContentSealer`).
- **Sau rebase lên 4b mới (22/12/2026):** 5 test đăng ký đỏ `403 signup_closed` vì test 4b mới thêm user vào DB dùng chung, vượt trần 50 (cùng nguyên nhân dòng 22/12 của 4c2 trong `AGENTS.md`). Sửa như 4c2: host dùng DB chung đặt `ApiFactory.SharedDbMaxAccounts`.
- **Kiểm độc lập:** build `-warnaserror`, `dotnet format`, migration khớp model, toàn bộ test 2 lần, `kiem-tai-lieu`, `doi-chieu-kien-truc`, `kiem-api`, `kiem-tc`, `kiem-trich-dan` 0 lỗi (rebase lên 4b làm lệch 32 trích dẫn ở 04a/04b, đã sửa).
