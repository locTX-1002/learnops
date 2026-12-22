# 02 – Gửi email qua outbox, đóng băng nội dung, HIBP và Turnstile

Phiếu: [01-02](../quy-trinh/phieu/01-02-tai-lieu-hoc-nen-tang.md). PR: #14 (repo cũ), #2, #4, #5. Đọc trước: [01 nền tảng HTTP và DB](01-nen-tang-http-va-db.md), [bản đồ học](README.md).
Tài liệu nguồn: [ADR-0006](../adr/0006-ha-tang-render.md); [ADR-0007](../adr/0007-ten-mien-email.md); [ADR-0008](../adr/0008-giu-noi-dung-email-khi-gui-lai.md); [ERD](../erd.dbml); [STRIDE – mô hình phân loại mối đe dọa – đăng nhập](../bao-mat/stride-dang-nhap.md).

## 0. Tóm tắt trong 3 dòng
- Hệ thống ghi yêu cầu gửi email vào bảng `email_outbox` trong cùng transaction với nghiệp vụ; worker gửi sau bằng Resend (deploy) hoặc SMTP (dev).
- Kỹ thuật chính gồm `FOR UPDATE SKIP LOCKED`, `claimed_until`, `HoldClaimAsync`, đóng băng AES-256-GCM và hạn mức ngày/tháng ngay trên `email_outbox`.
- Hai dịch vụ ngoài dùng chung có chiến lược riêng: HIBP fail open, còn Turnstile fail closed khi vé sai nhưng fail open khi Cloudflare lỗi.

## 1. Chức năng này làm gì (nghiệp vụ)

### Ví dụ xuyên suốt
Ngày `20/12/2026` lúc `10:00:00` UTC, hệ thống đã gửi `70` email đăng ký (chạm trần `70`/ngày) và `28` email thông báo (`98/100` email trong ngày UTC).

Lúc `10:00:00`, Lộc (`loc@example.com`) gửi yêu cầu quên mật khẩu kèm token Turnstile hợp lệ. `TurnstileVerifier` trả `Passed`. `EmailQuota` thấy `ResetPassword` vẫn còn chỗ (`98 < 100`), nên API xếp dòng `E1` (`kind = reset_password`, `priority = 1`, `status = queued`, `payload = null`, `expires_at = 10:30:00`, `attempts = 0`). Sau commit, `EmailSignalInterceptor` đánh thức `EmailWorker`.

Lúc `10:00:01`, `EmailDispatcher` nhận `E1` (`status = sending`, `attempts = 1`, `claimed_until = 10:02:01`). Composer tạo link `pr_...` hạn `10:30:01`. `EmailContentSealer` mã hóa tiêu đề, nội dung và link vào cột `content_sealed` bằng AES-256-GCM dưới điều kiện `StillClaimed`.

`ResendEmailSender` gửi `POST /emails` kèm `Idempotency-Key: outbox/E1` nhưng gặp lỗi `resend 500`. Dispatcher chuyển `E1` về `status = queued`, đặt `scheduled_for = 10:01:01` (lùi 1 phút), xóa `claimed_until = null` và **giữ nguyên `content_sealed`**. Theo BR-29, email có link không bao giờ chuyển sang `deferred`.

Lúc `10:01:01`, `EmailWorker` nhận lại `E1` (`status = sending`, `attempts = 2`, `claimed_until = 10:03:01`). Worker thấy `content_sealed` khác `null` nên giải mã dùng lại đúng nội dung cũ (0 lần gọi lại composer) và gửi cùng khóa `outbox/E1`. Resend trả `200`; dispatcher ghi `status = sent`, `sent_at = 10:01:02`, xóa `content_sealed = null`. Tổng ngày lên `99/100`.

Lúc `10:02:00`, Lộc mở link và gửi mật khẩu mới. `HibpPasswordChecker` chỉ gửi 5 ký tự đầu băm SHA-1 (Secure Hash Algorithm 1) sang HIBP (giới hạn chờ 3 giây) để chặn mật khẩu lộ.

Lúc `10:05:00`, một email cảnh báo `E2` (`token_reuse_alert`) gửi thành công, chạm trần `100/100`. Lúc `10:06:00`, email thông báo `E3` (`new_device`) xếp ở `queued`. `EmailDispatcher` thấy hết `100/100` và `E3` nằm trong `DeferrableKinds` nên chuyển `E3` sang `status = deferred`, `scheduled_for = 00:00:00` ngày `21/12/2026` UTC. Sang ngày mới, worker gửi `E3` thành `sent`.

### Các quy tắc nghiệp vụ chính
- **Gửi qua outbox thay vì gửi thẳng trong request (BR-29, ADR-0006, STRIDE I2).** Request trả ngay sau khi commit DB; giao dịch rollback thì không có email nào gửi đi. Cách này còn giữ độ trễ đồng đều để khó dò email.
- **Ưu tiên 3 mức và hạn sống riêng (`EmailPolicy.cs:42-55`).** Email xác minh/đặt lại (`priority = 1`) đi trước cảnh báo (`2`) và thông báo (`3`). Hạn sống là 30 phút (đặt lại), 24 giờ (đăng ký) và 7 ngày (thông báo).
- **Thử lại tối đa 3 lần (BR-29, ADR-0006).** Lỗi lần 1 chờ 1 phút, lỗi lần 2 chờ 5 phút, lỗi lần 3 chuyển `failed`.
- **Hạn mức 100/ngày và 3.000/tháng trên `email_outbox` (BR-29, ADR-0007).** Đăng ký tối đa 70/ngày, chừa 30 cho đặt lại và cảnh báo. Cuối tháng (100 email) chỉ gửi `ResetPassword`, `NewDevice`, `TokenReuseAlert`.
- **Đóng băng nội dung khi gửi lại (ADR-0008).** Trước khi giao nhà cung cấp, nội dung được mã hóa AES-256-GCM vào `content_sealed`. Khi dòng xong, cột này bị xóa về `null`.
- **Turnstile và HIBP dùng chung (BR-03, BR-46, STRIDE D4).** Cả hai đều đặt timeout 3 giây, không ghi bí mật vào log. Khi dịch vụ ngoài trục trặc, cả hai trả `Unavailable`.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  participant A as API nghiệp vụ
  participant D as PostgreSQL (email_outbox)
  participant I as EmailSignalInterceptor
  participant W as EmailDispatcher
  participant C as IEmailComposer
  participant S as EmailContentSealer
  participant R as Resend / SMTP
  A->>D: BEGIN; Enqueue (queued, payload, expires_at); COMMIT
  I->>W: Đánh thức EmailWorker qua Channel
  W->>D: CloseDeadEmailsAsync (failed/expired nếu quá hạn)
  W->>D: BEGIN; advisory lock QuotaLockKey; kiểm EmailQuota; UPDATE sending (SKIP LOCKED); COMMIT
  alt Đã có content_sealed (lần gửi lại)
    W->>S: Unseal(id, content_sealed)
    S-->>W: Nội dung cũ (lỗi giải mã -> failed content_unreadable)
  else Lần gửi đầu
    W->>C: ComposeAsync (HoldClaimAsync FOR UPDATE trong transaction của composer)
    C-->>W: EmailContent mới
    W->>S: Seal(id, content) AES-256-GCM
    W->>D: UPDATE content_sealed WHERE StillClaimed
  end
  W->>R: SendAsync(EmailRenderer.Render, "outbox/{id}")
  alt Lỗi mạng lần 1 (resend 500)
    W->>D: UPDATE queued, scheduled_for +1m, giữ content_sealed
  else Thành công
    W->>D: UPDATE sent, sent_at, content_sealed = null WHERE StillClaimed
  end
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `EmailOutbox` | Thêm dòng `queued` vào `DbContext` (`payload` không chứa token) để bên gọi commit cùng nghiệp vụ | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs:14-31` | Giao dịch nghiệp vụ rollback thì dòng outbox biến mất theo |
| 2 | `EmailSignalInterceptor` | Sau `SaveChanges` hoặc `Commit`, đẩy tín hiệu vào `Channel` để đánh thức `EmailWorker` | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailSignal.cs:37-67` | Quên tín hiệu vẫn được lượt quét lúc API khởi động hoặc hẹn giờ tiếp theo xử lý |
| 3 | `EmailWorker` | Chạy vòng lặp gọi `DispatchDueAsync`, bắt lỗi để worker không làm sập API rồi chờ tới giờ kế | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailWorker.cs:10-30` | Lỗi tạm thời (mất DB) làm worker ngủ 1 phút rồi thử lại |
| 4 | `EmailDispatcher` | Đóng email hết hạn/hết lượt (`CloseDeadEmailsAsync`), rồi mở DI (Dependency Injection) scope riêng cho từng email | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:19-39` | Scope riêng ngăn entity lỗi ở email 1 rò sang email 2 |
| 5 | `EmailDispatcher` + `EmailQuota` | Giữ `QuotaLockKey`, tính hạn mức ngày/tháng, dời thông báo nếu chạm trần, nhận 1 dòng bằng `SKIP LOCKED` | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:75-128` | Hết trần gửi thật thì `DeferNoticesAsync` dời email thông báo sang `00:00 UTC` |
| 6 | `EmailDispatcher` + `EmailContentSealer` | Giải mã `content_sealed` nếu có; nếu chưa có thì gọi composer, mã hóa và ghi có điều kiện `StillClaimed` | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:135-179` | Giải mã lỗi thì ghi `failed` (`content_unreadable`); mất việc thì không gửi |
| 7 | `EmailRenderer` + `IEmailSender` | Mã hóa HTML mọi chữ, dựng bản chữ và bản HTML, gửi kèm `Idempotency-Key: outbox/{id}` | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:181-182` | `ResendEmailSender` chỉ giữ tên lỗi an toàn; `SmtpEmailSender` bỏ qua lỗi bước `QUIT` |
| 8 | `EmailDispatcher` | Ghi `sent` và xóa `content_sealed = null` có điều kiện `StillClaimed`; kiểm số dòng cập nhật | `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:207-223` | `sentUpdated == 0` nghĩa là mất quyền giữ: ghi log cảnh báo, không báo đã gửi |

### Sáu trạng thái và ai chuyển trạng thái nào

| Trạng thái cũ → mới | Điều kiện chuyển | Ai chuyển | Tác dụng lên `attempts` / `content_sealed` |
|---|---|---|---|
| (mới) → `queued` | Commit cùng giao dịch nghiệp vụ | `EmailOutbox.Enqueue` (`EmailOutbox.cs:14-31`) | `attempts = 0`, `content_sealed = null` |
| `queued` / `deferred` → `sending` | Đến giờ `scheduled_for`, còn hạn, `< 3` lượt, còn hạn mức | `ClaimNextAsync` (`EmailDispatcher.cs:75-102`) | `attempts + 1`, đặt `claimed_until = now + 2 phút` |
| `sending` → `sending` | `claimed_until < now` và `< 3` lượt (bên gửi cũ chết) | `ClaimNextAsync` (`EmailDispatcher.cs:87-96`) | `attempts + 1`, gia hạn `claimed_until`, giữ `content_sealed` |
| `sending` → `sent` | `sender.SendAsync` trả bình thường và còn `StillClaimed` | `SendAsync` (`EmailDispatcher.cs:207-223`) | Xóa `claimed_until`, `last_error`, `content_sealed = null` |
| `sending` → `queued` | Lỗi lần 1–2; hoặc dừng API trước khi giao provider; hoặc email có link gặp hết hạn mức | `RecordFailureAsync` / `ReleaseClaimAsync` (`EmailDispatcher.cs:227-293`) | Giữ `content_sealed` (nếu đã niêm phong); dừng trước gửi hoặc hết hạn mức thì trả lại 1 lượt |
| `queued` / `deferred` → `deferred` | Hết 100/ngày hoặc 3.000/tháng đối với `DeferrableKinds` | `DeferNoticesAsync` (`EmailDispatcher.cs:112-128`) | Chờ tới `00:00 UTC` ngày sau |
| `sending` → `deferred` | Nhà cung cấp báo `QuotaExceeded` đối với `DeferrableKinds` | `RecordFailureAsync` (`EmailDispatcher.cs:248-262`) | Trả lại 1 lượt, `scheduled_for = 00:00 UTC` ngày sau |
| `sending` → `failed` | Lỗi lần 3; giải mã `content_sealed` lỗi; hoặc chết giữa chừng ở lần 3 | `RecordFailureAsync`, `SendAsync`, `CloseDeadEmailsAsync` (`EmailDispatcher.cs:50-56`, `138-156`, `281-291`) | Xóa `content_sealed = null`, ghi `last_error` tối đa 500 ký tự |
| `queued` / `deferred` / `sending` (hết hạn nhận) → `expired` | `expires_at <= now` | `CloseDeadEmailsAsync` (`EmailDispatcher.cs:57-63`) | Xóa `content_sealed = null` |
| `queued` / `deferred` → `expired` | Hoàn tất đặt lại mật khẩu hủy email `ResetPassword` chờ gửi | `EmailOutbox.CancelPendingAsync` (`EmailOutbox.cs:45-54`) | Xóa `content_sealed = null` (không đụng `sending`) |

### Các nhánh lỗi chính
- Lỗi gửi lần 1 hoặc 2 (vd: `resend 500`). Về `queued` sau 1 phút rồi 5 phút, giữ `content_sealed` để gửi lại cùng nội dung (TC-141).
- Lỗi gửi lần 3 hoặc `claimed_until` hết hạn ở lần 3. Chuyển `failed`, xóa `content_sealed = null`, ghi `last_error` (không chứa email người nhận).
- Giải mã `content_sealed` lỗi (đổi khóa, sửa 1 byte, sai AAD – Additional Authenticated Data). Chuyển `failed` (`last_error = content_unreadable`), xóa `content_sealed`, không dựng lại nội dung.
- API dừng trước khi đặt `handedToProvider = true`. `ReleaseClaimAsync` trả dòng về `queued` và trừ lại 1 lượt (`attempts - 1`).
- API dừng trong khi `sender.SendAsync` đang chạy (`handedToProvider = true`). Không ghi `sent`, không trả về `queued`; để hết `claimed_until` (2 phút) rồi bên khác gửi lại cùng khóa `outbox/{id}`.
- Mất quyền giữ việc trước khi ghi `content_sealed` hoặc `sent`. `ExecuteUpdateAsync` trả `0` dòng; ghi cảnh báo và dừng, không ghi đè bên mới.
- Nhà cung cấp trả `429 daily_quota_exceeded` hoặc `monthly_quota_exceeded`. Email thông báo sang `deferred` tới `00:00 UTC`; email có link về `queued` tới `min(expires_at, 00:00 UTC)`, không đốt lượt.

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Platform/OutboxEmail.cs` | Entity bảng `email_outbox` và enum 6 trạng thái `EmailStatus` | 1 |
| `apps/api/src/LearnOps.Api/Modules/Platform/PlatformSetup.cs` | Đăng ký cấu hình, `EmailContentSealer` (xóa khóa tạm), chọn `IEmailSender`, HIBP và Turnstile | 2 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/EmailKind.cs` | 6 loại email: `SignupLink`, `ResetPassword`, `AlreadyRegistered`, `NewDevice`, `TokenReuseAlert`, `DeletionScheduled` | 3 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailOutbox.cs` | Hợp đồng `Enqueue`, `HoldClaimAsync`, `CancelPendingAsync` cho module khác gọi | 4 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailComposer.cs` | Hợp đồng `IEmailComposer`, record `QueuedEmail` (kèm `ClaimedUntil`) và `EmailContent` | 5 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IEmailQuota.cs` | Hợp đồng chỉ đọc `IEmailQuota` và record `EmailQuotaState` | 6 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/EmailClaimLostException.cs` | Ngoại lệ khi composer phát hiện mất quyền giữ dòng outbox | 7 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IPwnedPasswordChecker.cs` | Hợp đồng kiểm mật khẩu lộ (`NotPwned`, `Pwned`, `Unavailable`) | 8 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/ITurnstileVerifier.cs` | Hợp đồng kiểm chống bot (`Passed`, `Failed`, `Unavailable`) | 9 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailPolicy.cs` | Hằng số: 100/ngày, 70 đăng ký, 3.000/tháng, 100 chừa, 3 lượt, 2 phút giữ, 30s gửi | 10 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOptions.cs` | Đọc và kiểm `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_CONTENT_KEY`, `SMTP_*`, `RESEND_API_KEY` | 11 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs` | Cài đặt `Enqueue`, `HoldClaimAsync` (`FOR UPDATE`) và `CancelPendingAsync` | 12 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs` | Tính hạn mức ngày/tháng UTC (đếm `sent` và `inFlight`) | 13 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailSignal.cs` | `Channel` giới hạn 1 ô + interceptor báo worker sau `SaveChanges`/commit | 14 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailWorker.cs` | `BackgroundService` chạy trong API, tự phục hồi sau lỗi tạm thời | 15 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs` | Lõi điều phối: đóng email chết, khóa hạn mức, nhận việc, niêm phong, gửi, ghi kết quả | 16 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailContentSealer.cs` | Mã hóa/giải mã AES-256-GCM với AAD 17 byte (`0x01` + `outboxId`) | 17 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailRenderer.cs` | Dựng bản chữ và HTML an toàn (mã hóa HTML toàn bộ, chỉ cho `http`/`https`) | 18 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/IEmailSender.cs` | Interface gửi email và `EmailSendException` (chỉ giữ mã lỗi, cờ `QuotaExceeded`) | 19 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/ResendEmailSender.cs` | Gửi qua HTTPS API của Resend kèm `Idempotency-Key`, lọc tên lỗi | 20 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Email/SmtpEmailSender.cs` | Gửi SMTP bằng MailKit khi dev (Mailpit/Gmail), bỏ qua lỗi bước `QUIT` | 21 |
| `apps/api/src/LearnOps.Api/Data/Migrations/20261221161505_EmailOutboxContentSealed.cs` | Migration thêm cột `email_outbox.content_sealed bytea null` (ADR-0008) | 22 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Passwords/HibpPasswordChecker.cs` | Kiểm HIBP theo k-anonymity (5 ký tự đầu SHA-1), fail open 3 giây | 23 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileOptions.cs` | Đọc `Turnstile__SecretKey`, giới hạn token 2.048 ký tự, timeout 3 giây | 24 |
| `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileVerifier.cs` | Gọi `siteverify`, phân loại `error-codes`, fail open khi lỗi phía Cloudflare | 25 |
| `apps/api/tests/LearnOps.Api.Tests/EmailDispatcherTests.cs` | Kiểm vòng đời 6 trạng thái, hạn mức 70/100/3.000, tắt máy, tranh chấp, ADR-0008 | 26 |
| `apps/api/tests/LearnOps.Api.Tests/EmailEndToEndTests.cs` | Test thật API + worker + Postgres + Mailpit qua Testcontainers | 27 |
| `apps/api/tests/LearnOps.Api.Tests/EmailContentSealerTests.cs` | Kiểm AES-256-GCM, đổi AAD, sửa byte, khóa 31/32/33 byte, JSON hỏng | 28 |
| `apps/api/tests/LearnOps.Api.Tests/EmailSenderTests.cs` | Kiểm payload/header Resend, lọc tên lỗi, kiểm cấu hình SMTP không mã hóa | 29 |
| `apps/api/tests/LearnOps.Api.Tests/HibpPasswordCheckerTests.cs` | Kiểm 5 ký tự SHA-1, `Add-Padding: true`, dòng `:0`, lỗi mạng/IO (Input/Output), biên 3 giây | 30 |
| `apps/api/tests/LearnOps.Api.Tests/TurnstileVerifierTests.cs` | Kiểm `success`, `internal-error`, lỗi secret, `HttpIOException`, JSON hỏng, timeout | 31 |

### Thay đổi ở các phiếu sau (4b–4d)
- `TurnstileVerifier.cs` và `TurnstileOptions.cs` được thêm ở phiếu 4b (commit `f5c0ef4`).
- `EmailDispatcher.cs` đổi sang tạo DI scope riêng từng email ở phiếu 4c1 (commit `8cd0846`), thêm kiểm `sentUpdated == 0` (commit `94f0cc7`).
- `EmailContentSealer.cs`, migration `EmailOutboxContentSealed` và `HoldClaimAsync` được thêm ở phiếu 4c1b (commits `09a8520`, `3bfaa55`).
- `HibpPasswordChecker.cs` được thêm ở phiếu 4c2 (commit `d098c8b`).
- `IEmailOutbox.CancelPendingAsync` và `EmailOutbox.CancelPendingAsync` được thêm ở phiếu 4d (commit `c9ce9e4`).

## 4. Các kỹ thuật dùng

### 4.1 Outbox pattern và đánh thức không polling bằng `Channel`
- **Là gì:** Outbox giống tờ phiếu giao việc bỏ chung ngăn kéo với hồ sơ chính. Worker chờ tiếng chuông (`Channel`) thay vì mở ngăn kéo hỏi DB mỗi giây.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs:14-31`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailSignal.cs:8-67`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailWorker.cs:6-30`, `apps/api/src/LearnOps.Api/Data/DatabaseSetup.cs:20-23`.
- **Vì sao cần:** Gửi email thẳng trong request làm chậm phản hồi, rò thông tin qua độ trễ (STRIDE I2) và có thể gửi thư cho giao dịch đã rollback. Hỏi DB định kỳ sẽ giữ Neon luôn thức và đốt hết giờ compute miễn phí (ADR-0002, ADR-0006).
- **Ví dụ có số:** Lúc `10:00:00`, `PasswordResetService` ghi `E1` vào `email_outbox` trong transaction. `EmailSignalInterceptor` rung chuông 2 lần (khi `SaveChanges` và khi `Commit`), nhưng `Channel` sức chứa 1 (`DropWrite`) tự gộp nên không ùn tín hiệu. Lúc `10:00:01`, worker xử lý `E1` trong DI scope riêng. Nếu `E1` lỗi `SaveChanges` ở composer, scope bị hủy nên không rò entity sang `E2`.
- **Nếu bỏ đi thì hỏng gì:** Gửi thẳng trong request mà DB lỗi ở bước commit thì người dùng nhận link giả không có trong DB. Bỏ scope riêng ở `DispatchDueAsync` khiến entity lỗi của email 1 lưu lậu hoặc làm lỗi oan email 2 (lỗi thật phiếu 4c1).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Dùng RabbitMQ hoặc Kafka | Hàng đợi chuyên dụng | Thêm dịch vụ tốn tiền và công vận hành | Quá tay với tối đa 100 email/ngày (ADR-0002) |
  | Poll `email_outbox` mỗi 5 giây | Không cần interceptor | Neon không bao giờ ngủ sau 5 phút | Hết hạn mức compute gói free |

- **Có tối ưu hơn được không:** Khi vượt vài nghìn email/ngày, tách worker sang tiến trình riêng hoặc dùng message queue chuyên dụng (ADR-0002).

### 4.2 Nhận việc bằng `FOR UPDATE SKIP LOCKED`, giữ quyền `claimed_until` và tắt máy an toàn
- **Là gì:** Cơ chế này giống lấy phiếu xếp hàng ở quầy: phiếu nào đang có người cầm (`SKIP LOCKED`) thì người sau bỏ qua lấy phiếu kế. Mỗi người chỉ được giữ phiếu tối đa 2 phút (`claimed_until`).
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:72-102`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:162-238`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:306-307`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOutbox.cs:33-43`.
- **Vì sao cần:** API và job nền (hoặc 2 luồng) có thể chạy cùng lúc nên không được gửi trùng 1 dòng (ADR-0006, TC-139). `SendTimeout` (30 giây) nhỏ hơn nhiều so với `ClaimDuration` (2 phút) để giảm tối đa nguy cơ bên khác nhận lại giữa lúc đang gửi. Khi ghi kết quả luôn kèm `StillClaimed` (`id`, `status = sending`, `claimed_until`) để kết quả về trễ không đè lên bên mới (TC-143).
- **Ví dụ có số:** Worker A nhận `E1` lúc `10:00:01` (`claimed_until = 10:02:01`, `attempts = 1`). Tại `10:02:00` và `10:02:01`, worker B chưa nhận lại vì SQL kiểm `claimed_until < now`. Tới `10:02:02`, B mới nhận lại (`attempts = 2`). Nếu A tỉnh dậy trước lúc ghi `content_sealed`, `HoldClaimAsync` (`FOR UPDATE`) chặn A và ném `EmailClaimLostException`. Nếu API tắt sau khi đặt `handedToProvider = true`, A không ghi `sent` để 2 phút sau B gửi lại cùng khóa `outbox/E1`.
- **Nếu bỏ đi thì hỏng gì:** Bỏ `SKIP LOCKED` khiến 2 bên cùng gửi 1 email. Bỏ `HoldClaimAsync` khiến worker A treo quá 2 phút tỉnh dậy vô hiệu link hoặc mã mà B vừa gửi (lỗi P2). Bỏ kiểm `sentUpdated == 0` khiến A log "Đã gửi email" dù đã mất quyền giữ việc.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đọc dòng `queued` rồi mới `UPDATE` thành `sending` | Viết đơn giản bằng LINQ (Language Integrated Query) | Hai worker cùng đọc 1 dòng và cùng gửi | Lỗi tranh chấp check-then-act |
  | Giữ transaction DB xuyên suốt lúc gọi HTTP gửi email | Chắc chắn không mất claim | Khóa kết nối DB lâu tới 30 giây mỗi email | Cạn pool kết nối khi mạng chậm |

- **Có tối ưu hơn được không:** Ở quy mô dưới 100 email/ngày, 1 câu `UPDATE ... RETURNING *` với `SKIP LOCKED` chạy dưới 1 ms. Khi tải tăng, thêm chỉ mục hỗ trợ câu lọc `claimed_until`.

### 4.3 Đóng băng nội dung bằng AES-256-GCM và `Idempotency-Key` (ADR-0008)
- **Là gì:** Giống in xong thư, bỏ vào két khóa bằng chìa riêng rồi mới mang bản sao ra bưu điện. Nếu thất lạc, mở két lấy đúng lá thư cũ gửi lại với cùng mã vận đơn.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailContentSealer.cs:12-104`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOptions.cs:32-41`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailOptions.cs:76-97`, `apps/api/src/LearnOps.Api/Modules/Platform/PlatformSetup.cs:40-50`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:135-179`.
- **Vì sao cần:** Trước khi có ADR-0008, mỗi lần gửi lại chạy lại composer, sinh mã mới làm chết mã cũ dù dùng cùng `Idempotency-Key: outbox/{id}` (lỗi P1-1). Định dạng bản mã gồm `[1 byte phiên bản 0x01][12 byte nonce][bản mã][16 byte tag]`; độ dài tối thiểu là `29` byte. Dữ liệu liên kết AAD dài `17` byte (`0x01` + `outboxId` theo thứ tự byte của .NET `Guid.TryWriteBytes`).
- **Ví dụ có số:** Lúc `10:00:01`, `E1` được dựng link `pr_...`, mã hóa bằng khóa `EMAIL_CONTENT_KEY` (base64 của đúng 32 byte, đặt ngoài DB) rồi ghi vào `content_sealed` trước khi gửi. Lúc `10:01:01`, lần thử thứ 2 giải mã `content_sealed` để gửi lại đúng link `pr_...` (0 lần gọi lại composer). Nếu đổi khóa hoặc sửa 1 byte cuối bản mã, `Unseal` trả `null`, dòng `E1` chuyển `failed` (`content_unreadable`). Khi `E1` sang `sent`, `failed` hoặc `expired`, `content_sealed` bị xóa về `null`.
- **Nếu bỏ đi thì hỏng gì:** Bỏ niêm phong quay lại lỗi P1-1: người dùng nhận thư có mã chết. Bỏ `outboxId` trong AAD cho phép kẻ sửa DB chép bản mã của dòng A sang dòng B. Không gọi `CryptographicOperations.ZeroMemory` để sót byte khóa/bản rõ trên bộ nhớ lâu hơn mức cần.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Dùng khóa `outbox/{id}/{attempts}` | Không cần cột `content_sealed` | Gửi 2 thư khác mã, mã trong thư đầu chết | Trải nghiệm xấu và dễ mất tài khoản |
  | Tính mã cố định từ `HMAC(id)` | Không cần lưu bản mã | Lộ khóa là tính được mọi mã, khó xoay khóa | Rủi ro bảo mật cao (ADR-0008) |

- **Có tối ưu hơn được không:** Khi cần xoay khóa `EMAIL_CONTENT_KEY` thường xuyên, thêm `EMAIL_CONTENT_KEY_PREVIOUS` và dùng byte phiên bản đầu bản mã để chọn khóa giải mã (ADR-0008).

### 4.4 Đếm hạn mức ngày/tháng trên `email_outbox` và tách hai `IEmailSender`
- **Là gì:** Hệ thống dùng chính sổ gửi thư (`email_outbox`) để đếm hạn mức ngày và tháng thay vì dựng thêm bảng đếm riêng.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailPolicy.cs:8-57`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailQuota.cs:13-59`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailDispatcher.cs:75-128`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/ResendEmailSender.cs:8-49`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/SmtpEmailSender.cs:9-56`, `apps/api/src/LearnOps.Api/Modules/Platform/Email/EmailRenderer.cs:8-52`.
- **Vì sao cần:** Resend gói free giới hạn 100 email/ngày UTC và 3.000/tháng UTC (BR-29, ADR-0007). Để không bị đăng ký giả đốt sạch hạn mức, email đăng ký chỉ được dùng 70/ngày, chừa 30 cho người đã có tài khoản. Render free chặn cổng SMTP nên khi deploy dùng `ResendEmailSender` qua HTTPS, còn dev dùng `SmtpEmailSender` (MailKit) tới Mailpit.
- **Ví dụ có số:** Lúc `10:00:00`, hệ thống có 70 email đăng ký đã gửi và 28 email thông báo (`98/100`). Đăng ký mới bị chặn (trả `Retry-After` tới `00:00 UTC`), nhưng `E1` (`ResetPassword`) vẫn đi được. Nếu 1 email khác đang `sending` (`99 + 1 = 100`), `EmailQuota` chặn nhận thêm với `ShouldDeferNotices = false`. Lý do là email đang gửi có thể lỗi và trả lại chỗ. Chỉ khi `sent >= 100` hoặc `sentMonth >= 3.000`, `DeferNoticesAsync` mới dời `NewDevice`, `TokenReuseAlert`, `DeletionScheduled` sang `00:00 UTC`.
- **Nếu bỏ đi thì hỏng gì:** Không khóa `QuotaLockKey` trước khi đếm và nhận việc thì 2 bên gửi cùng thấy `99` rồi cùng gửi thành `101`. Không đếm `inFlight` cũng làm vượt trần nhà cung cấp. Không lọc tên lỗi Resend (`ReadErrorNameAsync`) hoặc ghi nguyên exception SMTP có thể làm lộ email người nhận vào DB/log (NFR-07). Bỏ `QuitQuietlyAsync` có thể làm gửi trùng qua SMTP khi mạng đứt đúng lúc `QUIT`.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Tạo bảng bộ đếm hạn mức riêng | Query đếm 1 dòng | Dễ lệch số với dòng `sent` thật, thêm migration | `email_outbox` đã có partial index `email_outbox_sent_ix` |
  | Dùng `SmtpClient` có sẵn của nền tảng Microsoft | Không thêm package | Microsoft khuyên không dùng cho code mới; Render chặn SMTP | Đã chọn MailKit cho dev và Resend HTTPS khi deploy |

- **Có tối ưu hơn được không:** Khi vượt 3.000 email/tháng, nâng gói Resend và tăng hằng số ở `EmailPolicy.cs`. Muốn đổi nhà cung cấp, cài thêm `IEmailSender` qua `EMAIL_PROVIDER`.

### 4.5 HIBP fail open và Turnstile fail closed với vé sai, fail open khi dịch vụ hỏng
- **Là gì:** Cả hai là cổng kiểm tra bên ngoài dùng chung của module `Platform`, đều giới hạn chờ 3 giây và trả trạng thái 3 giá trị (`Passed`/`NotPwned`, `Failed`/`Pwned`, `Unavailable`).
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Modules/Platform/Passwords/HibpPasswordChecker.cs:15-95`, `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileVerifier.cs:11-126`, `apps/api/src/LearnOps.Api/Modules/Platform/Turnstile/TurnstileOptions.cs:4-17`.
- **So sánh trực diện HIBP và Turnstile:**

  | Tiêu chí | HIBP (`HibpPasswordChecker`) | Turnstile (`TurnstileVerifier`) |
  |---|---|---|
  | Đầu vào kiểm tra | Mật khẩu gốc (chỉ gửi 5 ký tự đầu SHA-1 kèm `Add-Padding: true`) | Token Cloudflare (tối đa 2.048 ký tự) và IP người dùng |
  | Khi đầu vào sai / vi phạm | Đuôi SHA-1 khớp và số lần `> 0` → `Pwned` (chặn `400 password_pwned`) | Token rỗng/dài hoặc `success: false` do client → `Failed` (chặn `403 turnstile_required`) |
  | Khi dịch vụ lỗi / quá 3 giây | HTTP khác 200, timeout, `HttpRequestException`, `IOException` → `Unavailable` (cho qua, log Warning) | HTTP khác 200, timeout, `HttpRequestException`, `IOException`, JSON hỏng, `internal-error` → `Unavailable` (cho qua, log Warning); lỗi secret → `Unavailable` (log Error) |
  | Vì sao thiết kế khác nhau | HIBP chỉ là lớp phụ bảo vệ mật khẩu mạnh; chặn cứng khi HIBP sập làm không ai đặt lại mật khẩu được | Vé thiếu/sai là dấu hiệu bot trực tiếp nên phải fail closed (`403`); nhưng Cloudflare sập không được khóa cửa người dùng thật (BR-46, STRIDE D4) |

- **Ví dụ có số:** Lúc `10:02:00`, Lộc gửi mật khẩu mới. Nếu HIBP trả dòng `...:0` (đệm `Add-Padding`), code vẫn tính là `NotPwned`. Với HIBP chậm, ở `2.900 ms` vẫn chờ; đúng `3.000 ms` trả `Unavailable` kèm log `Warning`. Log không chứa mật khẩu hay 5 ký tự đầu SHA-1. Nếu Turnstile trả `{"success":false,"error-codes":["invalid-input-secret"]}`, verifier trả `Unavailable` và ghi log `Error` (không lộ secret) thay vì coi là bot.
- **Nếu bỏ đi thì hỏng gì:** Nếu Turnstile fail closed khi Cloudflare lỗi, một sự cố sẽ khóa sạch đăng ký, quên mật khẩu và đăng nhập. Bỏ bắt `IOException` làm đứt kết nối trả `500` thay vì cho qua (lỗi phiếu 4b).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Turnstile fail closed cả khi Cloudflare lỗi | Không bot nào lọt khi sự cố | Sự cố bên thứ ba làm sập luồng xác thực | Trái BR-46 và STRIDE D4 |
  | Gửi nguyên mật khẩu hoặc hash SHA-1 đầy đủ cho HIBP | Dễ code | Lộ mật khẩu người dùng ra bên ngoài | Vi phạm BR-03 (bắt buộc k-anonymity) |

- **Có tối ưu hơn được không:** Hiện không cần cache HIBP hay đổi nhà cung cấp. Khi gặp lỗi `LogError` ở Turnstile, cảnh báo vận hành cần nhắc người trực kiểm lại `Turnstile__SecretKey` ngay.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Hãy xét lúc hệ thống đã dùng 70/70 email đăng ký và 28 email thông báo trong ngày. `TurnstileVerifier` chặn bot thiếu/sai token (`403`) nhưng vẫn cho qua nếu Cloudflare sập. Sau đó `EmailQuota` cho `ResetPassword` đi trong phần 30 email chừa riêng. `EmailOutbox` ghi `queued` trong transaction, rồi `EmailSignal` đánh thức worker không cần poll DB. `EmailDispatcher` giữ `QuotaLockKey` khi đếm `sent` và `inFlight`, rồi nhận việc bằng `SKIP LOCKED` để không gửi trùng. Lúc dựng nội dung, `HoldClaimAsync` chặn worker cũ làm hỏng token mới. `EmailContentSealer` niêm phong nội dung vào `content_sealed` để lần thử lại sau `resend 500` vẫn gửi đúng link cũ với khóa `outbox/E1`. Sau khi nhà cung cấp nhận thư, `StillClaimed` ngăn kết quả đến trễ ghi đè và xóa `content_sealed`. Cuối cùng, khi Lộc đặt mật khẩu mới, `HibpPasswordChecker` chặn mật khẩu lộ (fail open nếu HIBP sập). `CancelPendingAsync` dọn sạch các email `ResetPassword` còn `queued`/`deferred` trong cùng transaction.

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| Hai bên gửi cùng lúc vượt trần ngày | Chỉ đếm dòng `sent` và không khóa chung lúc đếm + nhận việc | Review PR #14 (commit `d460f2a`) | Đếm cả `inFlight` và bọc đếm + nhận trong `QuotaLockKey` (`pg_advisory_xact_lock`) | `EmailDispatcherTests.Email_ben_khac_dang_gui_cung_tinh_vao_han_muc` và `Email_dang_ky_ben_khac_dang_gui_cung_tinh_vao_70` |
| Email 1 lỗi `SaveChanges` làm entity rò sang email 2 | `DispatchDueAsync` dùng chung 1 DI scope và `DbContext` cho cả vòng `while` | Review phiếu 4c1 (commit `8cd0846`, `AGENTS.md` 21/12/2026) | Tạo DI scope riêng cho từng email trong `DispatchDueAsync` | `EmailDispatcher.cs:27-38` và bộ test phiếu 4c1 |
| Gửi lại sau lỗi mơ hồ sinh mã 6 số mới làm chết mã cũ dù cùng `Idempotency-Key` (P1-1) | Outbox không lưu nội dung đã dựng, composer chạy lại mỗi lần gửi | Review phiếu 4c1b (commit `09a8520`, ADR-0008, `AGENTS.md`) | Thêm `email_outbox.content_sealed` mã hóa AES-256-GCM; ghi trước khi gửi; giải mã khi gửi lại; xóa khi xong | `EmailDispatcherTests.Loi_thuong_lan_1_thi_lan_2_gui_dung_noi_dung_cu_va_sent_xoa_content_sealed` và `EmailContentSealerTests` |
| Worker A treo quá 2 phút tỉnh dậy vô hiệu mã B vừa gửi (P2); thiếu byte phiên bản trong AAD và chưa xóa khóa tạm | Composer không kiểm còn giữ claim trong transaction ghi DB; AAD chỉ gồm `id` | Review lần 2 phiếu 4c1b (commit `3bfaa55`, `AGENTS.md` 21/12/2026) | Thêm `HoldClaimAsync` (`FOR UPDATE`), ném `EmailClaimLostException`, AAD 17 byte (`0x01` + `id`), `ZeroMemory` khóa tạm | `EmailContentSealerTests.AAD_cu_chi_co_id_khong_giai_ma_duoc_ban_ma_moi` và test mất claim ở `04d`/`04c1` |
| Gửi xong nhưng đã mất quyền giữ vẫn log "Đã gửi email" | Câu ghi `Sent` theo `StillClaimed` không kiểm số dòng cập nhật | Review độc lập phiếu 4c1 (commit `94f0cc7`, `AGENTS.md` 22/12/2026) | Kiểm `sentUpdated == 0`, log cảnh báo và dừng | `EmailDispatcherTests.Gui_xong_nhung_mat_quyen_giu_truoc_khi_ghi_sent_thi_log_canh_bao_khong_bao_da_gui` |
| Mất kết nối giữa lúc đọc Turnstile làm trả `500`; `internal-error` và lỗi secret bị coi là bot | .NET 8+ ném `HttpIOException` (con của `IOException`); chỉ đọc `success` bỏ qua `error-codes` | Review phiếu 4b (commit `f5c0ef4`, `AGENTS.md` 21/12/2026) | Bắt thêm `IOException`; phân loại `error-codes` (`internal-error` log Warning, lỗi secret log Error) | `TurnstileVerifierTests.Loi_HttpIOException_tra_Unavailable_va_ghi_canh_bao` và `Success_false_loi_cau_hinh_secret_tra_Unavailable_va_ghi_LogError` |
| Hoàn tất đặt lại mật khẩu vẫn để email `ResetPassword` chờ gửi phát hành link mới | `CompleteAsync` chỉ vô hiệu `one_time_tokens`, chưa hủy outbox `queued`/`deferred` | Review phiếu 4d (commit `c9ce9e4`, `AGENTS.md` 22/12/2026) | Thêm `IEmailOutbox.CancelPendingAsync` chạy cùng transaction `CompleteAsync` (không đụng `sending`) | Test hủy email chờ gửi trong `PasswordResetTests` |

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Dời cả email có link sang `deferred` khi hết 100/ngày | Người dùng nhận link đã hết hạn từ hôm trước | `EmailDispatcherTests.Het_100_email_thi_doi_thong_bao_sang_ngay_sau_con_email_co_link_cho_toi_khi_qua_han` |
| Ghi `sent` ngay khi API đang tắt giữa lúc `sender.SendAsync` chưa trả | Mất email thật nếu mạng đứt trước khi Resend nhận | `EmailDispatcherTests.API_dung_trong_luc_dang_gui_thi_khong_ghi_sent_va_gui_lai_cung_khoa` |
| Bỏ kiểm `StillClaimed` khi ghi `content_sealed` hoặc `sent` | Worker cũ ghi đè trạng thái của worker mới | `EmailDispatcherTests.Ket_qua_den_tre_khong_de_len_ben_da_nhan_lai` và `Mat_viec_giua_compose_va_ghi_content_sealed_thi_khong_gui` |
| Dựng lại nội dung khi không giải mã được `content_sealed` | Quay lại lỗi P1-1 gửi mã mới làm chết mã cũ | `EmailDispatcherTests.Ban_ma_bi_sua_1_byte_hoac_khoa_khac_thi_failed_content_unreadable_va_khong_gui` |
| Quên kiểm `sentMonth >= 3000` và `sentMonth + sending >= 2900` | Vượt trần tháng hoặc hết sạch chỗ cho đặt lại mật khẩu cuối tháng | `EmailDispatcherTests.Thang_con_duoi_100_email_thi_chi_gui_dat_lai_mat_khau_va_canh_bao_bao_mat` và `Het_3000_email_thang_thi_dung_gui_va_doi_thong_bao` |
| Quên mã hóa HTML nội dung do người dùng nhập (như tên trình duyệt) | Chèn HTML/link lừa đảo vào email người dùng | `EmailEndToEndTests.Email_toi_hop_thu_ngay_sau_khi_commit_dung_ngon_ngu_va_khong_chay_HTML_la` |
| Ghi nguyên message lỗi Resend/SMTP vào `last_error` hoặc log | Lộ địa chỉ email người nhận (vi phạm NFR-07) | `EmailSenderTests.Resend_loi_thi_chi_giu_ma_loi` và `EmailDispatcherTests.Loi_khong_luong_truoc_khong_lam_lo_dia_chi_email_trong_DB_va_log` |
| Coi dòng HIBP có số đếm `:0` (từ `Add-Padding`) là mật khẩu lộ | Từ chối oan mật khẩu an toàn | `HibpPasswordCheckerTests.Dong_dem_0_padding_khong_tinh_la_lo` |

## 8. Câu hỏi tự kiểm

1. **Vì sao không gọi Resend trực tiếp trong `PasswordResetService` thay vì ghi bảng `email_outbox`?**
   <details><summary>Đáp án</summary>Gửi trực tiếp làm chậm request và lộ sự tồn tại email qua độ trễ (STRIDE I2). Ngoài ra, nó không tự thử lại khi lỗi mạng và có thể gửi email cho giao dịch DB đã rollback.</details>
2. **Vì sao `EmailDispatcher` giữ `QuotaLockKey` khi đếm hạn mức và nhận việc, thay vì chỉ dùng `FOR UPDATE SKIP LOCKED`?**
   <details><summary>Đáp án</summary>`SKIP LOCKED` chỉ ngăn 2 bên nhận cùng 1 dòng. Nó không ngăn bên A và bên B nhận 2 dòng khác nhau khi chỉ còn đúng 1 suất trong hạn mức ngày/tháng (`EmailDispatcher.cs:78-80`).</details>
3. **Khi `content_sealed` bị lỗi giải mã, vì sao code đánh dấu `failed` (`content_unreadable`) thay vì gọi lại composer?**
   <details><summary>Đáp án</summary>Nếu lần gửi đầu đã tới tay người dùng, dựng lại sẽ tạo mã mới làm chết mã cũ (lỗi P1-1, ADR-0008). Trạng thái `failed` buộc người dùng xin email mới.</details>
4. **Vì sao `EmailOutbox` để `payload = null` cho email có link và không bao giờ dời `ResetPassword` sang `deferred`?**
   <details><summary>Đáp án</summary>Link đặt lại chỉ sống 30 phút và tạo lúc gửi để DB không giữ token gốc trước khi gửi. Dời sang `00:00 UTC` ngày sau thì link đã quá hạn, nên `ResetPassword` chỉ chờ trong `queued` tới khi hết hạn rồi `expired` (BR-29).</details>
5. **Thứ tự byte của `outboxId` trong AAD của `EmailContentSealer` có lưu ý gì nếu viết công cụ giải mã bằng Python/Node?**
   <details><summary>Đáp án</summary>`Guid.TryWriteBytes` của .NET ghi 3 nhóm đầu theo little-endian, khác thứ tự big-endian của chuỗi UUID (`EmailContentSealer.cs:99-101`). Công cụ ngoài .NET phải ghép đúng 1 byte phiên bản + 16 byte theo thứ tự .NET.</details>
6. **(Phỏng vấn) Tại sao Turnstile trả `Failed` khi thiếu token nhưng lại trả `Unavailable` (cho qua) khi Cloudflare lỗi hoặc sai secret?**
   <details><summary>Đáp án</summary>Thiếu hoặc sai token do client gửi nên phải fail closed (`403`). Khi Cloudflare gặp `internal-error`, timeout hay sai secret, fail closed sẽ khóa người dùng thật. Hệ thống chọn fail open kèm log (BR-46, STRIDE D4).</details>
7. **(Phỏng vấn) Nếu lượng email tăng lên 50.000 email/ngày và chạy nhiều bản API, phần nào cần đổi trước?**
   <details><summary>Đáp án</summary>Đổi gói nhà cung cấp (vượt 3.000/tháng) và tách worker thành job riêng. Bỏ khóa `QuotaLockKey` toàn cục nếu không còn trần nhỏ. Tải lớn hơn nữa thì dùng hàng đợi chuyên dụng (ADR-0002).</details>

## 9. Tài liệu tham khảo
- [Microservices.io – Transactional Outbox Pattern](https://microservices.io/patterns/data/transactional-outbox.html)
- [PostgreSQL Documentation – `FOR UPDATE SKIP LOCKED` (SELECT)](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
- [PostgreSQL Documentation – Advisory Locks](https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS)
- [NIST (Viện Tiêu chuẩn Mỹ) SP (ấn phẩm đặc biệt) 800-38D – Galois/Counter Mode (GCM)](https://csrc.nist.gov/publications/detail/sp/800-38d/final)
- [Resend Docs – Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [HIBP Pwned Passwords Range API](https://haveibeenpwned.com/API/v3#PwnedPasswords)
- [Cloudflare Turnstile – Server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
- [MailKit – GitHub Repository](https://github.com/jstedfast/MailKit)
- Tài liệu nội bộ: [ADR-0006](../adr/0006-ha-tang-render.md); [ADR-0007](../adr/0007-ten-mien-email.md); [ADR-0008](../adr/0008-giu-noi-dung-email-khi-gui-lai.md); [ERD](../erd.dbml); [STRIDE đăng nhập](../bao-mat/stride-dang-nhap.md).
