# 04c1 – Yêu cầu đăng ký và email đăng ký

Phiếu: `docs/quy-trinh/phieu/4c1-yeu-cau-dang-ky.md` · PR: (nhánh `feat/api-signup`, chờ mở) · Spec: `docs/api/xac-thuc/dang-ky.md` · Đọc trước: [bản đồ học](README.md)

Tài liệu này giải thích bước 1 của đăng ký: API `POST /api/auth/signup` kiểm giới hạn, xếp email vào hàng đợi `email_outbox`, và worker tạo link (24 giờ) cùng mã 6 số (15 phút) ngay lúc gửi. Đọc xong bạn sẽ trả lời được chức năng làm gì cho người dùng, dữ liệu đi qua những đâu, code nằm ở file nào, vì sao chọn từng kỹ thuật và các lỗi thật đã gặp khi review phiếu 4c1.

## 0. Tóm tắt trong 3 dòng
`POST /api/auth/signup` kiểm lần lượt: giới hạn IP (5 lần/giờ) → dữ liệu đầu vào → Turnstile (bắt buộc) → còn chỗ dưới trần 50 tài khoản (BR-37) → hạn mức email (BR-29) → khóa theo email và đếm BR-24 (3/giờ/email, 10/giờ/IP) → xếp hàng đợi `email_outbox` (`payload = null`) rồi trả `202` giống nhau cho mọi email.
Kỹ thuật chính gồm mẫu **Outbox** kết hợp tạo link/mã ngay lúc gửi, **SHA-256** cho link dài và **HMAC-SHA256** gắn `id` dòng cho mã 6 số, khóa giao dịch **`pg_advisory_xact_lock`** theo email, chép bộ đếm sai khi gửi lại, tách **DI scope** riêng cho mỗi email trong worker và hợp đồng chỉ đọc **`IEmailQuota`**.
Điều quan trọng nhất cần nhớ: chưa tạo dòng `users` ở bước này, DB không bao giờ giữ link/mã gốc, và mọi nhánh (email mới, email đã có, vượt BR-24) đều trả cùng phản hồi `202` để chống dò email.

## 1. Chức năng này làm gì (nghiệp vụ)
Khách nhập email (kèm token chống bot Turnstile và ngôn ngữ `vi`/`en`) trên trang đăng ký; BFF gọi `POST /api/auth/signup` kèm khóa nội bộ và IP thật của khách. API **chưa** tạo tài khoản mà chỉ xếp một yêu cầu gửi email để worker gửi sau.

**Ví dụ cụ thể từ đầu tới cuối:**
1. **10:00:00 (lần 1, email mới):** Lan ở IP `203.0.113.10` bấm Đăng ký bằng `  Lan@Example.com  `, ngôn ngữ `vi`, có token Turnstile hợp lệ. API bỏ khoảng trắng đầu/cuối, kiểm IP chưa quá 5 lần/giờ, kiểm `users` chưa đủ 50, kiểm hạn mức email chưa hết 70/100 ngày, rồi xếp 1 dòng `signup_link` (`payload = null`, `request_ip = 203.0.113.10`) vào `email_outbox`. API trả `202 Accepted` gồm `{ codeExpiresAt: 10:15:00, resendAvailableAt: 10:01:00 }`. Lúc này bảng `users` và `signup_requests` đều **chưa** có dòng nào của Lan.
2. **10:05:00 (worker gửi email):** Vì mạng chậm 5 phút, lúc **10:05:00** worker mới nhận dòng `email_outbox` của Lan. Ngay lúc gửi, composer sinh link `sg_...` (hạn `10:05:00 + 24 giờ` = ngày hôm sau) và mã 6 số `482913` (hạn `10:20:00`, đủ 15 phút tính từ lúc gửi), lưu **bản băm** vào `signup_requests` rồi gửi email cho Lan.
3. **10:07:00 (bấm Gửi lại):** Giả sử trước đó Lan đã gõ sai mã 3 lần (`code_attempts = 3`, `code_fails_24h = 4`). Lan bấm Gửi lại từ IP `::ffff:203.0.113.10`. API chuẩn hóa IP về `203.0.113.10`, thấy email mới có 1/3 và IP có 1/10 trong giờ qua nên xếp thêm 1 dòng `email_outbox`. Worker tạo dòng `signup_requests` mới: **chép** bộ đếm `(3, 4, ...)` sang dòng mới, đặt `code_expires_at = 10:07:00` để **vô hiệu mã cũ** `482913`, nhưng **giữ nguyên** `expires_at` của link cũ (đủ 24 giờ theo BR-39).
4. **10:09:00 và 10:10:00 (spam thêm 2 lần):** Lần 3 xếp được (đủ 3 email/giờ). Lần 4 API vẫn trả `202` với cùng khuôn JSON nhưng **không** xếp thêm dòng `email_outbox` (BR-24).
5. **10:11:00 (lần 5 vs lần 6 từ cùng IP):** Lần 5 vẫn trả `202` (chưa vượt giới hạn 5 request/giờ/IP). Lần 6 từ `203.0.113.10` bị middleware chặn ngay bằng `429 rate_limited` kèm header `Retry-After` (BR-40).
6. **Email đã có tài khoản:** Minh nhập `MINH@EXAMPLE.COM` (đã có user `minh@example.com`). API vẫn trả `202` giống hệt Lan, nhưng xếp loại `already_registered` kèm `user_id` của Minh. Worker gửi thư báo "bạn đã có tài khoản" (chỉ có link đăng nhập và quên mật khẩu, không có link `sg_` hay mã 6 số), **nhưng vẫn ghi một dòng `signup_requests`** mang hash ngẫu nhiên để bước nhập mã (4c2) không lộ email của Minh (BR-45).
7. **Hệ thống hết chỗ hoặc hết hạn mức email:** Khi đã có đủ 50 tài khoản (BR-37), mọi email đều nhận `403 signup_closed` cùng một JSON. Khi đã gửi 70 email đăng ký trong ngày UTC (hoặc 100 email tổng/ngày, hoặc 2.900/3.000/tháng — BR-29), API trả `429 email_quota_exhausted` kèm `retryAfterSeconds` tới 00:00 UTC hôm sau hoặc đầu tháng sau.

**Các quy tắc nghiệp vụ chính và vì sao cần chúng:**
- **Chưa tạo `users` khi chưa xác minh email (FR-01, BR-37, BR-39):** Chống kẻ xấu đăng ký trước bằng email người khác hoặc chiếm hết trần 50 tài khoản.
- **Trần 50 tài khoản (`Signup__MaxAccounts`, BR-37):** Kiểm soát quy mô gói miễn phí; trả `403 signup_closed` giống nhau cho mọi email để không lộ email nào đã tồn tại.
- **Hạn mức email chừa riêng cho người cũ (BR-29, BR-44):** Gói miễn phí Resend có 100 email/ngày và 3.000/tháng; đăng ký chỉ được dùng tối đa 70/ngày và 2.900/tháng để người dùng cũ vẫn nhận được email đặt lại mật khẩu và cảnh báo bảo mật.
- **Giới hạn BR-24 (3 email/giờ/địa chỉ, 10 email/giờ/IP, tính chung đăng ký và đặt lại mật khẩu):** Ngăn kẻ xấu spam hộp thư nạn nhân hoặc đốt hạn mức email, vẫn trả `202` để không lộ trạng thái.
- **Giới hạn `signup-ip` (5 request/giờ/IP, gộp IPv6 `/64`, BR-40, BR-47):** Chặn bot dội request ngay trên RAM trước khi chạm DB hay Turnstile.
- **Turnstile bắt buộc, fail open khi Cloudflare lỗi (BR-46):** Cản bot tự động đăng ký; nhưng nếu Cloudflare sự cố thì tạm cho qua có ghi log để không chặn người dùng thật.
- **Chống lộ email ở cả bước yêu cầu lẫn bước nhập mã (BR-02, BR-20, BR-45, TC-05c, TC-79):** Phản hồi `202` giống nhau, không tạo khác biệt giữa email mới/đã có/vượt BR-24, và vẫn ghi dòng `signup_requests` với hash ngẫu nhiên cho email đã có.
- **Không lưu token/mã gốc trong DB, không ghi bí mật vào log (BR-29, BR-45, NFR-07):** Lộ DB hoặc log vẫn không lấy được link, mã 6 số, khóa HMAC hay email.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  actor K as Khách
  participant B as Trình duyệt
  participant F as BFF
  participant R as RateLimiter (signup-ip)
  participant E as SignupEndpoints
  participant S as SignupService
  participant T as TurnstileVerifier
  participant Q as EmailQuota
  participant D as PostgreSQL
  participant W as EmailDispatcher + Composer

  K->>B: Nhập email, chọn ngôn ngữ, hoàn thành Turnstile
  B->>F: POST /signup
  F->>R: POST /api/auth/signup (+ khóa nội bộ + X-LearnOps-Client-IP)
  Note over R: Gộp IPv6 /64, tối đa 5 lần/giờ/IP
  alt Quá 5 lần/giờ/IP
    R-->>F: 429 rate_limited + Retry-After
    F-->>B: Báo đợi N giây rồi thử lại
  else Còn lượt (hoặc thiếu IP)
    R->>E: Chuyển vào endpoint
    alt Thiếu IP thật
      E-->>F: 500 internal_error + log cảnh báo
    else email hoặc language sai
      E-->>F: 400 validation_failed
    else Hợp lệ
      E->>S: RequestSignupAsync
      Note over S: Chuẩn hóa IPv4-mapped (MapToIPv4)
      S->>T: VerifyAsync (bắt buộc, timeout 3s)
      alt Failed
        S-->>F: 403 turnstile_required
      else Passed hoặc Unavailable (ghi log)
        S->>D: COUNT(*) users
        alt >= Signup__MaxAccounts (BR-37)
          S-->>F: 403 signup_closed
        else Còn chỗ
          S->>Q: GetStateAsync (chỉ đọc)
          alt SignupLink bị chặn (BR-29)
            S-->>F: 429 email_quota_exhausted + Retry-After
          else Còn hạn mức
            S->>D: BEGIN + pg_advisory_xact_lock(signup-outbox, email)
            S->>D: Đếm BR-24 theo email (< 3) và request_ip <<= cidr (< 10)
            opt Chưa vượt BR-24
              S->>D: Tra users.email (citext) -> INSERT email_outbox (payload=null)
            end
            S->>D: COMMIT
            S-->>F: 202 { codeExpiresAt, resendAvailableAt }
          end
        end
      end
    end
  end

  Note over W,D: Sau khi commit, worker xử lý từng email trong một DI scope riêng
  W->>D: ClaimNextAsync (QuotaLockKey + FOR UPDATE SKIP LOCKED) rồi COMMIT
  W->>D: BEGIN + HoldClaimAsync (SELECT 1 ... FOR UPDATE kiểm claimed_until)
  alt Mất quyền giữ việc
    D-->>W: ROLLBACK + EmailClaimLostException -> bỏ qua, không gửi
  else Vẫn giữ việc
    W->>D: pg_advisory_xact_lock(signup-request, email)
    W->>D: Đọc dòng mới nhất, chép bộ đếm, vô hiệu code_expires_at cũ (giữ expires_at)
    W->>D: Sinh token sg_ (SHA-256) + mã 6 số (HMAC id:code) hoặc hash ngẫu nhiên
    W->>D: INSERT signup_requests + COMMIT
  end
  alt Đã có content_sealed
    W->>W: EmailContentSealer.Unseal(id, content_sealed)
    Note over W: Lỗi giải mã -> failed, last_error=content_unreadable, xóa content_sealed, không gửi
  else Chưa có content_sealed
    W->>W: Compose -> EmailContentSealer.Seal(id, content)
    W->>D: UPDATE email_outbox SET content_sealed=... WHERE StillClaimed
    Note over W: 0 dòng (mất việc) -> không gửi
  end
  W->>W: Đặt handedToProvider=true -> EmailRenderer mã hóa HTML -> gửi SMTP/Resend
  W->>D: Xong (sent / lần lỗi cuối failed / expired) -> xóa content_sealed=null
```

Bảng từng bước:

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `InternalKeyMiddleware` | Kiểm khóa nội bộ, bỏ `X-Forwarded-For`, đọc `X-LearnOps-Client-IP`, `MapToIPv4()` và bỏ `ScopeId` | `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:52-68` | Thiếu/sai khóa trả `401 internal_key_invalid`; IP hỏng để `null` |
| 2 | `WriteRateLimit` | Policy `signup-ip`: gộp IPv6 `/64`, tối đa 5 request/giờ/IP | `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:15`, `54-99` | Vượt trần trả `429 rate_limited` + header `Retry-After` + `retryAfterSeconds` |
| 3 | `SignupEndpoints` | Kiểm `RemoteIpAddress != null`; trim email, validate `email` (dùng lại `LoginEndpoints.IsValidEmail`) và `language` (`null`/`""` → `vi`, khớp chính xác `vi`/`en`) | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs:23-39`, `171-216` (4c2 tách `ValidateEmail` để dùng chung) | Thiếu IP trả `500 internal_error`; sai dữ liệu trả `400 validation_failed` |
| 4 | `SignupService` | Chuẩn hóa `MapToIPv4()` ngay đầu hàm cho cả caller nội bộ/test | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:40` | Đảm bảo lưu đúng IPv4 và khớp `<<= ipv4/32` khi đếm BR-24 |
| 5 | `TurnstileVerifier` | Gọi Cloudflare bắt buộc trước khi chạm DB | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:41-45` | `Failed` trả `403 turnstile_required`; `Unavailable` cho qua có ghi log |
| 6 | `SignupService` | Đếm `users`, so với `SignupOptions.MaxAccounts` (BR-37) | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:47-52` | Đủ chỗ trả `403 signup_closed` cùng JSON cho mọi email |
| 7 | `EmailQuota` | Kiểm hạn mức ngày/tháng UTC qua `IEmailQuota` (chỉ đọc, BR-29) | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:54-61`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs:13-56` | Hết hạn mức trả `429 email_quota_exhausted` + `Retry-After` + `retryAfterSeconds` |
| 8 | `SignupService` | Mở transaction, `pg_advisory_xact_lock("signup-outbox", email)`, đếm email (< 3) và `request_ip <<= cidr` (< 10), xếp `email_outbox` (`payload = null`) | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs:78-127`, `130-135` | Vượt BR-24 vẫn trả `202` nhưng không xếp email |
| 9 | `EmailDispatcher` | Mỗi email tạo 1 DI scope và `DbContext` riêng; nhận việc dưới `QuotaLockKey` + `SKIP LOCKED` và commit trước khi compose | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:18-40`, `74-100` | Lỗi `SaveChanges` của email 1 bị cô lập hoàn toàn, không rò sang email 2 |
| 10 | `SignupLinkEmail` / `AlreadyRegisteredEmail` + `SignupRequestFactory` | Đọc `email.Language` từ `QueuedEmail`; khóa `pg_advisory_xact_lock("signup-request", email)`, chép bộ đếm sai, vô hiệu `code_expires_at` cũ (giữ `expires_at`), sinh token `sg_` + mã 6 số (hoặc hash ngẫu nhiên), ghi `signup_requests` | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEmails.cs:9-62`, `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs:21-98` | Lỗi thì transaction rollback, `EmailDispatcher` ghi `queued` để thử lại sau |
| 11 | `EmailContentSealer` + `EmailDispatcher` + `EmailRenderer` | Nếu đã có `content_sealed` thì `Unseal` (lỗi → `failed`, `last_error = "content_unreadable"`, xóa `content_sealed`, không gửi). Chưa có thì compose → `Seal` → `UPDATE ... StillClaimed` (0 dòng → bỏ qua không gửi). Chỉ đặt `handedToProvider = true` sau khi ghi xong, gửi SMTP/Resend với khóa `outbox/{id}`; xóa `content_sealed` khi `sent`, lỗi lượt cuối (`failed`), hoặc quá hạn (`expired`) | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailContentSealer.cs`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs` | Gửi lại sau lỗi mơ hồ luôn gửi đúng nội dung cũ cùng khóa `outbox/{id}` (ADR-0008, sửa lỗi P1-1) |

**Các nhánh lỗi chính:**
- Quá 5 request/giờ/IP (gộp IPv6 `/64`) → `429 rate_limited` + `Retry-After` → người dùng chờ đúng số giây rồi thử lại.
- Thiếu IP thật do BFF gửi lỗi → `500 internal_error` → không đọc DB, ghi log cảnh báo.
- Email rỗng/sai dạng/quá 254 ký tự, hoặc `language` khác `vi`/`en` → `400 validation_failed` → hiển thị lỗi từng trường theo ngôn ngữ.
- Thiếu hoặc sai token Turnstile → `403 turnstile_required` → BFF yêu cầu xác nhận lại chống bot.
- Đủ trần `Signup__MaxAccounts` (mặc định 50) → `403 signup_closed` → thông báo tạm đóng đăng ký (giống nhau mọi email).
- Hết hạn mức email đăng ký (70/100 ngày, 2.900/3.000 tháng UTC) → `429 email_quota_exhausted` + `Retry-After` → báo thử lại vào ngày/tháng sau.

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailQuota.cs` | Contract chỉ đọc để `Accounts` hỏi hạn mức email mà không đụng ruột `Platform` | 1 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs` | Hàm tính hạn mức ngày/tháng UTC dùng chung cho API và worker | 2 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupPolicy.cs` | Các hằng số nghiệp vụ (50 tài khoản, 3/giờ/email, 10/giờ/IP, 24 giờ, 15 phút, 60 giây) | 3 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupOptions.cs` | Kiểm `Auth__CodeHmacKey`, `App__PublicUrl`, `Signup__MaxAccounts` khi khởi động (`InvariantCulture`) | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCrypto.cs` | Sinh token `sg_`, mã 6 số, SHA-256, HMAC gắn `id` dòng và khóa advisory lock 64-bit | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupService.cs` | Toàn bộ luồng kiểm Turnstile → BR-37 → BR-29 → BR-24 trong transaction có khóa → xếp outbox | 6 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupRequestFactory.cs` | Tạo dòng `signup_requests` lúc worker gửi, chép bộ đếm sai, vô hiệu mã cũ, giữ link cũ | 7 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEmails.cs` | Hai composer `SignupLinkEmail` và `AlreadyRegisteredEmail` | 8 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs` | Endpoint `POST /api/auth/signup`, kiểm IP, validate, gắn `Retry-After` | 9 |
| `apps/api/tests/LearnOps.Api.Tests/SignupOptionsTests.cs` | Unit test kiểm cấu hình khởi động và chặn URL bẩn (`?query`, `#fragment`, `user:pass@`, `localhost.evil.com`) | 10 |
| `apps/api/tests/LearnOps.Api.Tests/SignupTests.cs` | Bộ test tích hợp Postgres thật: luồng chính, BR-24/29/37/39/40/45, tranh chấp 2 chỗ, cô lập `DbContext` worker, IPv4-mapped và mốc biên | 11 |

**File của phiếu trước đã sửa (và lý do):**
- `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailComposer.cs:6-14`, `26`: thêm `UiLanguage Language` và `DateTimeOffset ClaimedUntil` vào `QueuedEmail` để composer không đọc ngầm `CurrentUICulture` và kiểm được quyền giữ việc.
- `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:18-40`, `105-108`, `167-172`: tạo DI scope (và `DbContext`) riêng cho mỗi email; dùng chung `EmailQuota.EvaluateAsync`; truyền `email.Language` và `claimedUntil` vào `QueuedEmail`.
- `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailRenderer.cs`: hỗ trợ nút bấm (`ActionUrl`, `ActionLabel`) và đoạn chân trang (`FooterParagraphs`) có mã hóa HTML.
- `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:15`, `54-99`: thêm policy `signup-ip` (5 lần/giờ/IP, gộp IPv6 `/64`).
- `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs`, `ErrorTexts.resx`, `ErrorTexts.en.resx`: thêm mã `signup_closed`, `email_quota_exhausted` và thông báo song ngữ.
- `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:29`: đăng ký module đăng ký và parse `Signup__MaxAccounts` bằng `NumberStyles.Integer` + `CultureInfo.InvariantCulture`.
- `docs/quy-trinh/phieu-4c1-cau-hoi.md:24-26`: đính chính mục 4 (`InternalKeyMiddleware` đã `MapToIPv4()`, `SignupService` nay cũng tự chuẩn hóa).

## 4. Các kỹ thuật dùng

### 4.1 Xác minh email trước (chưa tạo dòng `users`)
- **Là gì:** Thay vì tạo sẵn tài khoản "chưa xác minh" rồi chờ người dùng bấm link, hệ thống chỉ ghi một yêu cầu tạm vào `signup_requests`. Dòng `users` chỉ xuất hiện ở phiếu 4c2 sau khi người dùng mở link hoặc nhập đúng mã 6 số rồi đặt mật khẩu.
- **Dùng ở đâu:** `SignupService.cs:47-52` (đếm toàn bộ `users` cho trần 50) và `SignupService.cs:119-125` (chỉ chèn `email_outbox`).
- **Vì sao cần:** Đáp ứng FR-01, BR-37, BR-39. Nếu tạo `users` trước, kẻ xấu gõ email người khác là chiếm chỗ trong trần 50 tài khoản và phát sinh thêm việc dọn tài khoản chưa xác minh.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Tạo `users` ngay với `email_verified_at = null` | Ít bảng hơn (bỏ `signup_requests`) | Dễ bị chiếm email/chiếm chỗ trần 50, cần job dọn riêng | Trái BR-37 và BR-39 |

- **Có tối ưu hơn được không:** Cách hiện tại đơn giản nhất và sạch nhất cho mọi quy mô.

### 4.2 Outbox pattern và sinh link/mã ngay lúc gửi
- **Là gì:** Thay vì viết sẵn mật thư rồi để trong hàng đợi, API chỉ ghi một phiếu yêu cầu ("gửi email xác minh cho địa chỉ này") với `payload = null`. Khi worker thực sự cầm phiếu đi gửi, *lúc đó* composer mới sinh link `sg_...` và mã 6 số, chỉ lưu bản băm xuống DB rồi đưa thẳng nội dung cho SMTP/Resend.
- **Dùng ở đâu:** `SignupService.cs:119-125` (`payload = null`), `EmailDispatcher.cs:167-172`, `SignupEmails.cs:16-32`, `SignupRequestFactory.cs:85-86` (hạn 24 giờ / 15 phút tính từ lúc gửi).
- **Vì sao cần:** Đáp ứng BR-29 và TC-106. Nếu bảng `email_outbox` bị lộ hoặc worker gửi chậm vài phút, không lộ token gốc và người dùng vẫn đủ 24 giờ / 15 phút kể từ lúc email rời máy chủ.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Sinh token/mã ở API rồi lưu vào `email_outbox.payload` | Dễ debug khi test | Lộ token trong DB; thời gian sống bị trừ khi xếp hàng chờ | Trái BR-29 và TC-106 |

- **Có tối ưu hơn được không:** Đã bổ sung cột `content_sealed` (phiếu 4c1b, ADR-0008) để lần gửi lại luôn dùng lại đúng nội dung cũ (mục 4.8).

### 4.3 SHA-256 cho link dài, HMAC-SHA256 gắn `id` dòng cho mã 6 số
- **Là gì:** Token link (`sg_` + 32 byte ngẫu nhiên = 256 bit) không thể dò thử nên băm SHA-256 trần là đủ. Ngược lại, mã 6 số chỉ có 1 triệu khả năng (`000000`–`999999`): nếu băm SHA-256 trần thì lộ DB là dò ra hết chưa tới 1 giây. HMAC-SHA256 trộn thêm khóa bí mật `Auth__CodeHmacKey` (nằm ngoài DB) và chuỗi `"{id dòng}:{mã}"` để chặn dò offline lẫn chặn tráo `code_hash` giữa hai dòng.
- **Dùng ở đâu:** `SignupCrypto.cs:12-35`, `SignupRequestFactory.cs:63-72`, `SignupOptions.cs:38-60` (kiểm khóa ≥ 32 byte base64 lúc khởi động).
- **Vì sao cần:** Đáp ứng BR-45 và TC-106. Nếu bỏ HMAC hoặc bỏ `id`, lộ DB là suy ra được mã 6 số hoặc chép hash từ dòng khác sang.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | SHA-256 trần cho mã 6 số | Không cần quản lý khóa HMAC | Lộ DB là dò ra toàn bộ mã trong tích tắc | Mất an toàn nghiêm trọng |
  | HMAC không gắn `id` dòng | Ngắn hơn vài ký tự | Tráo `code_hash` giữa 2 dòng cùng mã vẫn khớp | Không chặn tấn công tráo dòng |

- **Có tối ưu hơn được không:** Khi có nhu cầu xoay vòng khóa `Auth__CodeHmacKey` không gián đoạn, có thể thêm phiên bản khóa (`key_id`) vào đầu hash; với mã sống 15 phút ở quy mô hiện tại chưa cần.

### 4.4 Khóa giao dịch `pg_advisory_xact_lock` theo email
- **Là gì:** Mỗi email có một ổ khóa 64-bit tính từ băm của `"{scope}:{email chữ thường}"`. Khi 2 request (hoặc 2 worker) xử lý cùng một email cùng lúc, Postgres buộc bên thứ hai chờ cho tới khi transaction của bên thứ nhất commit/rollback (tự nhả khóa, không bao giờ treo khóa nếu API sập).
- **Dùng ở đâu:** hàm tạo khóa `SignupCrypto.cs:56-61`; khóa xếp hàng `SignupService.cs:25`, `78`, `84` (`signup-outbox`); khóa tạo `signup_requests` `SignupRequestFactory.cs:21`, `30`, `32` (`signup-request`).
- **Vì sao cần:** Chặn race condition ở cả 2 nơi: (1) hai request đăng ký cùng thấy 2 dòng/giờ rồi cùng xếp thành 4 dòng (vượt BR-24 = 3), và (2) hai composer chạy song song cùng tạo 2 mã 6 số còn hiệu lực cùng lúc.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | `SELECT ... FOR UPDATE` | Thuần SQL quen thuộc | Email đăng ký lần đầu chưa có dòng nào để khóa | Không khóa được lần đầu |
  | Khóa trong RAM (`SemaphoreSlim`) | Không gọi DB | Sai ngay khi chạy từ 2 bản API trở lên | Dễ hỏng khi scale ngang |

- **Có tối ưu hơn được không:** Khóa theo email gần như không gây tranh chấp (một email hiếm khi gửi > 1 lần/giây). Đếm BR-24 theo IP hiện không khóa để đơn giản; đã chấp nhận lệch nhỏ khi đua ở tải `< 1 QPS`.

### 4.5 Cô lập DI scope và `DbContext` cho mỗi email trong worker
- **Là gì:** Trong vòng lặp gửi nhiều email của `EmailDispatcher.DispatchDueAsync`, mỗi email chạy trong một `AsyncServiceScope` riêng (chứa `LearnOpsDbContext` riêng và các composer riêng). Khi email 1 xong hoặc lỗi, toàn bộ scope (cùng `ChangeTracker` của EF Core) được vứt bỏ hoàn toàn trước khi sang email 2.
- **Dùng ở đâu:** `EmailDispatcher.cs:18-40` (scope riêng cho `CloseDeadEmailsAsync` và từng vòng xử lý email).
- **Vì sao cần:** EF Core **không** tự gỡ entity `Added` khỏi `ChangeTracker` khi `SaveChangesAsync` ném lỗi. Nếu dùng chung `DbContext` cho cả batch (lỗi P1-2 đã sửa), email 2 gọi `SaveChangesAsync` sẽ vô tình chèn lậu dòng `signup_requests` của email 1 lỗi (ngoài khóa advisory lock) hoặc làm email 2 hỏng oan.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gọi `db.ChangeTracker.Clear()` trong `catch`/`finally` | Ít cấp phát scope hơn một chút | Dễ quên nếu sau này thêm composer có state scoped khác | Kém an toàn hơn tách scope |
  | Tạo scope chung cho cả batch | Ít code hơn vài dòng | Rò rỉ entity `Added` khi `SaveChangesAsync` lỗi (đã chứng minh bằng thử ngược) | Lỗi P1-2 |

- **Có tối ưu hơn được không:** Chi phí tạo DI scope ở tải `< 1 email/giây` là vài micro-giây, không đáng kể so với gọi SMTP/Resend qua mạng.

### 4.6 Chép bộ đếm sai khi gửi lại, vô hiệu mã cũ nhưng giữ link cũ
- **Là gì:** Khi gửi lại email đăng ký, `SignupRequestFactory` đọc dòng `signup_requests` mới nhất (theo `CreatedAt`, rồi `Id` Version 7), chép 4 trường `code_attempts`, `code_fails_24h`, `code_fails_since`, `code_locked_until` (reset phần đã hết hạn khi `locked_until <= now` hoặc `fails_since + 24h <= now`), đặt `code_expires_at = now` cho mọi mã cũ nhưng **giữ nguyên** `expires_at` của link cũ.
- **Dùng ở đâu:** `SignupRequestFactory.cs:48-53`, `98-132`.
- **Vì sao cần:** Đáp ứng BR-39 và BR-45. Không chép bộ đếm thì kẻ xấu chỉ cần bấm Gửi lại là được thử mã lại từ đầu; còn nếu vô hiệu luôn link cũ thì người dùng mở email đến chậm sẽ bị hỏng link.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Ghi đè 1 dòng `signup_requests` duy nhất | Ít dòng trong DB | Làm hỏng link trong email thứ nhất khi email thứ hai đến chậm | Trái BR-39 |

- **Có tối ưu hơn được không:** Job nền (BR-36) dọn định kỳ các dòng hết hạn nên bảng luôn rất nhỏ.

### 4.7 Hợp đồng chỉ đọc `IEmailQuota` và chuẩn hóa IPv4-mapped + gộp IPv6 `/64`
- **Là gì:** API hỏi hạn mức email qua `IEmailQuota` (chỉ đọc, không giữ `QuotaLockKey`), dùng chung đúng hàm tính `EmailQuota.EvaluateAsync` với worker để không lặp code và giữ ranh giới module (ADR-0001). Địa chỉ IPv4-mapped (`::ffff:203.0.113.10`) được đổi về IPv4 ở cả biên `InternalKeyMiddleware` lẫn đầu `SignupService`, còn IPv6 được gộp theo `/64` khi kiểm rate limit RAM và khi truy vấn `request_ip <<= cidr` trong Postgres.
- **Dùng ở đâu:** `IEmailQuota.cs:12`, `EmailQuota.cs:13-56`, `EmailDispatcher.cs:105-108`, `InternalKeyMiddleware.cs:54-61`, `SignupService.cs:40`, `130-135`, `WriteRateLimit.cs:54-99`.
- **Vì sao cần:** Đáp ứng BR-29, BR-40, BR-44, ADR-0004 và TC-110. Nếu không chuẩn hóa `MapToIPv4()`, phép `<<= 203.0.113.10/32` của Postgres sẽ trả `false` cho `::ffff:203.0.113.10` và làm lọt BR-24.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Giữ `QuotaLockKey` cả ở HTTP API | Không bao giờ vượt nhẹ mốc 70 khi đua | Request web và worker gửi mail chặn lẫn nhau | Dễ chậm API khi gửi mạng chậm |
  | Chép logic đếm hạn mức sang module `Accounts` | Không cần contract mới | Trùng code và phá ranh giới module | `ModuleBoundaryTests` và ADR-0001 |

- **Có tối ưu hơn được không:** Khi `email_outbox` rất lớn (hàng triệu dòng), cần index GiST `inet_ops` thay cho B-tree thường để truy vấn `<<=` vẫn nhanh.

### 4.8 Giữ nội dung email đã mã hóa AES-256-GCM trong lúc gửi lại (ADR-0008)
- **Là gì:** Khi composer dựng xong nội dung email lần đầu (`EmailContent`: tiêu đề, các đoạn chữ, nút bấm, chân trang), `EmailContentSealer` tuần tự hóa sang JSON UTF-8 rồi mã hóa bằng **AES-256-GCM** (khóa `EMAIL_CONTENT_KEY` đúng 32 byte nằm ngoài DB) trước khi giao cho nhà cung cấp mail. Định dạng lưu trong `email_outbox.content_sealed` gồm: 1 byte phiên bản (`0x01`) + nonce ngẫu nhiên 12 byte + bản mã + tag xác thực 16 byte (tối thiểu 29 byte), kèm dữ liệu liên kết **AAD = `[phiên bản 1 byte] + outboxId.ToByteArray()` (17 byte)**.
- **Dùng ở đâu:** `EmailContentSealer.cs:12-105`, `EmailOptions.cs` (`FindError` kiểm thiếu/base64/đúng 32 byte), `EmailDispatcher.cs` (`SendAsync`, `RecordFailureAsync`, `CloseDeadEmailsAsync`), `OutboxEmail.cs`, migration `EmailOutboxContentSealed`.
- **Vì sao cần:** Trước đây nếu lần gửi đầu bị mơ hồ (API dừng hoặc đứt mạng sau khi Resend đã nhận), lần gửi lại gọi composer sinh mã 6 số mới và vô hiệu mã cũ nhưng vẫn dùng cùng `Idempotency-Key: outbox/{id}` (lỗi P1-1). Lưu bản mã hóa giúp lần gửi lại luôn gửi **đúng nội dung cũ**, không dựng lại mã mới, và xóa về `null` ngay khi sang `sent`/`failed`/`expired`. Gắn AAD theo `id` dòng ngăn tráo bản mã sang dòng khác; giải mã lỗi thì đánh dấu `failed` (`content_unreadable`), không dựng lại.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | **A:** Khóa chống trùng theo lần gửi (`outbox/{id}/{attempts}`) | Không thêm cột hay khóa mã hóa | Có thể gửi 2 email khác mã; mã ở email đầu đã bị vô hiệu | Trải nghiệm xấu, người dùng gõ mã email đầu bị báo sai |
  | **B:** Không gửi lại khi kết quả mơ hồ | Không bao giờ gửi trùng | Người dùng không nhận được email nào, phải tự bấm gửi lại | Mất độ tin cậy của hàng đợi outbox |
  | **C:** Dựng lại mã từ khóa bí mật (`HMAC(id)`) | Không lưu nội dung trong DB | Mã cố định theo dòng, lộ khóa là đoán được mọi mã, khó thu hồi | Rủi ro bảo mật cao hơn |
  | **D (chọn):** Mã hóa nội dung đã dựng bằng AES-256-GCM trong `content_sealed` | Lần gửi lại gửi đúng nội dung cũ cùng khóa `outbox/{id}`; lộ bản sao lưu DB vẫn an toàn vì khóa ngoài DB | Thêm 1 cột nullable và 1 khóa `EMAIL_CONTENT_KEY` | Khớp ADR-0008, xóa ngay khi xong |

- **Có tối ưu hơn được không:** Hiện chưa hỗ trợ đổi khóa không gián đoạn (`EMAIL_CONTENT_KEY_PREVIOUS`); với lưu lượng `< 1 QPS` chỉ cần chờ hàng đợi trống hoặc chấp nhận vài email đang thử lại sang `failed` để người dùng bấm gửi lại.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Thiếu một mắt xích thì các lớp còn lại không đủ bảo vệ:
- Có phản hồi `202` giống nhau nhưng **không tạo dòng `signup_requests` giả** cho email đã có → bước nhập mã (4c2) làm lộ ngay email nào đã tồn tại.
- Có khóa `pg_advisory_xact_lock` ở `SignupService` nhưng **bỏ khóa ở `SignupRequestFactory`** → hai composer chạy song song tạo 2 mã 6 số cùng còn hiệu lực.
- Có khóa advisory lock trong composer nhưng **dùng chung `DbContext` cho cả batch worker** → email 1 lỗi `SaveChanges` rò entity sang email 2, chèn lậu dòng `signup_requests` ngoài khóa.
- Có `InternalKeyMiddleware` chuẩn hóa `MapToIPv4()` nhưng **service không tự chuẩn hóa** → caller nội bộ/test lưu `::ffff:...` lệch hoàn toàn với phép `<<= ipv4/32`.
- Có giới hạn 10 email/IP nhưng **không gộp IPv6 `/64`** → đổi 64 bit cuối là né sạch cả rate limit lẫn BR-24.
- Có hạn mức 100/ngày ở worker nhưng **không có `IEmailQuota` ở API** → API vẫn nhận yêu cầu rác và không trả `429 email_quota_exhausted` kèm `Retry-After`.

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| **P1-2:** Entity `signup_requests` của email 1 lỗi `SaveChanges` rò sang email 2 trong cùng batch worker | `EmailDispatcher.DispatchDueAsync` dùng chung 1 DI scope và `DbContext` cho cả vòng `while`; EF Core không tự detach entity khi lỗi | Review độc lập (`agy-4c1-review2-out.md`) + thử ngược | Tạo DI scope (và `DbContext`) riêng cho mỗi email trong `DispatchDueAsync` | `EmailDispatcher_co_lap_scope_khi_SaveChanges_email_1_loi_thi_email_2_van_gui_va_khong_ro_entity` |
| **P2-1:** `SignupService` lưu nguyên `clientIp` (chưa `MapToIPv4()`); `phieu-4c1-cau-hoi.md` mục 4 ghi sai là `InternalKeyMiddleware` chưa chuẩn hóa | Tin vào ghi chú cũ mà không kiểm code middleware; chưa chuẩn hóa tại service cho caller nội bộ | Review độc lập | Chuẩn hóa `MapToIPv4()` ngay đầu `SignupService.RequestSignupAsync`; đính chính `phieu-4c1-cau-hoi.md:24-26` | `IPv4_mapped_IPv6_qua_HTTP_va_service_luu_IPv4_va_dem_chung_BR24` |
| **P2-2:** Thiếu test cô lập batch worker và test 2 composer chạy song song (khóa `signup-request`) | Phiếu ban đầu chỉ test tranh chấp ở `SignupService` (`signup-outbox`) | Review độc lập + thử ngược | Thêm test cô lập scope và test `SignupRequestRaceInterceptor` tất định (dùng lại 1 kết nối + `Task.Delay(10)`) | `Hai_composer_song_song_cung_email_chi_1_ma_hieu_luc_va_chep_bo_dem_dung` |
| **P2-3:** Assert lỏng ở `TC05c_TC79` (không kiểm `sent.Html`, chấp nhận hash 32 byte toàn 0, thiếu trường DB) và test gửi lại không đối chiếu hash với email lần 2 | Viết assert tối thiểu chỉ kiểm `.Length == 32` và bản text | Review độc lập | Kiểm cả `sent.Html` (bỏ thẻ HTML để tránh màu CSS `#111827`), hash khác mảng 0 và khác nhau giữa 2 lần, đủ trường DB; giải link/mã email lần 2 đối chiếu `newRow` | `TC05c_TC79_Email_da_co_tai_khoan_phan_hoi_y_het_email_moi_va_van_ghi_signup_requests_ngau_nhien`, `Gui_lai_vo_hieu_ma_cu_giu_link_cu_va_chep_bo_dem_sang_dong_moi` |
| **P2-4:** Thiếu các mốc biên off-by-one (BR-24 email 2/61 phút, IP 9/61 phút, BR-37 `MaxAccounts-1`, BR-29 69 và `AlreadyRegistered`, `CopyCounters` đúng mốc `== now`, URL có `?query`/`#fragment`/`user:pass@`/`localhost.evil.com`) | Chỉ kiểm trường hợp chính, thiếu mốc sát biên | Review độc lập | Bổ sung 5 test mốc biên trong `SignupTests.cs` và theory trong `SignupOptionsTests.cs` | Các test `BR24_*`, `BR37_*`, `BR29_*`, `CopyCounters_bien_*`, `App_PublicUrl_co_query_*` |
| **P3-4:** `int.TryParse` ở `SignupOptions` và `AccountsSetup` thiếu `CultureInfo.InvariantCulture` | Dùng overload mặc định phụ thuộc culture tiến trình | Review độc lập | Truyền `NumberStyles.Integer, CultureInfo.InvariantCulture` | `SignupOptionsTests` |
| **P3-5:** `SignupRequestFactory` đọc ngầm `CultureInfo.CurrentUICulture` | `QueuedEmail` không có trường `Language` | Review độc lập | Thêm `UiLanguage Language` vào `QueuedEmail`, `EmailDispatcher` truyền thẳng, `SignupRequestFactory` đọc `email.Language` | `Email_tieng_Anh_gui_noi_dung_tieng_Anh_va_luu_language_en`, `EmailDispatcher_co_lap_scope...` |
| **Test DB dùng chung:** Thêm test BR-24 làm `SeedOutboxAsync` (status `Queued`) bị `DispatchDueAsync` của test khác gửi nhầm, vượt trần 70/ngày và làm đỏ 2 test sau | Seed dùng `EmailStatus.Queued` nên worker ở test khác nhận gửi | Chạy `dotnet test` vòng sửa 4c1 | Đánh dấu seed BR-24 là `EmailStatus.Expired` (BR-24 chỉ lọc `created_at` và `kind`) | Toàn bộ `SignupTests` chạy ổn định 2 lần liền |
| **P1-1 (Đã sửa ở 4c1b, ADR-0008):** Gửi lại email sau lỗi mơ hồ (timeout/đứt mạng sau khi Resend đã nhận) dùng cùng `Idempotency-Key` `outbox/{id}` nhưng sinh mã 6 số mới và vô hiệu mã cũ | Khóa chống trùng không kèm số lượt thử, trong khi composer dựng credential mới mỗi lần chạy | Review độc lập (`agy-4c1-review2-out.md`) | Thêm cột `email_outbox.content_sealed` mã hóa AES-256-GCM (`EmailContentSealer`, AAD = `[0x01] + id`, khóa `EMAIL_CONTENT_KEY` ngoài DB); ghi có điều kiện `StillClaimed` trước khi đặt `handedToProvider = true`; gửi lại giải mã dùng lại; giải mã lỗi → `failed` (`content_unreadable`, kiểm `updated == 0`); xóa khi `sent`/`failed`/`expired` | `TC05c_Gui_lai_sau_loi_mo_ho_gui_dung_noi_dung_khoa_cu_va_chi_co_1_signup_requests`, `TC05c_Ban_ma_hong_danh_dau_failed_content_unreadable_khong_gui_va_khong_tao_signup_requests`, `EmailContentSealerTests`, `EmailDispatcherTests` |
| **P2 (Đã sửa ở 4c1b vòng review, ADR-0008):** Composer không kiểm còn giữ việc trước khi vô hiệu mã cũ — bên A treo quá 2 phút, bên B nhận lại và gửi mã B, A tỉnh dậy vô hiệu mã B | `SignupRequestFactory.CreateAsync` chưa khóa dòng `email_outbox` kiểm `status = 'sending'` và `claimed_until` trong transaction của chính nó | agy soát lần hai (phiếu 4c1b mục 10) | `QueuedEmail` mang `ClaimedUntil`; thêm `IEmailOutbox.HoldClaimAsync` (`SELECT 1 ... FOR UPDATE`); `SignupRequestFactory` gọi ngay sau `BeginTransaction`, `false` thì rollback và ném `EmailClaimLostException`; `EmailDispatcher` bắt riêng, log mất quyền giữ việc và bỏ qua | `Mat_quyen_giu_email_truoc_khi_composer_vao_transaction_khong_tao_signup_requests_khong_vo_hieu_ma_cu_va_khong_gui` |

Mỗi lỗi đã sửa ở bảng trên cũng đã được ghi thêm vào mục "Nhật ký sửa lỗi" trong [`AGENTS.md`](../../AGENTS.md).

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Bỏ `pg_advisory_xact_lock` ở `SignupService` | Hai request cùng email chạy song song cùng thấy 2 rồi xếp thành 4 dòng | `Hai_request_cung_email_song_song_khi_da_co_2_dong_chi_them_1_dong` |
| Bỏ `pg_advisory_xact_lock` ở `SignupRequestFactory` | Hai composer cùng email tạo 2 mã 6 số đều còn hạn | `Hai_composer_song_song_cung_email_chi_1_ma_hieu_luc_va_chep_bo_dem_dung` |
| Dùng chung `DbContext` cho cả vòng lặp `EmailDispatcher` | Lỗi `SaveChanges` email 1 chèn lậu dòng `signup_requests` khi email 2 lưu | `EmailDispatcher_co_lap_scope_khi_SaveChanges_email_1_loi_thi_email_2_van_gui_va_khong_ro_entity` |
| Quên `MapToIPv4()` khi nhận `::ffff:a.b.c.d` | Postgres `<<= ipv4/32` không khớp `::ffff:...`, lọt giới hạn BR-24 | `IPv4_mapped_IPv6_qua_HTTP_va_service_luu_IPv4_va_dem_chung_BR24` |
| Vô hiệu nhầm `expires_at` thay vì `code_expires_at` | Link trong email cũ bị hỏng, trái BR-39 | `Gui_lai_vo_hieu_ma_cu_giu_link_cu_va_chep_bo_dem_sang_dong_moi` |
| Dùng `>` thay vì `>=` hoặc ngược lại ở mốc hết hạn khóa / 24h | Đúng thời điểm hết hạn vẫn bị khóa hoặc reset sớm 1 giây | `CopyCounters_bien_LockedUntil_bang_now_va_FailsSince_24h_bang_now_deu_reset` |
| Chấp nhận `App__PublicUrl` có `?query`, `#fragment`, `user:pass@`, `http://localhost.evil.com` | Bị chèn tham số giả hoặc lừa URL trên môi trường Dev | `App_PublicUrl_co_query_fragment_userinfo_hoac_localhost_gia_trong_Development_khong_khoi_dong` |

## 8. Câu hỏi tự kiểm

1. **Vì sao chưa tạo dòng `users` ngay ở `POST /api/auth/signup`?**
   <details><summary>Đáp án</summary>
   Để người chưa chứng minh mở được hộp thư không thể chiếm email người khác hoặc chiếm hết trần 50 tài khoản (BR-37, BR-39).
   </details>

2. **Vì sao mã 6 số phải băm HMAC-SHA256 kèm `"{id dòng}:{mã}"`, còn link `sg_...` chỉ cần SHA-256?**
   <details><summary>Đáp án</summary>
   Link token có 256 bit ngẫu nhiên không thể dò thử. Mã 6 số chỉ có 1 triệu khả năng nên SHA-256 trần bị dò hết chưa tới 1 giây khi lộ DB; HMAC thêm khóa bí mật ngoài DB và gắn `id` dòng để không tráo `code_hash` giữa các dòng.
   </details>

3. **Tại sao `EmailDispatcher.DispatchDueAsync` phải tạo DI scope mới cho từng email thay vì dùng chung cho cả vòng lặp?**
   <details><summary>Đáp án</summary>
   Khi email 1 lỗi ở `SaveChangesAsync`, EF Core không tự detach entity `Added` khỏi `ChangeTracker`. Nếu dùng chung `DbContext`, email 2 lưu sẽ chèn lậu luôn entity của email 1 (hoặc làm email 2 lỗi oan).
   </details>

4. **Chuyện gì xảy ra nếu `SignupService` không tự `MapToIPv4()` cho `::ffff:203.0.113.10` dù `InternalKeyMiddleware` đã làm rồi?**
   <details><summary>Đáp án</summary>
   Request qua HTTP vẫn đúng, nhưng caller nội bộ hoặc test gọi trực tiếp `SignupService` sẽ lưu `::ffff:203.0.113.10` (họ IPv6) vào `email_outbox.request_ip`, khiến phép Postgres `request_ip <<= '203.0.113.10/32'::inet` trả `false` và đếm thiếu BR-24.
   </details>

5. **Vì sao khi gửi lại email, ta phải chép bộ đếm sai và vô hiệu mã cũ nhưng KHÔNG vô hiệu link cũ?**
   <details><summary>Đáp án</summary>
   Chép bộ đếm để bấm Gửi lại không xóa được số lần nhập sai mã. Vô hiệu mã cũ để chỉ mã mới nhất dùng được. Giữ link cũ đủ 24 giờ để người dùng bấm email đến chậm vẫn hoàn tất được (BR-39).
   </details>

6. **Vì sao cả email mới, email đã có tài khoản và email vượt BR-24 đều trả cùng `202`, và vẫn tạo dòng `signup_requests` cho email đã có?**
   <details><summary>Đáp án</summary>
   Để chống dò email (account enumeration): ở bước 1 mọi nhánh trả cùng JSON `202`, còn ở bước nhập mã (4c2) hệ thống vẫn có dòng `signup_requests` giả (hash ngẫu nhiên) để phản hồi giống hệt email mới.
   </details>

7. **(Phỏng vấn) Nếu tải tăng 100 lần và API chạy 4 bản song song, chỗ nào sẽ sai hoặc nghẽn đầu tiên, và bạn sửa thế nào?**
   <details><summary>Đáp án</summary>
   (1) Rate limit `signup-ip` trong RAM sẽ sai ngay (4 bản × 5/giờ = 20/giờ) → chuyển bộ đếm sang Redis hoặc bảng Postgres dùng chung; (2) đếm `users` và `email_outbox` không giữ khóa chung ở API sẽ đua nhiều hơn ở mốc 50/70 → dùng bảng đếm nguyên tử hoặc Redis; (3) truy vấn `request_ip <<= cidr` cần index GiST `inet_ops` khi bảng `email_outbox` lớn.
   </details>

8. **Vì sao phải ghi `content_sealed` xuống DB có điều kiện `StillClaimed` trước khi đặt `handedToProvider = true` và gọi nhà cung cấp mail?**
   <details><summary>Đáp án</summary>
   Để nếu API bị dừng ngay trong lúc gọi nhà cung cấp (kết quả mơ hồ), bản mã hóa nội dung đã chắc chắn nằm trên DB cho lần gửi lại giải mã dùng lại cùng `Idempotency-Key`. Nếu mất quyền giữ việc giữa compose và ghi (`updated == 0`), ta không gửi để tránh gửi trùng với bên khác. Còn nếu API dừng trước khi ghi xong, `handedToProvider` vẫn là `false` nên email được trả về `queued` không mất lượt.
   </details>

9. **Vì sao `EmailContentSealer` gắn AAD = `[0x01] + outboxId.ToByteArray()` (17 byte) và khi giải mã lỗi lại đánh dấu `failed` (`content_unreadable`) thay vì gọi composer dựng lại?**
   <details><summary>Đáp án</summary>
   AAD gắn chặt bản mã với đúng dòng `email_outbox` đó: kẻ chép bản mã sang dòng khác sẽ giải mã thất bại ngay ở kiểm tra tag AES-GCM. Nếu giải mã lỗi mà gọi composer dựng lại thì sẽ tạo mã 6 số mới, vô hiệu mã cũ — quay đúng về lỗi P1-1; đánh dấu `failed` an toàn hơn để người dùng tự bấm gửi lại email mới.
   </details>

## 9. Tài liệu tham khảo
- [PostgreSQL Documentation – Advisory Locks (`pg_advisory_xact_lock`)](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
- [PostgreSQL Documentation – Network Address Operators (`<<=`)](https://www.postgresql.org/docs/current/functions-net.html)
- [RFC 2104 – HMAC: Keyed-Hashing for Message Authentication](https://datatracker.ietf.org/doc/html/rfc2104)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [OWASP Authentication Cheat Sheet – Account Enumeration](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#authentication-and-error-messages)
- [Microsoft Learn – Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [Microsoft Learn – Options validation in ASP.NET Core (`IStartupValidator`)](https://learn.microsoft.com/en-us/aspnet/core/fundamentals/configuration/options#options-validation)
- Tài liệu nội bộ: `docs/api/xac-thuc/dang-ky.md`, `docs/srs.md`, `docs/erd.dbml`, `docs/adr/0004-truyen-ip-that.md`, `docs/adr/0006-ha-tang-render.md`, `docs/adr/0007-ten-mien-email.md`, `docs/quy-trinh/phieu-4c1-cau-hoi.md`.
