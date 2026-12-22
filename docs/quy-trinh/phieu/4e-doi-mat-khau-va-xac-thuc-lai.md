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
| Cửa sổ xác thực 10 phút | 9:59 → 204 | 10:00 → 204 | 10:01 → 403 | auth_time + 9:59 / 10:00 / 10:01 | `Bien_cua_so_10_phut_9_59_va_10_00_tra_204_10_01_tra_403` |
| Độ dài mật khẩu mới (BR-01) | 7 → 400 | 8 và 128 → 204 | 129 → 400 | – | `TC152_Mat_khau_moi_7_129_tra_400_khong_doi_8_128_tra_204` |
| Số lần sai trước khi khóa | 4 → 400/401, chưa khóa | 5 → khóa | lần 6 → 423 | – | `Sai_lan_5_tra_401_va_khoa_15_phut_lan_6_go_dung_tra_423_retryAfterSeconds_900`; `TC149a_b_c_Sai_mat_khau_cu_5_lan_lan_6_dung_423_IP1_423_IP2_200_phien_hien_tai_van_dung_duoc` |
| Thời gian khóa 15 phút | 14:59 → 423 | 15:00 → hết khóa | 15:01 → hết khóa | locked_until −1s / = / +1s | `TC149d_Het_khoa_dung_15_00_va_15_01_sai_1_lan_khong_khoa_lai_roi_go_dung_204`; `TC149a_b_c_Sai_mat_khau_cu_5_lan_lan_6_dung_423_IP1_423_IP2_200_phien_hien_tai_van_dung_duoc` |
| Bộ đếm reset khi thành công | 4 sai + đúng → 0 | – | – | – | `Bon_lan_sai_roi_go_dung_tra_204_reset_bo_dem_sai_tiep_khong_khoa`; `Doi_thanh_cong_khi_bo_dem_dang_4_reset_bo_dem_ve_0` |
| Bộ đếm chung đăng nhập + xác thực lại + đổi | 3 + 1 → chưa khóa | 3 + 2 → khóa | – | – | `Bo_dem_chung_sai_3_lan_dang_nhap_va_2_lan_xac_thuc_lai_khoa_ca_dang_nhap`; `Bo_dem_chung_dang_nhap_xac_thuc_lai_va_doi_mat_khau_va_chuan_hoa_IPv4_mapped` |
| Đồng thời: 2 request đổi | – | đúng 1 thắng | – | – | `Hai_request_doi_mat_khau_cung_luc_dung_1_lan_204_1_lan_400_khong_tang_bo_dem` |
| Chuẩn hóa IP | IPv4 và `::ffff:IPv4` chung một bộ đếm | – | – | – | `Chuan_hoa_IPv4_va_IPv4_mapped_IPv6_chung_bo_dem_khoa`; `Bo_dem_chung_dang_nhap_xac_thuc_lai_va_doi_mat_khau_va_chuan_hoa_IPv4_mapped` |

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
3. **(Ghi nhận file ngoài mục 5)** Chạy `python scripts/kiem-trich-dan.py --sua` sửa **11 trích dẫn bị dời dòng** ở `docs/ky-thuat/04a-phien-va-token.md` (3), `04b-dang-nhap.md` (4), `04c1-yeu-cau-dang-ky.md` (1), `04d-dat-lai-mat-khau.md` (3) do thêm `using` và đăng ký DI/endpoint vào `AccountsSetup.cs` và `Program.cs`.
4. **(Ghi nhận môi trường/nhánh)** Trên nhánh `feat/api-password-change` tại `96cb07e`, file `scripts/nhat-ky-sua-loi.py` và thư mục `docs/quy-trinh/nhat-ky-sua-loi/` chưa tồn tại (nhật ký sửa lỗi của nhánh này vẫn nằm trong bảng của `AGENTS.md`). Không tự tạo script/thư mục ngoài phạm vi phiếu; đã đọc và áp dụng cột Cách phòng trong bảng Nhật ký sửa lỗi của `AGENTS.md`.

## 10. Kết quả review
### Báo cáo của agy
- **TDD (đỏ trước xanh sau):** tạo `ReauthenticationTests.cs` (13 test) và `PasswordChangeTests.cs` (19 test) trước khi viết code → `dotnet build` báo đúng 2 lỗi `CS0234` (thiếu namespace `PasswordChange` và `Reauthentication`).
- **Build & format (sau lần sửa cuối):**
  - `dotnet build -warnaserror` → `Build succeeded. 0 Warning(s) 0 Error(s)` (`2.47s`).
  - `dotnet format --verify-no-changes` → exit `0`.
- **EF migrations:** `dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api` → `No changes have been made to the model since the last migration.`
- **Chạy đủ bộ test 2 lần liền (sau lần sửa cuối, gồm cả phần siết assert sau Stryker):**
  - Lần 1: `Test run summary: Passed! total: 371, failed: 0, succeeded: 371, skipped: 0, duration: 39s 780ms`.
  - Lần 2: `Test run summary: Passed! total: 371, failed: 0, succeeded: 371, skipped: 0, duration: 37s 164ms`.
  - *(Trước khi siết 3 assert sau Stryker: cả 2 lần đều `371/371` — `35s 577ms` và `34s 480ms`.)*
- **Độ bao phủ Cobertura (`tom-tat-bao-phu.py`, `267/282` dòng = `94.7%` trên 7 file):**
  - `ReauthPolicy.cs`: `100.0%` dòng, `50.0%` nhánh — thiếu nhánh dòng `19(1/2)` (`authTime` null khi session không tồn tại hoặc đã thu hồi; `SessionAuthentication` đã chặn trước nên không đi vào qua HTTP).
  - `ReauthenticationEndpoints.cs`: `94.4%` dòng, `82.4%` nhánh — chưa chạy dòng `21-22` (`TryGetIds` false, bị framework chặn trước) và `48` (`Unauthenticated` fallback).
  - `PasswordChangeEndpoints.cs`: `95.5%` dòng, `85.0%` nhánh — chưa chạy dòng `21-22` (`TryGetIds` false) và `52` (`Unauthenticated` fallback).
  - `ReauthenticationService.cs`: `90.0%` dòng, `85.7%` nhánh — chưa chạy dòng `32-33` (`user is null`, khóa ngoại DB ngăn qua HTTP) và `66-68` (`updated == 0` khi phiên bị thu hồi giữa lúc kiểm mật khẩu và cập nhật `auth_time`).
  - `PasswordChangeService.cs`: `97.6%` dòng, `95.8%` nhánh — chưa chạy dòng `59-60` (`user is null`, khóa ngoại DB ngăn qua HTTP).
  - `ReauthenticationModels.cs`: `83.3%` dòng — dòng `17` (factory `Unauthenticated()`).
  - `PasswordChangeModels.cs`: `93.8%` dòng — dòng `33` (factory `Unauthenticated()`).
- **Stryker trên `PasswordChangeService.cs`:**
  - Lệnh: `dotnet stryker --mutate "**/PasswordChange/PasswordChangeService.cs" --test-case-filter "FullyQualifiedName~PasswordChangeTests"` (`7m52s`).
  - *(Lượt 1 không lọc test class treo hơn 10 phút ở `Capturing per-test coverage for 371 tests`; lượt 2 bọc dấu `'` trong `--mutate "['...']"` trên PowerShell tạo `0` mutant. Cả hai đã ghi vào mục 6 tài liệu học.)*
  - Kết quả: **`85.00%`**, `Killed: 51`, `Survived: 8`, `NoCoverage: 1`, `Timeout: 0`, `Errors: 0`.
  - Xử lý từng mutant sống / `NoCoverage`:
    - `L33:28` (`true`/`false` trên `IsIPv4MappedToIPv6`): **tương đương** — `LoginLockoutService` đã gọi `ClientIp.ToLimitKey(ip)` (có `MapToIPv4()`).
    - `L109:13` (xóa `await tx.RollbackAsync`): **tương đương** — `await using var tx` tự rollback khi dispose chưa commit.
    - `L59:9` (`NoCoverage`, khối `user is null`): **không chạm qua HTTP** vì `sessions` có FK tới `users` và `SessionAuthentication` đã kiểm phiên sống.
    - `L48:13` (`currentPasswordRequired || currentPasswordTooLong` → `&&`): **lỗ hổng assert thật** → đã siết `Thieu_currentPassword_hoac_newPassword_tra_400_dung_truong` kiểm đúng chuỗi `"Mật khẩu hiện tại không được để trống."` và `login_lockouts == 0`. Thử ngược đỏ (`Assert.Contains() Failure: Item not found in collection`).
    - `L66:13` và `L66:31` (xóa / rỗng chuỗi log cảnh báo khi đang tạm khóa `423`): **lỗ hổng assert thật** → đã siết `TC149a_b_c_...` kiểm log chứa `"đang tạm khóa"` sau lần 6. Thử ngược đỏ (`Assert.Contains() Failure: Filter not matched in collection`).
    - `L133:13` (`>=` → `<` và `!(...)`): **lỗ hổng assert thật** → đã siết `TC149a_b_c_...` kiểm các lần 1–4 không log `"khóa"` và lần 5 log `"Tạm khóa"`. Thử ngược đỏ (`Assert.DoesNotContain() Failure: Filter matched in collection`).
  - *(Chưa chạy lại Stryker vòng 2 sau khi siết 3 assert trên; đã xác minh bằng 3 lần thử ngược thủ công đều đỏ đúng chỗ và trả lại code gốc.)*
- **5 lần thử ngược bắt buộc (mục 7, đều đỏ đúng test rồi đã trả code gốc):**
  1. Đọc claim `auth_time` trong JWT thay cho DB → `Access_token_cap_truoc_khi_xac_thuc_lai_van_doi_mat_khau_duoc_vi_doc_DB` đỏ (`Expected: NoContent, Actual: Forbidden`).
  2. Đổi `<=` thành `<` trong `ReauthPolicy.cs` → `Bien_cua_so_10_phut_9_59_va_10_00_tra_204_10_01_tra_403` đỏ (`Expected: NoContent, Actual: Forbidden`).
  3. Bỏ `s.Id != sessionId` khi thu hồi phiên → `TC50_Doi_mat_khau_o_trinh_duyet_1_sai_roi_dung_thu_hoi_trinh_duyet_2_giu_trinh_duyet_1` đỏ (`Assert.Null() Failure: Expected: null, Actual: 2026-12-22T10:02:00.0000000+00:00`).
  4. Bỏ điều kiện `u.PasswordHash == user.PasswordHash` → `Hai_request_doi_mat_khau_cung_luc_dung_1_lan_204_1_lan_400_khong_tang_bo_dem` đỏ (`Expected: [NoContent, BadRequest], Actual: [NoContent, NoContent]`).
  5. Bỏ `lockouts.ResetAsync` trong `ReauthenticationService.cs` → `Bon_lan_sai_roi_go_dung_tra_204_reset_bo_dem_sai_tiep_khong_khoa` đỏ (`Expected: 0, Actual: 1`).
- **Script kiểm (chạy với `$env:PYTHONIOENCODING='utf-8'`):**
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi`.
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi` *(sau khi sửa 2 link ADR sai tên ở cuối `04e-doi-mat-khau-va-xac-thuc-lai.md`: `0001-tach-service.md`, `0004-truyen-ip-that.md`)*.
  - `python scripts/kiem-api.py` → `Kết quả kiểm spec API: 0 lỗi`.
  - `python scripts/kiem-tc.py` → `Test case còn hiệu lực: 146 · đã có test tự động: 44 (30%)` (`FR-10`: `4/4`, `FR-12`: `4/5`) — `Kết quả đối chiếu test case: 0 lỗi`.
  - `python scripts/kiem-trich-dan.py` → `Kết quả kiểm trích dẫn: 277 trích dẫn, 0 lỗi`.
  - `python ~/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/04e-doi-mat-khau-va-xac-thuc-lai.md` → `Kết quả docs/ky-thuat/04e-doi-mat-khau-va-xac-thuc-lai.md: 0 lỗi, 0 cảnh báo`.
  - `python scripts/nhat-ky-sua-loi.py`: **NOT RUN** (file chưa tồn tại trên nhánh `feat/api-password-change` tại `96cb07e`; xem mục 9 câu 4).

(Claude ghi: phát hiện, mức độ, đã sửa chưa)

### Claude review độc lập (22/12/2026)
Đã kiểm: đọc toàn bộ `PasswordChangeService`, `ReauthenticationService`, `ReauthPolicy`, hai endpoint, diff `ApiError`/resx/DI; tự chạy cả bộ test 3 lần (lần cuối 371/371, 0 lỗi); thử ngược thêm 2 lỗi ngoài 5 lần của agy, cả 2 đỏ đúng 1 test: (a) bỏ đánh dấu refresh token khi thu hồi phiên, (b) đưa kiểm 10 phút xuống sau kiểm độ dài. Đã đọc ví dụ xuyên suốt của 04e. Gitleaks chạy ở CI.

| # | Mức | Phát hiện | Đã sửa |
|---|---|---|---|
| 1 | P2 | `ReauthenticationEndpoints` chỉ chặn mật khẩu rỗng, không chặn trên 128 ký tự như đăng nhập và đổi mật khẩu (`login.password_max_length`). Mọi API nhận mật khẩu phải giới hạn độ dài trước khi băm. Thêm kiểm `> SignupPolicy.MaxPasswordLength` → 400 `validation_failed` ở trường `password`, kèm test 128 → đi tiếp, 129 → 400 và bộ đếm không tăng. | Chưa |
| 2 | P3 | 04e mục 4.3 dùng phân bổ lần sai "3 đăng nhập + 1 xác thực lại + 1 đổi mật khẩu", mâu thuẫn ví dụ xuyên suốt ở mục 1 ("3 đăng nhập + 2 đổi mật khẩu"). Chọn một cách (gợi ý: sửa mục 1 thành 3 + 1 + 1 để minh họa cả IPv4-mapped) và soát lại mọi mục dùng con số này. | Chưa |
| 3 | P3 | 04e mục 1: "access token cấp lúc `10:19`" cùng phút với lần xác thực lại `10:19`. Nói rõ token được làm mới **trước** khi xác thực lại; token làm mới **sau** đó sẽ mang `auth_time = 10:19` vì `SessionService` đọc `auth_time` từ DB khi cấp. | Chưa |
| 4 | – | Stryker chưa chạy lại sau khi siết 3 assert; agy đã thử ngược tay đúng 3 mutant đó. Chấp nhận, không cần chạy lại. | Không cần |
