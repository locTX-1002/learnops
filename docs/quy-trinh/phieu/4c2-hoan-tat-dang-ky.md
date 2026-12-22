# Phiếu 4c2 – Kiểm link, nhập mã và hoàn tất đăng ký

Nhánh: `feat/api-signup-complete` (xếp trên `feat/api-signup` của 4c1) · Worktree: `F:/learnops-wt/api-signup-complete` · Người làm: agy · Người review: Claude · Trạng thái: Xong phần code (Claude làm tiếp khi agy hết hạn mức), chờ agy soát lần hai 4c1 xong

## 1. Mục tiêu
Ba API còn lại của đăng ký: kiểm link (không tiêu thụ), nhập mã 6 số đổi lấy vé đặt mật khẩu, và hoàn tất (đặt mật khẩu, tạo tài khoản, tự đăng nhập). Dữ liệu đầu vào là các dòng `signup_requests` mà composer của 4c1 đã tạo.

## 2. Nguồn bắt buộc đọc
- Spec: `docs/api/xac-thuc/kiem-link-dang-ky.md`, `nhap-ma-dang-ky.md`, `hoan-tat-dang-ky.md` (toàn bộ, cả sơ đồ), `docs/api/README.md`
- SRS: FR-01, UC-01 (A3), BR-01, BR-02, BR-03, BR-37, BR-39, BR-40, BR-45, NFR-02, NFR-07
- ERD: `signup_requests` (đọc kỹ note các cột `code_*`, `completion_*`, `used_at`), `users`, `sessions`
- STRIDE `docs/bao-mat/stride-dang-nhap.md`; TC-161 (che token trên đường dẫn trong log)
- Code: `Modules/Accounts/Signup/*` (4c1), `Modules/Accounts/Login/*`, `Modules/Accounts/Sessions/*`, `Common/Http/*`, `Common/Logging/*`
- Tài liệu kỹ thuật `docs/ky-thuat/04c1-yeu-cau-dang-ky.md`

## 3. Phạm vi
**Làm:** `GET /api/auth/signup/links/{token}`, `POST /api/auth/signup/verify-code`, `POST /api/auth/signup/complete`; contract kiểm mật khẩu lộ (HIBP); giới hạn 30 lần/phút mỗi IP dùng chung cho các API dùng link, mã, vé; che token trên đường dẫn trong log.

**Không làm:** API đặt lại mật khẩu (4d, chỉ cần policy giới hạn dùng chung sẵn sàng cho 4d gắn vào); email chào mừng; BFF.

## 4. Quyết định kỹ thuật đã chốt
- **Giới hạn (BR-40):** policy `link-ip`, fixed window 30 lần/phút theo `ClientIp.ToLimitKey`, gắn vào cả 3 API (4d sẽ gắn thêm 2 API đặt lại). Thiếu IP: 500 như 4b.
- **Kiểm link (GET, không tiêu thụ):** tìm theo SHA-256 của token. Không có, quá `expires_at`, hoặc `used_at` có giá trị → 410 `link_expired` (một lỗi cho mọi trường hợp). Còn hạn nhưng `users` đã có email đó → 409 `already_registered`. Còn lại 200, `email` che theo mẫu spec (giữ 2 ký tự đầu phần tên, phần còn lại `***`, giữ nguyên tên miền; tên ngắn hơn 3 ký tự thì giữ 1 ký tự). Response có header `Referrer-Policy: no-referrer` (TC-130). GET không ghi gì vào DB.
- **Nhập mã (BR-45):**
  - `code` phải đúng 6 chữ số ASCII, sai dạng → 400 `validation_failed` (không tính lần sai). `email` như 4b.
  - Lấy dòng `signup_requests` **mới nhất** của email. Không có dòng nào → 410 `link_expired`.
  - `code_locked_until > now` → 423 `locked`, `retryAfterSeconds`.
  - Mã hết hạn (`code_expires_at <= now`), đã dùng (`completion_token_hash` khác null) hoặc dòng đã `used_at` → 410 `link_expired`, không tính lần sai.
  - So HMAC (khóa và công thức của 4c1) bằng `CryptographicOperations.FixedTimeEquals`.
  - Sai: **một câu UPDATE có điều kiện** trên dòng đó (gõ song song không vượt 5): tăng `code_attempts` và `code_fails_24h` (mở cửa sổ mới nếu `code_fails_since` null hoặc đã quá 24 giờ); đủ 5 thì `code_expires_at` = now (hủy mã) và `code_locked_until` = now + 15 phút; `code_fails_24h` đủ 10 thì `code_locked_until` = now + 24 giờ. Trả 400 `invalid_code` kèm `attemptsLeft` (= 5 − `code_attempts`); lần sai làm khóa (lần thứ 5, hoặc lần thứ 10 trong 24 giờ) trả 423 `locked` kèm `retryAfterSeconds`. Gõ mã cũ đã bị thay vẫn tính là sai (vì chỉ so với dòng mới nhất).
  - Đúng: vé `ct_` + base64url(32 byte), lưu SHA-256 vào `completion_token_hash`, `completion_expires_at` = now + 15 phút, bằng UPDATE có điều kiện `completion_token_hash IS NULL` (hai request đúng cùng lúc chỉ một bên nhận vé, bên kia 410). Trả 200.
  - Email đã có tài khoản: dòng của nó có hash ngẫu nhiên nên đi đúng các nhánh trên như email mới (TC-147), không cần nhánh riêng.
- **Hoàn tất:**
  - Cần đúng một trong `linkToken` / `completionToken`, sai → 400. Mật khẩu 8–128 ký tự (BR-01), sai → 400; kiểm dạng **trước** khi chạm DB nên link chưa bị dùng (TC-152).
  - Tìm dòng theo hash của link (`token_hash`, còn hạn `expires_at`) hoặc của vé (`completion_token_hash`, còn hạn `completion_expires_at`); không có, hết hạn, đã `used_at` → 410.
  - Kiểm mật khẩu lộ (BR-03) qua contract `IPwnedPasswordChecker` trong `Platform/Contracts`: bản cài gọi `GET https://api.pwnedpasswords.com/range/{5 ký tự đầu SHA-1}` với header `Add-Padding: true`, so phần đuôi không phân biệt hoa thường, bỏ dòng đếm 0 (padding). Timeout 3 giây; lỗi mạng, timeout, HTTP khác 200 → coi như chưa lộ, ghi log cảnh báo (TC-04b). Lộ → 400 `password_pwned`, link chưa bị dùng. Không gửi mật khẩu hay hash đầy đủ ra ngoài, không ghi log.
  - Một transaction: `pg_advisory_xact_lock` khóa chỗ (BR-37) → đếm `users`, đủ thì 403 `signup_closed`; đánh dấu dòng đã dùng bằng UPDATE có điều kiện `used_at IS NULL` (0 dòng → 410); email đã có tài khoản → 409 `already_registered`; tạo `users` (email từ dòng `signup_requests`, `email_verified_at` = now, `password_hash` bằng `IPasswordHasher<User>` của 4b, `security_stamp` ngẫu nhiên, `ui_language` = `language` của dòng); vô hiệu mã của mọi dòng cùng email (`code_expires_at` = now). Hai link cùng email gửi cùng lúc: một bên 201, bên kia 409 (bắt vi phạm unique của `users.email` → 409, không 500; TC-104).
  - Sau commit: gọi `SessionService.CreateAsync` (4a) với IP đầy đủ và user agent, trả 201 đúng mẫu spec (như response đăng nhập).
- **Che token trong log (TC-161):** log của API không được chứa token trên đường dẫn `/api/auth/signup/links/{token}`, kể cả log truy cập của ASP.NET Core (Hosting, Routing). Che thành `/api/auth/signup/links/***` ở `RequestLogMiddleware`; với log của framework thì hạ mức hoặc lọc category ghi đường dẫn thô (chọn cách đơn giản nhất, ghi lý do). Chuẩn bị sẵn cho `/api/auth/password-reset/links/{token}` của 4d (cùng quy tắc).
- **Mã lỗi mới:** `link_expired` (410), `already_registered` (409), `invalid_code` (400, trường mở rộng `attemptsLeft`), `password_pwned` (400) vào `ApiError` + `ErrorTexts*.resx`, tiêu đề đúng như spec (`kiem-api.py` sẽ kiểm).
- **Thời gian:** `TimeProvider`. Code trong `Modules/Accounts/Signup/`.

## 5. File được sửa / tạo
- `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/*`, `Modules/Accounts/AccountsSetup.cs`
- `apps/api/src/LearnOps.Api/Modules/Platform/Contracts/IPwnedPasswordChecker.cs` (mới), `Modules/Platform/Passwords/*` (mới), `Modules/Platform/PlatformSetup.cs`
- `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs`, `Common/Http/RequestLogMiddleware.cs`, `Common/Logging/*`, `Common/Errors/ApiError.cs`, `ApiProblemWriter.cs`, `ErrorTexts*.resx`
- `apps/api/src/LearnOps.Api/Program.cs`, `appsettings*.json` (chỉ khi cần lọc log framework)
- `apps/api/tests/LearnOps.Api.Tests/*`
- `docs/ky-thuat/04c2-hoan-tat-dang-ky.md`, `docs/quy-trinh/phieu-4c2-cau-hoi.md`

## 6. Test phải có
Postgres thật. Dựng dòng `signup_requests` bằng chính composer của 4c1 (chạy worker với nơi gửi giả, lấy link và mã từ email nhận được), không tự chèn hash khi không cần.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| TC-01 (bước 3) | Mở link, đặt mật khẩu hợp lệ | 201 như mẫu spec; `users` có 1 dòng đã xác minh, đúng ngôn ngữ; access token gọi được `/test/whoami` |
| TC-130 | GET link 2 lần rồi hoàn tất bằng link đó | 2 lần 200, có `Referrer-Policy: no-referrer`; DB không đổi sau 2 lần GET; hoàn tất 201 |
| TC-150 | Gửi lại có L1, L2: kiểm L1, hoàn tất bằng L1, kiểm L2, kiểm lại L1 | 200, 201, 409 `already_registered`, 410 `link_expired` |
| TC-104 | Hoàn tất bằng L1 và L2 cùng lúc | Đúng 1 lần 201, 1 lần 409; 1 dòng `users` |
| TC-78 | Tua +15 phút 1 giây rồi gõ mã; tua +24 giờ 1 phút rồi mở link | Mã: 410; link lúc 15 phút vẫn 200; link lúc 24 giờ 1 phút: 410; không có `users` |
| TC-113 | Gõ đúng mã → hoàn tất bằng vé; lần khác sai 5 lần rồi gõ đúng | 200 + 201; lần sai 1–4: 400 `invalid_code`, `attemptsLeft` 4→1; lần sai thứ 5: 423 `locked` (spec: "hoặc 423 nếu vừa đủ 5"); mã đúng sau đó 423; link trong email vẫn hoàn tất được |
| TC-129 | Theo đủ a–e của test case (gõ mã cũ tính sai; gửi lại chép bộ đếm; 20 lần sai song song không vượt 5; khóa 24 giờ khi đủ 10 lần) | Đúng như cột kết quả của TC-129 |
| TC-147 | Email đã có tài khoản và email mới: đăng ký, worker gửi, gõ sai 5 lần, gõ lần 6 | Hai email cùng chuỗi phản hồi (so JSON bỏ `traceId`) |
| TC-148 | Đúng mã ở phút 14:50, hoàn tất ở phút 20; hoàn tất sau 15 phút 1 giây từ lúc đúng mã; gõ lại mã đã dùng; dùng lại vé đã tạo tài khoản; đọc DB | 201; 410; 410; 410; DB không có vé hay mã gốc |
| — | Hai request gõ đúng mã cùng lúc | Đúng 1 vé (200), bên kia 410 |
| TC-152 | Mật khẩu 7, 8, 128, 129 ký tự | 7, 129: 400 và link chưa bị dùng (hoàn tất lại bằng 8 ký tự được); 8, 128: 201 |
| — | Gửi cả hai hoặc không gửi token nào | 400 đúng trường |
| TC-04 | HIBP giả trả mật khẩu đã lộ | 400 `password_pwned`; link chưa bị dùng |
| TC-04b | HIBP giả trả 500; quá 3 giây | 201; có log cảnh báo |
| — | Bản cài HIBP với handler giả | Gửi đúng 5 ký tự đầu SHA-1 viết hoa, có `Add-Padding: true`; khớp đuôi không phân biệt hoa thường; dòng đếm 0 không tính là lộ |
| TC-95 (bước 3) | Tối đa 3, đã có 2; hai người hoàn tất cùng lúc bằng hai email khác nhau | Đúng 1 lần 201, 1 lần 403 `signup_closed`; tổng `users` = 3 |
| TC-151 (phần đăng ký) | 30 request trộn 3 API từ 1 IP rồi request 31 | 30 lần đầu lỗi nghiệp vụ bình thường; lần 31: 429; IP khác vẫn bình thường |
| TC-161 (phần API) | Gọi GET link, quét toàn bộ log của API | Không dòng nào chứa token; đường dẫn hiện `/api/auth/signup/links/***` |
| — | Log của mọi request trên | Không chứa email, mật khẩu, mã, vé, token, IP đầy đủ |

### 6.1 Bảng mốc biên (bắt buộc, agy điền cột Tên test)
Mốc thời gian kiểm đủ t−1s, t, t+1s bằng `FakeTimeProvider`. Nhóm biên nào không áp dụng thì ghi lý do dưới bảng.

| Quy tắc | Dưới ngưỡng | Đúng ngưỡng | Vượt ngưỡng | Biên thời gian (t−1s, t, t+1s) | Tên test |
|---|---|---|---|---|---|
| Mã hết hạn 15 phút (`code_expires_at`) | – | – | – | 14:59 đúng mã được; 15:00 410; 15:01 410 || `TC78_Va_Bien_han_ma_15_phut_va_han_link_24_gio` |
| Link hết hạn 24 giờ (`expires_at`) | – | – | – | 23:59:59 200; 24:00:00 410; 24:00:01 410 || `TC78_Va_Bien_han_ma_15_phut_va_han_link_24_gio` |
| Vé đặt mật khẩu hết hạn 15 phút từ lúc đúng mã | – | – | – | t−1s 201; t 410; t+1s 410 || `TC148_Ve_dat_mat_khau_15_phut_tu_luc_dung_ma_dung_mot_lan_va_DB_khong_luu_goc` |
| Sai mã 5 lần → khóa 15 phút | 4 sai: 400, `attemptsLeft` 1 | 5 sai: 423 | lần 6 vẫn 423 | khóa đến t: t−1s 423; t mở; t+1s mở, bộ đếm về 0 || `TC113_...`, `TC129_a_b_...` (t−1s), `TC129_c_Dung_moc_het_khoa_15_phut_mo_khoa_va_bo_dem_ve_0` (t, t+1s) |
| 10 lần sai trong 24 giờ → khóa 24 giờ | 9 | 10 | 11 | cửa sổ 24 giờ: lần sai lúc 23:59:59 vẫn tính, 24:00:00 mở cửa sổ mới || `TC129_e_Sai_10_lan_trong_24_gio_khoa_24_gio_va_bien_cua_so_24_gio`, `Bien_cua_so_24_gio_RecordCodeFailureSql_mo_moi_dung_moc_24h_khong_khoa_24h` |
| Mật khẩu 8–128 ký tự | 7 | 8 và 128 | 129 | – || `TC152_Mat_khau_7_129_bi_400_link_chua_dung_8_va_128_duoc_201` |
| Mã đúng 6 chữ số ASCII | 5 số | 6 số | 7 số; chữ số Unicode (`٤`), khoảng trắng | – || `Nhap_ma_sai_dang_tra_400_khong_tinh_lan_sai` (12345, 1234567, ٤٤٤٤٤٤, khoảng trắng) |
| `link-ip` 30 lần/phút | 29 | 30 | 31 → 429 | cửa sổ phút: lần 31 ở giây 59 bị chặn, sang phút mới được || `TC151_Gioi_han_30_lan_phut_tron_3_API_lan_31_tra_429_IP_khac_binh_thuong` |
| BR-37 tối đa tài khoản | MaxAccounts − 2 | MaxAccounts − 1 (người cuối được) | MaxAccounts → 403 | – || `TC95_Buoc3_Toi_da_3_da_co_2_hai_nguoi_hoan_tat_song_song_1_lan_201_1_lan_403` |
| HIBP quá 3 giây | 2,9 s chờ kết quả | 3 s | 3,1 s cho qua, có log | – || `Bien_timeout_3_giay_2900ms_cho_ket_qua_3000ms_va_3100ms_cho_qua_co_log` |

## 7. Lệnh kiểm
Như phiếu 4c1 (chạy `dotnet test` đủ 2 lần liền đều xanh). Thêm `python scripts/kiem-api.py` (tiêu đề lỗi mới phải khớp spec).

## 8. Tiêu chí xong
- Thử ngược tay cho 4 quy tắc: khóa sau 5 lần sai, vé dùng một lần, BR-37 khi hoàn tất song song, mật khẩu lộ không tiêu thụ link (cài lỗi → đỏ → trả lại). Claude chạy độ bao phủ và Stryker khi review (công cụ nằm ở PR #23, chưa có trên nhánh này).
- Đủ test mục 6, lệnh mục 7 qua; thử ngược: UPDATE có điều kiện khi sai mã, `completion_token_hash IS NULL`, `used_at IS NULL`, khóa chỗ, bắt unique email → 409, kiểm dạng mật khẩu trước DB, che token trong log, giới hạn 30/phút.
- `docs/ky-thuat/04c2-hoan-tat-dang-ky.md` đủ 7 phần, trích `file:dòng` đúng. Ít nhất giải thích: GET không tiêu thụ link (bộ quét link của hộp thư), vé dùng một lần sau khi đúng mã, UPDATE có điều kiện chống gõ song song, k-anonymity của HIBP và padding, khóa chỗ bằng advisory lock, bắt vi phạm unique thay vì kiểm-rồi-làm, che token trong log.
- agy không commit, không push.

## 9. Câu hỏi của agy
Ghi vào `docs/quy-trinh/phieu-4c2-cau-hoi.md`.

## 10. Kết quả review
- **agy làm (21/12/2026):** viết phần lớn code và test, hết hạn mức trước khi chạy kiểm. Claude làm nốt: tạo phiên trong transaction (lệch spec, có test lỗi giữa chừng, thử ngược đỏ); cách ly DB của test; interceptor gắn bằng `ConfigureDbContext`, cờ `Armed`; tách `TC129_c`; hàm hỗ trợ kiểm có email mới. Chi tiết: bảng Nhật ký sửa lỗi `AGENTS.md` và mục 6 của `docs/ky-thuat/04c2-hoan-tat-dang-ky.md`.
- **agy soát độc lập (22/12/2026, chỉ đọc):**
  1. Thứ tự `403 signup_closed` / `409 already_registered` lệch sơ đồ spec: Lộc chốt A (22/12/2026), sửa spec theo code; xem `docs/quy-trinh/phieu-4c2-cau-hoi.md` câu 1.
  2. Gọi HIBP (tối đa 3 giây) và băm mật khẩu trước khi kiểm trần tài khoản: chỉ người cầm link/vé hợp lệ mới tới bước này, không phải lỗ hổng; ghi vào mục 4.2 tài liệu học, chưa đổi.
  3. Log ghi đường dẫn `/api/auth/signup/links/***` thay cho mẫu `{token}`: chủ ý, an toàn hơn; giữ nguyên.
- **Kiểm độc lập:** toàn bộ test 2 lần, build `-warnaserror`, `dotnet format`, migration khớp model, các script kiểm tài liệu 0 lỗi. Stryker trên `SignupCompleteService.cs` bị dừng vì máy hết RAM, chạy lại sau.
