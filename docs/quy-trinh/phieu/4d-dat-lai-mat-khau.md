# Phiếu 4d – Quên mật khẩu, kiểm link và đặt mật khẩu mới

Nhánh: `feat/api-password-reset` (xếp trên `feat/api-signup-complete` của 4c2) · Worktree: `F:/learnops-wt/api-password-reset` · Người làm: agy (hoặc Claude khi agy hết hạn mức) · Người review: Claude · Trạng thái: Chờ làm

## 1. Mục tiêu
Ba API đặt lại mật khẩu: yêu cầu link (luôn 202), kiểm link (không tiêu thụ), đặt mật khẩu mới (thu hồi mọi phiên cũ, mở khóa đăng nhập, tự đăng nhập).

## 2. Nguồn bắt buộc đọc
- Spec: `docs/api/xac-thuc/quen-mat-khau.md`, `kiem-link-dat-lai.md`, `dat-lai-mat-khau.md` (toàn bộ, cả sơ đồ), `docs/api/README.md`
- SRS: FR-10, UC-03, BR-01, BR-03, BR-24, BR-29, BR-40, BR-46, NFR-07
- ERD: `one_time_tokens`, `email_outbox`, `sessions`, `login_lockouts`, `users`
- ADR-0008 (nội dung email đóng băng khi gửi lại; composer ghi DB phải gọi `HoldClaimAsync`)
- TC: TC-03d, TC-47, TC-48, TC-49, TC-134, TC-151, TC-152, TC-161
- Code mẫu để làm theo, không viết lại: `Modules/Accounts/Signup/*` (4c1, 4c2), `Modules/Accounts/Login/LoginLockoutService.cs`, `Modules/Accounts/Sessions/SessionService.cs`, `Modules/Platform/Contracts/IPwnedPasswordChecker.cs`, `Common/Http/WriteRateLimit.cs`
- Tài liệu học `docs/ky-thuat/04c1-yeu-cau-dang-ky.md`, `04c2-hoan-tat-dang-ky.md` (mục 6, 7: lỗi đã gặp)
- `AGENTS.md` bảng Nhật ký sửa lỗi

## 3. Phạm vi
**Làm:** `POST /api/auth/password-reset`, `GET /api/auth/password-reset/links/{token}`, `POST /api/auth/password-reset/complete`; composer email `ResetPassword`; tài liệu học `docs/ky-thuat/04d-dat-lai-mat-khau.md`.
**Không làm:** đổi mật khẩu khi đang đăng nhập (API 11), xác thực lại (API 12), BFF, email báo "mật khẩu đã đổi".

## 4. Quyết định kỹ thuật đã chốt
- **Yêu cầu link (`POST /password-reset`):**
  - Thứ tự như 4c1: giới hạn tần suất theo IP → validate email (400) → Turnstile **bắt buộc** (403, Turnstile lỗi thì cho qua kèm log, như 4c1) → hạn mức email (BR-29) → BR-24 → xếp outbox → 202.
  - BR-29: `IEmailQuota.GetStateAsync(now).IsBlocked(EmailKind.ResetPassword)` → 429 `email_quota_exhausted` kèm `retryAfterSeconds`. Đặt lại dùng phần 30 email/ngày còn lại sau 70 email đăng ký (đã có trong `EmailQuota`, TC-134).
  - BR-24 (3 lần/giờ mỗi email, 10 lần/giờ mỗi IP /64, **tính chung với đăng ký**): dùng lại cách đếm của `SignupService` (danh sách loại đã có `EmailKind.ResetPassword`), cùng `pg_advisory_xact_lock` theo email. Vượt thì vẫn 202, không xếp outbox.
  - Email không có tài khoản: 202 giống hệt, không xếp outbox, thời gian xử lý không khác biệt đáng kể (không gọi thêm dịch vụ ngoài). Tài khoản `PendingDeletion` (chờ xóa): **vẫn gửi link** (Lộc duyệt 22/12/2026), vì SRS FR-12 cho người chờ xóa đăng nhập lại để hủy; chặn thì người quên mật khẩu không hủy được.
  - Outbox: `EmailKind.ResetPassword`, `priority` 1, `expires_at` 30 phút (đã có trong `EmailPolicy`), `payload` null, `language` lấy `users.ui_language`.
- **Composer `ResetPasswordEmail`:**
  - Lúc gửi mới tạo `one_time_tokens` (`purpose = reset_password`): token `pr_` + base64url(32 byte), lưu SHA-256, `expires_at = now + 30 phút` (tính từ lúc gửi, BR-29).
  - Trong transaction của composer: **gọi `IEmailOutbox.HoldClaimAsync` trước** (ADR-0008), rồi vô hiệu các token reset cũ còn hạn của user (`expires_at = now`), rồi thêm token mới. Link cũ chết khi có link mới (khác đăng ký: đặt lại là thao tác nhạy cảm). Lộc duyệt 22/12/2026.
  - Link: `{PublicUrl}/reset-password?token=pr_...`. Nội dung email vi/en, theo mẫu email đăng ký.
- **Kiểm link (GET, không tiêu thụ):** tìm theo SHA-256; không có, quá hạn, đã dùng, → 410 `link_expired` (một lỗi cho mọi trường hợp). 200 trả `email` đã che (`SignupCrypto.MaskEmail`) và `expiresAt`. `Referrer-Policy: no-referrer`. Policy `link-ip`.
- **Đặt mật khẩu mới (`POST /password-reset/complete`):**
  - Validate: token bắt buộc, mật khẩu 8–128 ký tự (400 `validation_failed`, link chưa bị dùng).
  - Token không hợp lệ/hết hạn/đã dùng → 410 trước khi gọi HIBP.
  - HIBP qua `IPwnedPasswordChecker` (lộ → 400 `password_pwned`, link chưa bị dùng; lỗi → cho qua).
  - Băm mật khẩu **trước** transaction.
  - Một transaction: đánh dấu `used_at` bằng UPDATE có điều kiện `used_at IS NULL AND expires_at > now` (0 dòng → 410); đổi `password_hash`, `security_stamp` mới, `updated_at`; **thu hồi mọi phiên còn hiệu lực** của user (`revoked_at = now`, một câu `ExecuteUpdate`); **xóa mọi dòng `login_lockouts` của email** (mọi IP, spec "mở khóa đăng nhập của email"); vô hiệu các token reset khác còn hạn; tạo phiên mới (`SessionService.CreateAsync`, cùng `DbContext`); commit.
  - Trả 200 như mẫu spec (cùng dạng `LoginResponse`).
  - Policy `link-ip` cho cả GET và complete (TC-151 trộn 5 API).
- **Log:** không ghi email, token, mật khẩu, IP đầy đủ; đường dẫn `/password-reset/links/***` (đã có regex trong `SafeJsonFormatter`).
- **Test:** host của class test dùng **DB riêng** (`CreateSeparateDatabaseAsync`) như `SignupCompleteTests`; interceptor gắn bằng `ConfigureDbContext`; test tranh chấp phải assert interceptor đã chạy; hàm hỗ trợ "gửi và lấy email" phải assert có email mới.

## 5. File được sửa / tạo
`Modules/Accounts/PasswordReset/*` (mới: service, endpoints, models, composer email), `Modules/Accounts/AccountsSetup.cs`, `Modules/Accounts/Signup/SignupService.cs` (chỉ nếu cần tách hàm đếm BR-24 dùng chung), `Common/Errors/*` (nếu thiếu tiêu đề lỗi), `tests/**/*`, `docs/ky-thuat/04d-dat-lai-mat-khau.md` (mới), `docs/ky-thuat/README.md` (bảng tính năng), `AGENTS.md`, phiếu này (mục 6.1, 9, 10).

## 6. Test phải có
| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| TC-47 | Email có tài khoản và không có | Phản hồi giống hệt (so status, header, body); chỉ email có thật có dòng outbox và nhận link |
| TC-134 | 70 email đăng ký đã gửi hôm nay | Đăng ký: không gửi; đặt lại: gửi bình thường |
| – | Hết phần 30 email đặt lại (100/100) | 429 `email_quota_exhausted` + `retryAfterSeconds` |
| – | BR-24: 3 yêu cầu (trộn đăng ký + đặt lại) cùng email trong giờ, lần 4 | 202, không thêm outbox; IP /64 lần 11 cũng vậy |
| – | Turnstile thiếu/sai → 403; Turnstile lỗi → 202 có log | như mô tả |
| TC-49 | Link tạo lúc T; mở ở T+29:59, T+30:00, T+30:01 | 200, 410, 410 |
| – | Mở link 2 lần rồi đặt mật khẩu | 2 lần 200, DB không đổi sau GET; đặt được |
| – | Yêu cầu 2 link liên tiếp (L1 rồi L2) | L1: 410; L2: 200 |
| TC-48 | Đăng nhập 2 nơi, đang bị khóa ở IP 1; đặt mật khẩu mới ở nơi thứ 3 | 200; 2 phiên cũ refresh bị từ chối; access token cũ bị từ chối (kiểm phiên mỗi request); phiên mới dùng được; dùng lại link → 410 |
| TC-03d | Sau khi đặt lại, đăng nhập từ IP 1 bằng mật khẩu mới | 200 (khóa đã mở); mật khẩu cũ → 401 |
| TC-152 | Mật khẩu 7, 8, 128, 129 ký tự | 7, 129: 400 và link chưa dùng; 8, 128: 200 |
| – | HIBP báo lộ → 400 `password_pwned`, link chưa dùng; HIBP lỗi → 200 có log | như mô tả |
| – | Hai request đặt mật khẩu cùng link cùng lúc | Đúng 1 lần 200, 1 lần 410; 1 hash mới |
| – | Lỗi khi tạo phiên mới | 500; mật khẩu không đổi, phiên cũ còn, link dùng lại được |
| – | Gửi lại sau lỗi mơ hồ khi gửi email đặt lại | Cùng link (ADR-0008); `one_time_tokens` chỉ 1 dòng |
| – | Mất quyền giữ việc trước khi composer vào transaction | Không tạo token, không vô hiệu token cũ, không gửi |
| TC-151 | 30 request trộn 5 API dùng link từ 1 IP, lần 31 | 429 + `Retry-After`; IP khác bình thường |
| TC-161 | Gọi GET link, quét log | Không dòng nào chứa token; đường dẫn hiện `/***` |
| – | Log mọi request trên | Không chứa email, mật khẩu, token, IP đầy đủ |
| – | Thiếu IP | 500 `internal_error` trên cả 3 API |

### 6.1 Bảng mốc biên (bắt buộc, điền cột Tên test)
| Quy tắc | Dưới ngưỡng | Đúng ngưỡng | Vượt ngưỡng | Biên thời gian (t−1s, t, t+1s) | Tên test |
|---|---|---|---|---|---|
| Link đặt lại 30 phút | – | – | – | 29:59 200; 30:00 410; 30:01 410 | |
| BR-24 mỗi email 3/giờ (chung đăng ký) | 2 | 3 | 4 không gửi | lần đầu lúc now−59 phút còn tính, now−61 phút không tính | |
| BR-24 mỗi IP /64 10/giờ | 9 | 10 | 11 không gửi | – | |
| BR-29 phần đặt lại | 99 đã gửi: gửi được | 100: 429 | – | qua 00:00 UTC mở lại | |
| Mật khẩu 8–128 | 7 | 8, 128 | 129 | – | |
| `link-ip` 30/phút | 29 | 30 | 31 → 429 | – | |
| HIBP 3 giây | dùng lại test của 4c2 | | | | |

Nhóm biên không áp dụng ghi lý do dưới bảng.

## 7. Lệnh kiểm
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test   # chạy 2 lần liền
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
cd ../.. && export PYTHONIOENCODING=utf-8
python scripts/kiem-tai-lieu.py && python scripts/doi-chieu-kien-truc.py && python scripts/kiem-api.py
python ../test-tooling/scripts/kiem-tc.py && python ../test-tooling/scripts/kiem-trich-dan.py docs/ky-thuat/04d-dat-lai-mat-khau.md
```
Thử ngược bắt buộc (cài lỗi → đỏ → trả lại), ghi vào báo cáo: (1) bỏ thu hồi phiên cũ; (2) bỏ điều kiện `used_at IS NULL`; (3) tạo phiên sau commit; (4) bỏ `HoldClaimAsync` trong composer; (5) không xóa `login_lockouts`.

## 8. Tiêu chí xong
- Đủ test mục 6, bảng 6.1 điền tên test, lệnh mục 7 qua, 5 lần thử ngược đỏ đúng chỗ.
- Tài liệu `docs/ky-thuat/04d-dat-lai-mat-khau.md` theo `_mau.md` đủ mục 0–9; dòng trong bảng tính năng `docs/ky-thuat/README.md`.
- Lỗi tìm thấy và đã sửa: mục 6 tài liệu + bảng Nhật ký sửa lỗi `AGENTS.md`.
- Không commit, không push. Câu hỏi ghi mục 9, không tự quyết nghiệp vụ.

## 9. Câu hỏi
1. (Lộc duyệt 22/12/2026: **có**) Có link đặt lại mới thì link cũ còn hạn có chết không? Phiếu đang chọn **có** (đặt lại là thao tác nhạy cảm, chỉ link mới nhất dùng được), khác đăng ký (link cũ vẫn dùng được).
2. (Lộc duyệt 22/12/2026: **vẫn gửi**) Tài khoản đang chờ xóa yêu cầu đặt lại mật khẩu: phiếu đang chọn **vẫn gửi link** (đặt xong đăng nhập sẽ thấy màn hình "Hủy yêu cầu xóa" theo FR-12). Lộc đồng ý không?

## 10. Kết quả review
