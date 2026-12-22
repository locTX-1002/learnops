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
  - Thứ tự: validate email (400) → Turnstile **bắt buộc** (403, Turnstile lỗi thì cho qua kèm log, như 4c1) → hạn mức email (BR-29) → BR-24 → xếp outbox → 202.
  - BR-29: `IEmailQuota.GetStateAsync(now).IsBlocked(EmailKind.ResetPassword)` → 429 `email_quota_exhausted` kèm `retryAfterSeconds`. Đặt lại dùng phần 30 email/ngày còn lại sau 70 email đăng ký (đã có trong `EmailQuota`, TC-134).
  - BR-24 (3 lần/giờ mỗi email, 10 lần/giờ mỗi IP /64, **tính chung với đăng ký**): dùng lại cách đếm của `SignupService` (danh sách loại đã có `EmailKind.ResetPassword`), cùng `pg_advisory_xact_lock` theo email. Vượt thì vẫn 202, không xếp outbox.
  - Email không có tài khoản: 202 giống hệt, không xếp outbox, thời gian xử lý không khác biệt đáng kể (không gọi thêm dịch vụ ngoài). Tài khoản `PendingDeletion` (chờ xóa): **vẫn gửi link** (Lộc duyệt 22/12/2026), vì SRS FR-09 cho người chờ xóa đăng nhập lại để hủy; chặn thì người quên mật khẩu không hủy được.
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
| Link đặt lại 30 phút | – | – | – | 29:59 200; 30:00 410; 30:01 410 | `TC49_Link_dat_lai_bien_thoi_gian_29_59_200_30_00_410_30_01_410` |
| BR-24 mỗi email 3/giờ (chung đăng ký) | 2 | 3 | 4 không gửi | lần đầu lúc now−59 phút còn tính, now−61 phút không tính | `BR24_Tron_dang_ky_va_dat_lai_3_lan_moi_email_lan_4_khong_gui_va_bien_59_61_phut` |
| BR-24 mỗi IP /64 10/giờ | 9 | 10 | 11 không gửi | – | `BR24_IP_v6_64_9_va_10_lan_gui_duoc_lan_11_tra_202_khong_xep_outbox` |
| BR-29 phần đặt lại | 99 đã gửi: gửi được | 100: 429 | – | qua 00:00 UTC mở lại | `BR29_Bien_99_email_gui_duoc_100_tra_429_qua_00_00_UTC_mo_lai` |
| Mật khẩu 8–128 | 7 | 8, 128 | 129 | – | `TC152_Mat_khau_7_129_tra_400_khong_dung_link_8_128_tra_200` |
| `link-ip` 30/phút | 29 | 30 | 31 → 429 | – | `TC151_Tron_5_API_link_30_lan_phut_lan_31_tra_429_IP_khac_binh_thuong` |
| HIBP 3 giây | dùng lại test của 4c2 | | | | `HibpPasswordCheckerTests` (phiếu 4c2) |

Nhóm biên không áp dụng: ngưỡng vượt "100: 429" của BR-29 không có mốc trên 100 vì đã bị chặn từ đúng 100; `link-ip` 30/phút và mật khẩu 8–128 là đếm/độ dài nên không có biên thời gian t−1s/t/t+1s.

## 7. Lệnh kiểm
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test   # chạy 2 lần liền
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
cd ../.. && export PYTHONIOENCODING=utf-8
python scripts/kiem-tai-lieu.py && python scripts/doi-chieu-kien-truc.py && python scripts/kiem-api.py
python ../test-tooling/scripts/kiem-tc.py && python ../test-tooling/scripts/kiem-trich-dan.py   # quét MỌI tài liệu: code mới làm lệch trích dẫn của tài liệu cũ
```
Thử ngược bắt buộc (cài lỗi → đỏ → trả lại), ghi vào báo cáo: (1) bỏ thu hồi phiên cũ; (2) bỏ điều kiện `used_at IS NULL`; (3) tạo phiên sau commit; (4) bỏ `HoldClaimAsync` trong composer; (5) không xóa `login_lockouts`.

## 8. Tiêu chí xong
- Đủ test mục 6, bảng 6.1 điền tên test, lệnh mục 7 qua, 5 lần thử ngược đỏ đúng chỗ.
- Tài liệu `docs/ky-thuat/04d-dat-lai-mat-khau.md` theo `_mau.md` đủ mục 0–9; dòng trong bảng tính năng `docs/ky-thuat/README.md`.
- Lỗi tìm thấy và đã sửa: mục 6 tài liệu + bảng Nhật ký sửa lỗi `AGENTS.md`.
- Không commit, không push. Câu hỏi ghi mục 9, không tự quyết nghiệp vụ.

## 9. Câu hỏi
1. (Lộc duyệt 22/12/2026: **có**) Có link đặt lại mới thì link cũ còn hạn có chết không? Phiếu đang chọn **có** (đặt lại là thao tác nhạy cảm, chỉ link mới nhất dùng được), khác đăng ký (link cũ vẫn dùng được).
2. (Lộc duyệt 22/12/2026: **vẫn gửi**) Tài khoản đang chờ xóa yêu cầu đặt lại mật khẩu: phiếu đang chọn **vẫn gửi link** (đặt xong đăng nhập sẽ thấy màn hình "Hủy yêu cầu xóa" theo FR-09). Lộc đồng ý không?
3. **Đã xử lý (Claude, 22/12/2026): phiếu viết sai, làm theo spec (không có 429 theo IP).** Giới hạn IP 429 trên `POST /api/auth/password-reset`:** Mục 4 ghi "giới hạn tần suất theo IP → validate email (400) → ...", nhưng SRS (BR-24, BR-40), spec `docs/api/xac-thuc/quen-mat-khau.md`, mục 5 và mục 6/6.1 (lần 11 vẫn trả `202` theo BR-24) không khai policy 429 riêng cho `/password-reset`. Code hiện làm theo SRS/spec (chỉ áp BR-24 trả `202`), dễ thêm `.RequireRateLimiting(...)` nếu Lộc muốn chặn 429.
4. **Ghi nhận file ngoài mục 5:** Sửa thêm 2 dòng trong `apps/api/src/LearnOps.Api/Program.cs` (`using` và `app.MapPasswordResetEndpoints()`) để đăng ký 3 route mới.
5. **Lộc chốt 22/12/2026: hủy email đặt lại chờ gửi khi hoàn tất.** Trong cùng transaction `PasswordResetService.CompleteAsync` (trước `sessions.CreateAsync`), chuyển mọi dòng `email_outbox` `ResetPassword` của tài khoản ở trạng thái `queued`/`deferred` sang `expired` và xóa `content_sealed` để không phát hành thêm link sau khi mật khẩu đã đổi. Không đụng dòng `sending` (worker đang giữ; composer đã có `HoldClaimAsync` và vô hiệu token cũ); còn khoảng hở nhỏ nếu worker đã nhận việc trước lúc commit nhưng chưa sinh token.

## 10. Kết quả review
- **TDD (đỏ trước xanh sau):** chạy `dotnet test -- --filter-class LearnOps.Api.Tests.PasswordResetTests` trước khi cài đặt → `Failed! total: 22, failed: 22, succeeded: 0` (đều `NotFound`).
- **Build & format:** `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)`; `dotnet format --verify-no-changes` → exit 0.
- **EF migrations:** `dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api` → `No changes have been made to the model since the last migration.`
- **Chạy cả bộ test 2 lần liền (22/12/2026):**
  - Lần 1: `Test run summary: Passed! total: 336, failed: 0, succeeded: 336, skipped: 0, duration: 26s 665ms`.
  - Lần 2: `Test run summary: Passed! total: 336, failed: 0, succeeded: 336, skipped: 0, duration: 26s 956ms`.
- **5 lần thử ngược (cài lỗi → đỏ → trả lại code gốc):**
  1. Bỏ thu hồi phiên cũ (`db.Sessions...ExecuteUpdateAsync` trong `CompleteAsync`) → đỏ `TC48_Dat_mat_khau_moi_thu_hoi_moi_phien_cu_mo_khoa_tu_dang_nhap_va_link_dung_lai_410` (`Expected: Tuple (2026-12-22T10:00:00.0000000+00:00, PasswordChanged), Actual: Tuple (null, null)`).
  2. Bỏ điều kiện `used_at IS NULL` (trong `CompleteAsync`) → đỏ `Hai_request_dat_mat_khau_cung_link_cung_luc_dung_1_lan_200_1_lan_410` (`Expected: [OK, Gone], Actual: [OK, OK]`).
  3. Tạo phiên sau commit (đẩy `sessions.CreateAsync` sau `CommitAsync`) → đỏ `Loi_khi_tao_phien_moi_thi_khong_doi_mat_khau_giu_phien_cu_va_link_dung_lai_duoc` (`PasswordHash` đã bị đổi).
  4. Bỏ `HoldClaimAsync` trong `ResetPasswordEmail.ComposeAsync` (giữ `_ = outbox;` để không kẹt CS9113) → đỏ `Mat_quyen_giu_viec_truoc_khi_composer_vao_transaction_khong_tao_token_khong_vo_hieu_token_cu_va_khong_gui` (`Assert.Single() Failure: The collection contained 2 items`, token cũ bị đổi hạn thành `10:00:00`).
  5. Không xóa `login_lockouts` (`db.LoginLockouts...ExecuteDeleteAsync`) → đỏ `TC03d_Sau_khi_dat_lai_dang_nhap_tu_IP_bi_khoa_bang_mat_khau_moi_200_mat_khau_cu_401` (`Expected: Unauthorized, Actual: Locked`).
- **Lỗi thật tìm thấy & đã sửa:** `PasswordResetTests` lần chạy đầu đỏ `TC48`/`Yeu_cau_2_link_lien_tiep` (`Expected: 1, Actual: 2`) do 3 test trước để sót dòng `Queued` trên DB chung của class; `TC152` từng dính timeout tạm khi máy ngủ (chạy lại 22/22 và 2 lần cả bộ 336/336 đều xanh). Đã ghi vào `AGENTS.md` và mục 6 `docs/ky-thuat/04d-dat-lai-mat-khau.md`.
- **Script kiểm (chạy với `$env:PYTHONIOENCODING='utf-8'`):**
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi`.
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi`.
  - `python scripts/kiem-api.py` → `Kết quả kiểm spec API: 0 lỗi`.
  - `python ../test-tooling/scripts/kiem-tc.py` → `Kết quả đối chiếu test case: 0 lỗi` *(lưu ý: script lấy `root = Path(__file__).resolve().parents[1]` trỏ vào `../test-tooling`, nên chỉ thống kê 146 TC trong `../test-tooling`)*.
  - `python ../test-tooling/scripts/kiem-trich-dan.py docs/ky-thuat/04d-dat-lai-mat-khau.md` → `Kết quả kiểm trích dẫn: 22 trích dẫn, 0 lỗi`.
- **Lưu ý phụ:** tách `IsWithinBr24Async` trong `SignupService.cs` làm dời dòng sau dòng 84 (tài liệu `04c1-yeu-cau-dang-ky.md` nằm ngoài mục 5 nên chưa sửa).

### Claude review độc lập (22/12/2026)
- **Chạy lại:** build `-warnaserror` 0 cảnh báo; `dotnet format` sạch; cả bộ 336/336 test, 2 lần.
- **Thử ngược thêm 2 lần, đều đỏ đúng chỗ:**
  - Composer không vô hiệu link cũ → `Yeu_cau_2_link_lien_tiep_L1_bi_vo_hieu_410_L2_con_han_200_va_email_vi_en`.
  - Hoàn tất vẫn nhận link đúng mốc 30:00 → `TC49_Link_dat_lai_bien_thoi_gian_29_59_200_30_00_410_30_01_410`.
- **Soát code:**
  - Đánh dấu mọi refresh token cũ là đã dùng không kích hoạt nhầm báo động dùng lại, vì `SessionService.RefreshAsync` kiểm phiên đã thu hồi trước (trả `Expired`).
  - Composer giữ quyền xử lý email (`HoldClaimAsync`) trước khi vô hiệu token cũ, đúng ADR-0008.
  - Token sinh bằng `RandomNumberGenerator`, DB chỉ lưu SHA-256; đường dẫn có token bị che thành `/***` trong log (TC-161).
- **Phiếu sai 2 chỗ (lỗi của Claude, đã sửa):**
  - Mục 4 ghi thêm bước giới hạn IP mà spec không có (agy hỏi đúng ở câu 3).
  - Mục 7 chỉ kiểm trích dẫn của 04d, nên 14 trích dẫn ở 04a, 04b, 04c1 bị code 4d làm lệch mà không ai thấy. Claude sửa bằng `kiem-trich-dan.py --sua` và đọc lại tay dòng 125 của 04c1 (hàm đếm BR-24 tách thành `IsWithinBr24Async`, khoảng trích vẫn đúng).

### Review đợt 2 (agy + Claude, 22/12/2026)
- **A. `PasswordResetEndpoints.cs` + `PasswordResetTests.cs`:** `Trim()` token trước khi validate và truyền xuống `CompleteAsync` (và `CheckLinkAsync` ở `GET /api/auth/password-reset/links/{token}`). Đổi `ValidateComplete` nhận `trimmedToken` kiểm `IsNullOrEmpty`. Thêm test `Token_kem_khoang_trang_dau_cuoi_van_dat_lai_mat_khau_duoc_200` (gồm token chỉ khoảng trắng `400`, `GET` có `%20` `200`, `complete` kèm khoảng trắng `200`, đăng nhập mật khẩu mới `200`).
- **B. `PasswordResetService.cs:61`:** sửa comment `FR-12` → `FR-09` (hủy yêu cầu xóa tài khoản `PendingDeletion`).
- **C. `docs/ky-thuat/04d-dat-lai-mat-khau.md`:** thống nhất ví dụ xuyên suốt (mốc `10:07` tạo L3 làm L2 chết, hạn `10:37`; mốc `10:10` ở mục 1 và mục 4.3 dùng L3); đổi `FR-12` → `FR-09`; thay "vé" bằng `token hoàn tất` (`completion token`); giữ ghi chú "quyết định Lộc duyệt 22/12/2026" đúng 1 lần ở quy tắc nghiệp vụ; cập nhật số test (`22` → `23`) và dòng trích dẫn `PasswordResetEndpoints.cs:120`; thêm 2 dòng vào mục 6 ("Token không `Trim` khoảng trắng đầu/cuối", "Ví dụ xuyên suốt tự mâu thuẫn").
- **D. Phiếu `4d-dat-lai-mat-khau.md`:** đổi `FR-12` → `FR-09` (mục 4 và mục 9 câu 2); bổ sung mục review đợt 2 này.
- **E. `AGENTS.md`:** thêm 1 dòng Nhật ký sửa lỗi cho lỗi token không `Trim` (cách phòng: mọi chuỗi người dùng nhập/copy đều `Trim()` ở endpoint).
- **Kết quả kiểm thật:**
  - `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)`.
  - `dotnet format --verify-no-changes` → exit 0.
  - Thử ngược (bỏ `Trim()` khi truyền vào `CompleteAsync`): `Token_kem_khoang_trang_dau_cuoi_van_dat_lai_mat_khau_duoc_200` đỏ tại dòng 1030 (`Expected: OK, Actual: Gone`, `POST /api/auth/password-reset/complete trả 410`). Đã trả lại `token`.
  - `dotnet test` lần 1 → `Passed! total: 337, failed: 0, succeeded: 337, skipped: 0, duration: 26s 129ms`.
  - `dotnet test` lần 2 → `Passed! total: 337, failed: 0, succeeded: 337, skipped: 0, duration: 28s 652ms`.
  - `python ../test-tooling/scripts/kiem-trich-dan.py` → `Kết quả kiểm trích dẫn: 248 trích dẫn, 0 lỗi`.
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi`.
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi`.
  - `python scripts/kiem-api.py` → `Kết quả kiểm spec API: 0 lỗi`.
  - `python C:/Users/qhung/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/04d-dat-lai-mat-khau.md` → `Kết quả docs/ky-thuat/04d-dat-lai-mat-khau.md: 0 lỗi, 0 cảnh báo`.

### Review đợt 3 (22/12/2026)
- **A. `PasswordResetService.cs`:** thêm `ExecuteSqlAsync` tham số hóa trong cùng transaction `CompleteAsync` (sau vô hiệu `one_time_tokens`, trước `sessions.CreateAsync`) cập nhật `email_outbox` có `user_id = row.UserId`, `kind = 'reset_password'`, `status IN ('queued', 'deferred')` thành `status = 'expired', content_sealed = NULL` (khớp `EmailDispatcher.cs:55-63`, bảng không có cột `updated_at`). Dùng `ExecuteSqlAsync` thay vì tham chiếu `EmailStatus` trực tiếp để giữ ranh giới module ADR-0001 (`ModuleBoundaryTests`: `EmailStatus` nằm trong `Platform`, không nằm trong `.Contracts`). Không đụng dòng `sending`; đã ghi chú khoảng hở nhỏ nếu worker đã nhận việc trước lúc commit nhưng chưa sinh token.
- **B. `PasswordResetTests.cs`:**
  - Mở rộng `Loi_khi_tao_phien_moi_thi_khong_doi_mat_khau_giu_phien_cu_va_link_dung_lai_duoc`: xin thêm email đặt lại thứ 2 ở `Queued`; lỗi khi tạo phiên thì vẫn `Queued`; thử lại thành công thì chuyển `Expired` và xóa `ContentSealed`.
  - Thêm `Hoan_tat_dat_lai_huy_email_dat_lai_cho_gui_Queued_va_Deferred_worker_khong_gui_them`: cả `Queued` lẫn `Deferred` (có `ContentSealed`) đều thành `Expired`, `ContentSealed = null`; chạy worker 1 lượt không gửi thêm email nào và không tạo token đặt lại mới.
  - Thêm `Hoan_tat_dat_lai_khong_huy_email_cua_user_khac_loai_khac_hoac_dang_gui`: dòng `ResetPassword` `Queued` của user khác, `TokenReuseAlert` `Queued`, `NewDevice` `Deferred` và `ResetPassword` `Sending` (giữ nguyên `ClaimedUntil`) của cùng user đều không bị đổi.
- **C. `docs/ky-thuat/04d-dat-lai-mat-khau.md`:** cập nhật mục 0, sơ đồ và bảng mục 2, số test mục 3 (`23` → `25`), kỹ thuật 4.4 (bước hủy email chờ gửi, `ExecuteSqlAsync`, khoảng hở `sending`, ví dụ có số), số dòng trích dẫn `PasswordResetService.cs`, và thêm dòng lỗi vào mục 6 ("Hoàn tất vẫn để email đặt lại chờ gửi phát hành link mới", phát hiện ở review của agy).
- **D. Phiếu `4d-dat-lai-mat-khau.md`:** thêm câu hỏi 5 ở mục 9 và mục Review đợt 3 này ở mục 10.
- **E. `AGENTS.md`:** thêm 1 dòng Nhật ký sửa lỗi (cách phòng: khi một thao tác làm vô hiệu token, xét cả việc còn chờ trong outbox sẽ sinh token mới).
- **F. `docs/api/xac-thuc/dat-lai-mat-khau.md`:** thêm 1 đoạn ngắn trong `## Overview` nêu việc hủy dòng `email_outbox` `queued`/`deferred` sang `expired` (không đụng `sending`), giữ nguyên template 7 mục.
- **Kết quả kiểm thật:**
  - `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)`.
  - `dotnet format --verify-no-changes` → exit 0.
  - Thử ngược (tạm bỏ câu `UPDATE email_outbox` trong `CompleteAsync`, chạy `dotnet test -- --filter-class LearnOps.Api.Tests.PasswordResetTests`) → `Failed! total: 25, failed: 4, succeeded: 21`: `Loi_khi_tao_phien_moi_thi_khong_doi_mat_khau_giu_phien_cu_va_link_dung_lai_duoc` (`Expected: Expired, Actual: Queued`, dòng 834) và `Hoan_tat_dat_lai_huy_email_dat_lai_cho_gui_Queued_va_Deferred_worker_khong_gui_them` (`Expected: Expired, Actual: Queued`, dòng 885); kèm 2 test sau (`HIBP_lo_...`, `TC152_...`) đỏ dây chuyền `Expected: 1, Actual: 2` vì dòng `Queued` chưa hủy bị worker gửi nhầm. Đã trả lại code gốc.
  - `dotnet test` lần 1 → `Passed! total: 339, failed: 0, succeeded: 339, skipped: 0, duration: 31s 542ms`.
  - `dotnet test` lần 2 → `Passed! total: 339, failed: 0, succeeded: 339, skipped: 0, duration: 32s 608ms`.
  - `python ../test-tooling/scripts/kiem-trich-dan.py` → `Kết quả kiểm trích dẫn: 248 trích dẫn, 0 lỗi`.
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi`.
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi`.
  - `python scripts/kiem-api.py` → `Kết quả kiểm spec API: 0 lỗi`.
  - `python C:/Users/qhung/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/04d-dat-lai-mat-khau.md` → `Kết quả docs/ky-thuat/04d-dat-lai-mat-khau.md: 0 lỗi, 0 cảnh báo`.

### Review đợt 3b – Phương án A (22/12/2026)
- **Lý do sửa thêm `IEmailOutbox.cs`, `EmailOutbox.cs`, `SessionTests.cs`:** đổi sang hợp đồng `IEmailOutbox` theo ADR-0001, review Claude + agy.
- **Thay đổi code:**
  - `IEmailOutbox.cs`: thêm `Task<int> CancelPendingAsync(Guid userId, EmailKind kind, CancellationToken cancellationToken)` kèm XML doc ngắn (chỉ hủy `queued`/`deferred`, không đụng `sending`; chạy trong transaction hiện tại của `DbContext` scoped).
  - `EmailOutbox.cs`: cài bằng `db.EmailOutbox.Where(...).ExecuteUpdateAsync` có kiểu (`Status = EmailStatus.Expired`, `ContentSealed = null`), giống `EmailDispatcher`.
  - `PasswordResetService.cs`: bỏ `ResetPasswordKindText` và SQL thuần, gọi `emailOutbox.CancelPendingAsync(row.UserId, EmailKind.ResetPassword, cancellationToken)`; giữ nguyên comment khoảng hở dòng `sending`.
  - `SessionTests.cs`: cập nhật mock `RejectEmailOutbox` thêm `CancelPendingAsync`. Không có mock/cài đặt `IEmailOutbox` nào khác trong `apps/api`.
- **Thay đổi tài liệu:** `docs/ky-thuat/04d-dat-lai-mat-khau.md` bổ sung mục `IEmailOutbox.cs:21-25` và `EmailOutbox.cs:45-54` ở mục 3, cập nhật mục 4.4 nhắc hàm mới ở `Platform`, và cập nhật tay toàn bộ khoảng dòng `PasswordResetService.cs` sau khi bỏ `ResetPasswordKindText` (vì `kiem-trich-dan.py` bỏ qua dòng chưa commit).
- **Kết quả kiểm thật:**
  - `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)`.
  - `dotnet format --verify-no-changes` → exit 0.
  - Thử ngược (bỏ `|| x.Status == EmailStatus.Deferred` trong `EmailOutbox.CancelPendingAsync`, chạy `dotnet test -- --filter-class LearnOps.Api.Tests.PasswordResetTests`) → `Failed! total: 25, failed: 1, succeeded: 24, skipped: 0, duration: 30s 548ms`: `Hoan_tat_dat_lai_huy_email_dat_lai_cho_gui_Queued_va_Deferred_worker_khong_gui_them` (`Expected: Expired, Actual: Deferred`, `PasswordResetTests.cs:889`). Đã trả lại code gốc.
  - `dotnet test -- --filter-class LearnOps.Api.Tests.ModuleBoundaryTests` → `Passed! total: 1, failed: 0, succeeded: 1, skipped: 0, duration: 5s 156ms`.
  - `dotnet test` lần 1 → `Passed! total: 339, failed: 0, succeeded: 339, skipped: 0, duration: 27s 446ms`.
  - `dotnet test` lần 2 → `Passed! total: 339, failed: 0, succeeded: 339, skipped: 0, duration: 28s 882ms`.
  - `python F:/learnops/scripts/kiem-trich-dan.py` *(do không còn `../test-tooling/scripts/kiem-trich-dan.py` và worktree không có `scripts/kiem-trich-dan.py`)* → `Kết quả kiểm trích dẫn: 252 trích dẫn, 0 lỗi`.
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi`.
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi`.
  - `python scripts/kiem-api.py` → `Kết quả kiểm spec API: 0 lỗi`.
  - `python C:/Users/qhung/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/04d-dat-lai-mat-khau.md` → `Kết quả docs/ky-thuat/04d-dat-lai-mat-khau.md: 0 lỗi, 0 cảnh báo`.

