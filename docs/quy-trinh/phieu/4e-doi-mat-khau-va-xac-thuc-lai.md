# Phiếu 4e – Đổi mật khẩu và xác thực lại

Nhánh: `feat/api-password-change` · Worktree: `F:/learnops/.worktrees/feat-api-password-change` · Người làm: agy · Người review: Claude · Trạng thái: Chờ làm

## 1. Mục tiêu
Người dùng đang đăng nhập đổi được mật khẩu bằng mật khẩu cũ. Nếu lần xác thực gần nhất đã quá 10 phút thì phải xác thực lại bằng mật khẩu trước. Đổi xong thì mọi phiên khác bị thu hồi, phiên hiện tại vẫn dùng tiếp. Sai mật khẩu ở cả hai API tính chung bộ đếm khóa với đăng nhập.

## 2. Nguồn bắt buộc đọc
- Spec API: `docs/api/xac-thuc/doi-mat-khau.md`, `docs/api/xac-thuc/xac-thuc-lai.md`, mục "Lỗi chung" trong `docs/api/README.md`.
- SRS: FR-10 (tiêu chí đổi mật khẩu, UC-03 A1), FR-12 (xác thực lại, UC A1), BR-01 (độ dài 8–128), BR-03 (HIBP), BR-46 không áp dụng (không có Turnstile ở hai API này).
- Test case: TC-50, TC-60, TC-127 (phần API), TC-149, TC-152 trong `docs/test-cases-dot-1.md`.
- ERD: `sessions` (`auth_time`, `revoked_at`, `revoke_reason`), `refresh_tokens`, `login_lockouts`, `users` (`password_hash`, `security_stamp`).
- ADR: ADR-0001 (module chỉ gọi nhau qua `Contracts/`), ADR-0003 (phiên kiểm ở DB mỗi request).
- Code mẫu, làm theo chứ không viết lại:
  - `Modules/Accounts/Login/LoginService.cs` và `LoginLockoutService.cs`: kiểm khóa, ghi lần sai, xóa bộ đếm, băm giả khi không có hash.
  - `Modules/Accounts/PasswordReset/PasswordResetService.cs`: HIBP fail open, băm ngoài transaction, thu hồi phiên theo thứ tự `sessions` → `refresh_tokens`.
  - `Modules/Accounts/Sessions/SessionEndpoints.cs` (đăng xuất): lấy `userId`, `sessionId` bằng `SessionAuthentication.TryGetIds`.
  - `apps/api/tests/LearnOps.Api.Tests/PasswordResetTests.cs`: host DB riêng, đồng hồ giả, HIBP giả, interceptor gây lỗi.
- Nhật ký sửa lỗi: chạy `python scripts/nhat-ky-sua-loi.py --phong` và áp dụng mọi dòng liên quan. Chú ý các dòng của 4b về rehash ghi đè hash mới và về trạng thái giả dùng chung giữa test.

## 3. Phạm vi
**Làm:**
- `POST /api/auth/reauthenticate`: kiểm mật khẩu, cập nhật `sessions.auth_time` của phiên hiện tại.
- `POST /api/auth/password/change`: đổi mật khẩu, thu hồi mọi phiên khác, giữ phiên hiện tại.
- Mã lỗi mới `403 reauth_required` (đã có trong bảng mã của `docs/api/README.md`, chưa có trong code).

**Không làm (để phiếu sau):**
- Hộp thoại xác thực lại ở trình duyệt và BFF (TC-127 phần giao diện): thuộc phiếu Web.
- Liên kết/gỡ phương thức đăng nhập, xóa tài khoản (đợt 2 và FR-09): chỉ dùng lại hàm kiểm 10 phút làm ở phiếu này.
- Email báo đã đổi mật khẩu: SRS đợt 1 không yêu cầu.

## 4. Quyết định kỹ thuật đã chốt
agy không tự đổi các điểm dưới. Thấy điểm nào sai với spec thì dừng, ghi vào mục 9.

1. **Kiểm 10 phút bằng `sessions.auth_time` trong DB, không bằng claim `auth_time` trong access token.** Access token sống 5 phút và mang `auth_time` lúc cấp. Sau khi xác thực lại, token đang dùng vẫn mang giá trị cũ. Đọc DB theo `sid` thì xác thực lại có hiệu lực ngay, không cần cấp token mới.
2. **Mốc 10 phút:** `now − auth_time ≤ 10:00` thì được làm; `> 10:00` thì `403 reauth_required`. Spec ghi "quá 10 phút", nên đúng 10:00 vẫn được. Đặt hằng số và hàm kiểm ở `Modules/Accounts/Sessions/ReauthPolicy.cs` (`MaxAge = 10 phút`, `IsRecentAsync(db, sessionId, now, ct)`) để đợt 2 dùng lại.
3. **Xác thực lại thành công:** `UPDATE sessions SET auth_time = now WHERE id = sid AND user_id = sub AND revoked_at IS NULL`. Không cấp token mới, không đụng phiên khác. Xóa bộ đếm sai của cặp email + IP, giống đăng nhập thành công.
4. **Bộ đếm và khóa:** dùng nguyên `LoginLockoutService` với khóa là email của user lấy từ DB (không lấy từ request) và IP đã chuẩn hóa như đăng nhập (IPv4-mapped về IPv4). Đủ 5 lần sai liên tiếp thì khóa 15 phút cho cặp email + IP; đang khóa thì trả 423 kể cả khi gõ đúng. Phiên hiện tại vẫn gọi các API khác bình thường.
5. **Thứ tự kiểm của đổi mật khẩu** đúng activity diagram của spec:
   1. Quá 10 phút → `403 reauth_required`.
   2. `newPassword` thiếu hoặc ngoài 8–128 ký tự, `currentPassword` thiếu → `400 validation_failed` (lỗi theo trường).
   3. Cặp email + IP đang khóa → `423 locked` + `retryAfterSeconds`.
   4. `currentPassword` sai → ghi một lần sai, trả `400 validation_failed` với lỗi ở trường `currentPassword`.
   5. HIBP báo lộ → `400 password_pwned`. HIBP lỗi → cho qua và log cảnh báo (BR-03, như 4c2, 4d).
   6. Đổi mật khẩu → `204`.
6. **Thứ tự kiểm của xác thực lại:** thiếu `password` → `400 validation_failed`; đang khóa → `423`; sai → ghi lần sai, `401 invalid_credentials`; đúng → `204`.
7. **Ghi khi đổi mật khẩu:** băm mật khẩu mới **trước** khi mở transaction. Trong một transaction:
   - `UPDATE users SET password_hash = mới, security_stamp = mới, updated_at = now WHERE id = sub AND password_hash = <hash vừa kiểm>`. Điều kiện hash là bài học rehash của 4b: request khác đổi hash giữa chừng thì không ghi đè.
   - Cập nhật 0 dòng (request khác đã đổi trước) → rollback, trả `400 validation_failed` ở `currentPassword`, **không** ghi lần sai.
   - Thu hồi mọi phiên khác của user (`revoked_at = now`, `revoke_reason = PasswordChanged`, `id <> sid`) rồi đánh dấu refresh token của các phiên đó đã dùng. Giữ thứ tự `sessions` → `refresh_tokens` như `SessionService`.
   - Xóa bộ đếm sai của cặp email + IP hiện tại.
8. **Tài khoản không có `password_hash`** (đợt 1 chưa có, đợt 2 có Google): xử lý như sai mật khẩu và chạy băm giả như `LoginService` để thời gian phản hồi không khác.
9. **Mã lỗi mới:** `ApiError.ReauthRequired` (403, `reauth_required`), tiêu đề vi/en trong `ErrorTexts.resx` theo đúng bảng của `docs/api/README.md`. `kiem-api.py` phải 0 lỗi.
10. **Giới hạn tần suất:** dùng giới hạn ghi chung 60 lần/phút sẵn có. Không thêm policy riêng.
11. **Log:** không ghi mật khẩu, email, IP đầy đủ. Ghi cảnh báo khi HIBP lỗi và khi khóa.

## 5. File được sửa / tạo
- Tạo `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/ReauthPolicy.cs`.
- Tạo `apps/api/src/LearnOps.Api/Modules/Accounts/Reauthentication/` (service, endpoint, model).
- Tạo `apps/api/src/LearnOps.Api/Modules/Accounts/PasswordChange/` (service, endpoint, model).
- Sửa `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs`, `ErrorTexts.resx`, `ErrorTexts.en.resx`.
- Sửa `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs`, `apps/api/src/LearnOps.Api/Program.cs` (đăng ký service, map endpoint).
- Tạo `apps/api/tests/LearnOps.Api.Tests/ReauthenticationTests.cs`, `PasswordChangeTests.cs`.
- Tạo `docs/ky-thuat/04e-doi-mat-khau-va-xac-thuc-lai.md`; thêm dòng 7 vào bảng chức năng `docs/ky-thuat/README.md`.
- Tạo file trong `docs/quy-trinh/nhat-ky-sua-loi/` cho mỗi lỗi thật đã sửa.
- Sửa phiếu này: điền cột Tên test ở 6.1, mục 9, mục 10.

## 6. Test phải có
Test tích hợp trên Postgres thật, tất định (đồng hồ giả, không `sleep`).

**Xác thực lại**

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| – | Đúng mật khẩu | 204; `auth_time` của phiên này = now; phiên khác của cùng user không đổi |
| – | Sai mật khẩu | 401 `invalid_credentials`; bộ đếm +1 |
| – | Sai lần 5 | 401 và khóa 15 phút; lần 6 gõ đúng → 423 + `retryAfterSeconds` = 900 |
| – | Bộ đếm chung: sai 3 lần ở đăng nhập, 2 lần ở xác thực lại (cùng email + IP) | Lần 5 khóa; đăng nhập đúng từ IP đó → 423 |
| – | 4 lần sai rồi đúng | 204; bộ đếm về 0; sai tiếp → bộ đếm 1, không khóa |
| TC-149 d | Hết khóa (đúng 15:00) rồi sai 1 lần, sau đó đúng | Lần sai 401, không khóa lại; lần đúng 204 |
| – | Thiếu `password` | 400 `validation_failed` |
| – | Phiên đã thu hồi gọi API | 401 hết phiên |

**Đổi mật khẩu**

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| TC-60 | Đăng nhập 11 phút trước, đổi mật khẩu | 403 `reauth_required`; xác thực lại 204; gửi lại đúng request đổi → 204 |
| – | Access token cấp trước khi xác thực lại (claim `auth_time` cũ) | Sau xác thực lại vẫn đổi được (đọc DB, quyết định 1) |
| TC-50 | Đăng nhập ở 2 trình duyệt; ở trình duyệt 1 đổi với mật khẩu cũ sai rồi đúng | Lần sai 400 lỗi ở `currentPassword`; lần đúng 204; trình duyệt 2: refresh bị từ chối, access token bị từ chối; trình duyệt 1 vẫn gọi API và refresh được; đăng nhập mật khẩu mới 200, mật khẩu cũ 401 |
| TC-149 a–c | Sai mật khẩu cũ 5 lần, lần 6 đúng; rồi đăng nhập từ IP 1 và IP 2; rồi gọi API khác bằng phiên hiện tại | 5 lần đầu 400, lần 6 423; IP 1 423, IP 2 đăng nhập được; phiên hiện tại vẫn dùng được |
| TC-152 | Mật khẩu mới 7, 8, 128, 129 ký tự | 7, 129: 400 `validation_failed`, mật khẩu không đổi; 8, 128: 204 |
| – | HIBP báo lộ | 400 `password_pwned`; mật khẩu không đổi; bộ đếm không tăng |
| – | HIBP lỗi | 204; có log cảnh báo |
| – | Thứ tự: quá 10 phút và mật khẩu mới 7 ký tự | 403 (kiểm 10 phút trước) |
| – | Thứ tự: đang khóa và mật khẩu mới 7 ký tự | 400 (độ dài trước khóa) |
| – | Thứ tự: đang khóa và mật khẩu cũ đúng | 423; mật khẩu không đổi |
| – | Đổi thành công khi bộ đếm đang 4 | Bộ đếm về 0 |
| – | Phiên khác sau khi đổi | `revoked_at` = now, `revoke_reason` = `PasswordChanged`; refresh token của chúng có `used_at` |
| – | Hai request đổi cùng lúc, cùng phiên, cùng mật khẩu cũ đúng | Đúng một 204, một 400 ở `currentPassword`; hash trong DB là một trong hai mật khẩu mới; bộ đếm không tăng |
| – | Lỗi khi thu hồi phiên (interceptor) | 500; mật khẩu không đổi; phiên khác còn nguyên |
| – | Thiếu `currentPassword` hoặc `newPassword` | 400 `validation_failed` đúng trường |
| – | Log của mọi request trên | Không chứa mật khẩu, email, IP đầy đủ |

### 6.1 Bảng mốc biên (bắt buộc, điền cột Tên test)

| Quy tắc | Dưới ngưỡng | Đúng ngưỡng | Vượt ngưỡng | Biên thời gian (t−1s, t, t+1s) | Tên test |
|---|---|---|---|---|---|
| Cửa sổ xác thực 10 phút | 9:59 → 204 | 10:00 → 204 | 10:01 → 403 | auth_time + 9:59 / 10:00 / 10:01 | |
| Độ dài mật khẩu mới (BR-01) | 7 → 400 | 8 và 128 → 204 | 129 → 400 | – | |
| Số lần sai trước khi khóa | 4 → 400/401, chưa khóa | 5 → khóa | lần 6 → 423 | – | |
| Thời gian khóa 15 phút | 14:59 → 423 | 15:00 → hết khóa | 15:01 → hết khóa | locked_until −1s / = / +1s | |
| Bộ đếm reset khi thành công | 4 sai + đúng → 0 | – | – | – | |
| Bộ đếm chung đăng nhập + xác thực lại + đổi | 3 + 1 → chưa khóa | 3 + 2 → khóa | – | – | |
| Đồng thời: 2 request đổi | – | đúng 1 thắng | – | – | |
| Chuẩn hóa IP | IPv4 và `::ffff:IPv4` chung một bộ đếm | – | – | – | |

Nhóm không áp dụng: lịch (không có mốc theo ngày), hai trần cùng chạm (chỉ một trần), cấu hình (không có cấu hình mới), dữ liệu có sẵn (bảng đã có từ migration trước, không thêm cột).

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test   # chạy 2 lần liền
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api       # phải báo không có thay đổi
dotnet test -- --coverage --coverage-output-format cobertura --coverage-output "$(pwd)/TestResults/coverage.cobertura.xml"
python ../../scripts/tom-tat-bao-phu.py TestResults/coverage.cobertura.xml --chi PasswordChange --chi Reauthentication
dotnet stryker --mutate "**/PasswordChange/PasswordChangeService.cs"
cd ../..
PYTHONIOENCODING=utf-8 python scripts/kiem-tai-lieu.py
PYTHONIOENCODING=utf-8 python scripts/doi-chieu-kien-truc.py
PYTHONIOENCODING=utf-8 python scripts/kiem-api.py
PYTHONIOENCODING=utf-8 python scripts/kiem-tc.py
PYTHONIOENCODING=utf-8 python scripts/kiem-trich-dan.py          # quét MỌI tài liệu, phải 0 lỗi
PYTHONIOENCODING=utf-8 python scripts/nhat-ky-sua-loi.py > /dev/null
python ~/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/04e-doi-mat-khau-va-xac-thuc-lai.md
```

**Thử ngược (cài lỗi → đúng test đỏ → trả code, ghi kết quả ở mục 10):**
1. Đọc claim `auth_time` thay cho DB → test "access token cấp trước khi xác thực lại" đỏ.
2. Đổi `≤ 10:00` thành `< 10:00` → test mốc 10:00 đỏ.
3. Bỏ `id <> sid` khi thu hồi phiên → TC-50 (trình duyệt 1 vẫn dùng được) đỏ.
4. Bỏ điều kiện `password_hash = <hash vừa kiểm>` → test hai request đồng thời đỏ.
5. Bỏ xóa bộ đếm khi xác thực lại thành công → test "4 lần sai rồi đúng" đỏ.

## 8. Tiêu chí xong
- Đủ test mục 6, bảng 6.1 điền đủ Tên test, lệnh mục 7 qua, 5 lần thử ngược đỏ đúng chỗ.
- Báo cáo có dòng/nhánh chưa chạy của file phiếu kèm lý do, mutant Stryker còn sống và cách xử lý.
- Tài liệu `docs/ky-thuat/04e-doi-mat-khau-va-xac-thuc-lai.md` theo `_mau.md` mục 0–9 và skill `viet-tai-lieu`: một ví dụ xuyên suốt có giờ và số lần; mỗi kỹ thuật đủ 5 ý; câu ≤ 30 từ; `kiem-van-ban.py` 0 lỗi.
- Mỗi lỗi thật đã sửa có một file trong `docs/quy-trinh/nhat-ky-sua-loi/` và một dòng ở mục 6 tài liệu.
- Không sửa file ngoài mục 5, hoặc đã ghi lý do ở mục 9.

## 9. Câu hỏi
1. **(Claude tạm chọn, chờ Lộc)** Mật khẩu mới trùng mật khẩu hiện tại: spec không nói. Tạm chọn **cho phép** (không thêm mã lỗi ngoài spec). Nếu Lộc muốn chặn thì sửa spec trước rồi mới code.
2. **(Claude tạm chọn, chờ Lộc)** Tài khoản đang chờ xóa (`PendingDeletion`) gọi hai API này: FR-09 chưa làm nên chưa có màn "Hủy yêu cầu xóa". Tạm chọn **không chặn ở phiếu này**; phiếu FR-09 sẽ quyết API nào bị chặn khi chờ xóa.

## 10. Kết quả review
(Claude ghi: phát hiện, mức độ, đã sửa chưa)
