# 04c2 – Kiểm link, nhập mã và hoàn tất đăng ký

Phiếu: [4c2](../quy-trinh/phieu/4c2-hoan-tat-dang-ky.md) · Spec: [kiểm link](../api/xac-thuc/kiem-link-dang-ky.md), [nhập mã](../api/xac-thuc/nhap-ma-dang-ky.md), [hoàn tất](../api/xac-thuc/hoan-tat-dang-ky.md) · Đọc trước: [04c1](04c1-yeu-cau-dang-ky.md), [bản đồ học](README.md)

## 0. Tóm tắt trong 3 dòng
Email đăng ký (4c1) chứa một link và một mã 6 số. 4c2 làm ba API: mở link để xem còn dùng được không (không làm mất link), gõ mã để đổi lấy "vé" dùng một lần, và đặt mật khẩu bằng link hoặc vé để tạo tài khoản rồi tự đăng nhập. Khó nhất là chống đoán mã (5 lần sai khóa 15 phút, 10 lần trong 24 giờ khóa 24 giờ), và hai người cùng lấy chỗ cuối (BR-37).

## 1. Nghiệp vụ
- Lộc đăng ký bằng `loc@example.com`. Email tới có link `.../signup/sg_abc...` và mã `482913`.
- **Cách 1, bấm link** (cùng máy): trang đặt mật khẩu mở ra. Trình quét link của Gmail có thể mở link trước, nên **mở link không được làm mất link**. Lộc nhập mật khẩu và bấm xong thì có tài khoản và đã đăng nhập.
- **Cách 2, gõ mã** (đọc email trên điện thoại, đăng ký trên laptop): gõ email + `482913`, API trả vé `ct_...` sống 15 phút, rồi đặt mật khẩu bằng vé.
- Gõ sai: còn 4, 3, 2, 1 lần; sai lần 5 thì khóa nhập mã 15 phút, nhưng **link vẫn dùng được**. Sai tổng 10 lần trong 24 giờ thì khóa 24 giờ.
- Mật khẩu 8–128 ký tự và không nằm trong danh sách đã lộ (HIBP). HIBP lỗi thì cho qua.
- Hệ thống có trần số tài khoản (BR-37). Hai người cùng lấy chỗ cuối thì chỉ một người được.

## 2. Luồng từng bước
```mermaid
sequenceDiagram
  autonumber
  participant B as BFF
  participant A as API
  participant D as PostgreSQL
  participant H as HIBP
  B->>A: GET /signup/links/{token}
  A->>D: Tìm theo SHA-256 của token (chỉ đọc)
  A-->>B: 200 email đã che + hạn / 409 / 410
  B->>A: POST /signup/verify-code (email, code)
  A->>D: Lấy yêu cầu mới nhất của email
  alt Đang khóa
    A-->>B: 423 locked + retryAfterSeconds
  else Sai mã
    A->>D: 1 câu UPDATE có điều kiện tăng bộ đếm (khóa khi đủ 5 hoặc 10)
    A-->>B: 400 invalid_code + attemptsLeft / 423
  else Đúng mã
    A->>D: UPDATE ... WHERE completion_token_hash IS NULL (một bên nhận vé)
    A-->>B: 200 vé 15 phút
  end
  B->>A: POST /signup/complete (link hoặc vé, mật khẩu)
  A->>H: 5 ký tự đầu SHA-1 (tối đa 3 giây)
  A->>A: Băm mật khẩu (ngoài transaction)
  A->>D: BEGIN; khóa chỗ; đếm users; đánh dấu đã dùng; tạo user; vô hiệu mã; tạo phiên; COMMIT
  A-->>B: 201 token như đăng nhập / 403 / 409 / 410
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng thì sao |
|---|---|---|---|---|
| 1 | Endpoint | Gắn `Referrer-Policy: no-referrer`, giới hạn `link-ip` 30 lần/phút | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupEndpoints.cs:61` | Thiếu IP: 500 (như 4b) |
| 2 | Service | Kiểm link chỉ đọc, không đổi DB | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:66` | Hết hạn, đã dùng, không có: cùng 410 |
| 3 | Service | So HMAC mã bằng so sánh thời gian cố định | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:135` | So bằng `==` có thể lộ qua thời gian phản hồi |
| 4 | SQL | Một câu UPDATE tăng bộ đếm và khóa | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:32` | Đọc rồi ghi 2 bước: 20 request song song vượt 5 lần |
| 5 | Service | Phát vé bằng UPDATE có điều kiện | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:144` | Hai request đúng cùng lúc nhận 2 vé |
| 6 | HIBP | Chỉ gửi 5 ký tự đầu SHA-1, kèm `Add-Padding` | `apps/api/src/LearnOps.Api/Modules/Platform/Passwords/HibpPasswordChecker.cs:34` | Lỗi/quá 3 giây: cho qua, ghi cảnh báo |
| 7 | Service | Khóa chỗ `pg_advisory_xact_lock` rồi đếm users | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:224` | Không khóa: 2 người cùng lấy chỗ cuối |
| 8 | Service | Bắt vi phạm unique email trả 409 | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:260` | Không bắt: 500 khi 2 link cùng email |
| 9 | Service | Tạo phiên trong transaction rồi mới commit | `apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:271` | Tạo phiên sau commit: tài khoản nửa vời, link đã mất |
| 10 | Log | Che token trên đường dẫn thành `/***` | `apps/api/src/LearnOps.Api/Common/Logging/SafeJsonFormatter.cs:16` | Token lọt vào log là ai đọc log cũng đăng ký thay được |

## 3. Code đã viết gì
| File | Vai trò |
|---|---|
| `Modules/Accounts/Signup/SignupCompleteService.cs` | Ba nghiệp vụ: kiểm link, nhập mã, hoàn tất |
| `Modules/Accounts/Signup/SignupEndpoints.cs` | 3 endpoint, validate đầu vào, đổi kết quả thành mã HTTP |
| `Modules/Platform/Passwords/HibpPasswordChecker.cs`, `Platform/Contracts/IPwnedPasswordChecker.cs` | Kiểm mật khẩu lộ, dùng chung cho đặt lại mật khẩu (4d) |
| `Common/Http/WriteRateLimit.cs` | Policy `link-ip` 30 lần/phút mỗi IP, 4d gắn thêm |
| `Common/Logging/SafeJsonFormatter.cs`, `Common/Http/RequestLogMiddleware.cs` | Che token link trong log |
| `tests/.../SignupCompleteTests.cs`, `HibpPasswordCheckerTests.cs` | 38 test tích hợp với Postgres thật |

## 4. Kỹ thuật

### 4.1 UPDATE có điều kiện thay cho "đọc rồi ghi"
- **Là gì:** gộp kiểm tra và thay đổi vào một câu `UPDATE ... WHERE <điều kiện> RETURNING ...`. Postgres khóa dòng khi cập nhật, nên hai request không thể cùng thấy "còn 1 lần" rồi cùng ghi.
- **Dùng ở đâu:** tăng bộ đếm sai mã (`SignupCompleteService.cs:32`), phát vé (`SignupCompleteService.cs:144`), đánh dấu link đã dùng.
- **Vì sao cần:** test TC-129d bắn 20 lần sai song song, DB chỉ được ghi đúng 5.
- **Cách khác:**

  | Cách | Ưu | Nhược | Vì sao không chọn |
  |---|---|---|---|
  | `SELECT ... FOR UPDATE` rồi tính trong C# | Logic dễ đọc | 2 lượt đi DB, giữ khóa lâu hơn | Một câu UPDATE đủ và nhanh hơn |
  | Optimistic concurrency (cột version) | Không khóa | Request thua phải thử lại, khó trả đúng `attemptsLeft` | Phức tạp hơn cho lợi ích nhỏ |
  | Bộ đếm trong RAM | Nhanh | Mất khi restart, sai khi nhiều instance | Bộ đếm phải bền (BR-45) |
- **Có tối ưu hơn được không:** câu SQL dài; có thể chuyển thành hàm Postgres, nhưng khi đó logic nằm ngoài C# và khó test hơn.

### 4.2 Khóa tư vấn (advisory lock) cho chỗ cuối
- **Là gì:** `pg_advisory_xact_lock(key)` là khóa theo một con số tự đặt, tự nhả khi transaction kết thúc. Người thứ hai phải chờ người thứ nhất xong.
- **Vì sao:** "đếm users < trần thì thêm" là 2 bước; không khóa thì 2 người cùng đếm thấy 2 < 3 và cùng thêm, thành 4 tài khoản.
- **Cách khác:** khóa cả bảng (`LOCK TABLE users`, chặn cả đăng nhập), bảng đếm riêng có ràng buộc `CHECK` (thêm bảng chỉ để đếm). Khóa tư vấn chỉ chặn đúng việc hoàn tất đăng ký.
- **Tối ưu:** băm mật khẩu (PBKDF2, chậm có chủ đích) làm **trước** khi lấy khóa (`SignupCompleteService.cs:207`), để không giữ khóa toàn cục lâu.
- **Thứ tự 403 trước 409 (Lộc chốt 22/12/2026):** kiểm chỗ ngay sau khi lấy khóa, trước khi kiểm email trùng; khi đã đủ chỗ, người cầm link của email đã có tài khoản cũng chỉ thấy 403, không dò được email nào đã đăng ký. Test `Da_du_cho_va_email_da_co_tai_khoan_thi_tra_403_khong_lo_409_con_cho_thi_409`.
- **Đánh đổi (agy soát ra):** vì vậy khi đã hết chỗ, request vẫn tốn một lần gọi HIBP (tới 3 giây) và một lần băm rồi mới nhận 403. Chấp nhận được vì chỉ người cầm link hoặc vé hợp lệ mới tới bước này. Muốn tiết kiệm thì đếm trước một lần không khóa để trả 403 sớm, rồi vẫn đếm lại trong khóa.

### 4.3 Vé dùng một lần sau khi nhập mã
- Mã 6 số chỉ có 1 triệu giá trị, nên không dùng mã làm chìa khóa đặt mật khẩu. Gõ đúng mã thì đổi lấy vé ngẫu nhiên 32 byte, DB chỉ lưu SHA-256, sống 15 phút (`SignupPolicy.CompletionTokenLifetime`).
- Cách khác: gửi mã cùng mật khẩu trong một request. Nhược điểm: mỗi lần gõ sai mật khẩu (quá ngắn, bị lộ) lại phải gửi mã, dễ tính nhầm lần sai.

### 4.4 Kiểm mật khẩu lộ theo k-anonymity (HIBP)
- Chỉ gửi 5 ký tự đầu của SHA-1 mật khẩu. HIBP trả về mọi đuôi bắt đầu bằng 5 ký tự đó, API tự so phần đuôi. HIBP không biết mật khẩu là gì. `Add-Padding: true` làm độ dài phản hồi không lộ thông tin.
- Fail open: HIBP lỗi thì cho qua kèm log, vì chặn đăng ký chỉ vì dịch vụ ngoài lỗi là tệ hơn (BR-03).

### 4.5 Một transaction cho cả tạo tài khoản và tạo phiên
- Tài khoản, đánh dấu link, vô hiệu mã, phiên đăng nhập: hoặc có hết, hoặc không có gì. `SessionService` dùng cùng `DbContext` trong scope, nên `SaveChanges` của nó nằm trong transaction đang mở.

## 5. Kết hợp với phần đã có
- Dùng lại: `SignupCrypto` (băm token, HMAC mã) và `signup_requests` của 4c1; `SessionService` của 4a; `ClientIp.ToLimitKey` và cách trả 500 khi thiếu IP của 4b.
- 4d (đặt lại mật khẩu) sẽ dùng lại `IPwnedPasswordChecker` và policy `link-ip`.

## 6. Lỗi đã gặp và đã sửa
| Lỗi | Vì sao | Phát hiện | Sửa | Giữ cho không tái phát |
|---|---|---|---|---|
| Tạo phiên sau khi commit | Code đặt `sessions.CreateAsync` sau `CommitAsync`, khác spec | Claude review | Đưa vào trước commit; test `Loi_khi_tao_phien_thi_khong_tao_tai_khoan_va_link_dung_lai_duoc` (`apps/api/tests/LearnOps.Api.Tests/SignupCompleteTests.cs:232`), thử ngược đỏ | Spec ghi "một transaction" thì có test lỗi giữa chừng |
| Test chập chờn khi chạy cả bộ (28 test đỏ, đổi theo lần chạy) | Hai class test dùng chung DB: worker gửi email của class này lấy mất email của class kia; hạn mức email/ngày và trần tài khoản cộng dồn | Chạy cả bộ, chạy riêng thì xanh | Host của 4c2 dùng DB riêng; host dùng DB chung đặt trần tài khoản cao | Class test có gửi email hay đếm toàn bảng thì dùng DB riêng |
| Interceptor tranh chấp không chạy | Thay `DbContextOptions` bằng `AddDbContext` mới không gắn được interceptor | Test báo không thấy chờ khóa | Dùng `ConfigureDbContext(o => o.AddInterceptors(...))` | Mọi test tranh chấp phải assert interceptor đã chạy |
| Interceptor chặn nhầm câu đếm ở bước đăng ký | Khớp mọi `COUNT(*)` trên `users` | Sau khi interceptor chạy được, TC-95 trả 500 | Cờ `Armed`, chỉ bật ở pha hoàn tất | Interceptor bật đúng lúc cần |
| Test biên mở khóa lấy mã cũ mà không biết | BR-24 (3 email/giờ) chặn lặng lẽ lần gửi thứ 4, hàm hỗ trợ lấy email cũ | TC-129 trả 410 thay vì 400 | Tách bước mốc 15 phút ra test riêng (`apps/api/tests/LearnOps.Api.Tests/SignupCompleteTests.cs:513`); hàm hỗ trợ kiểm có email mới | Hàm hỗ trợ trong test phải assert hành động thật sự xảy ra |

## 7. Lỗi hay gặp khi tự viết lại
- Kiểm link bằng POST hoặc đánh dấu đã dùng khi GET: bộ quét link của hộp thư làm mất link.
- Trả lỗi khác nhau cho "không có", "hết hạn", "đã dùng": lộ thông tin cho người đoán token.
- Đếm lần sai bằng đọc rồi ghi: request song song vượt giới hạn.
- Gõ mã cũ (của email trước) không tính là sai: kẻ đoán có thêm lượt.
- Băm mật khẩu trong lúc giữ khóa toàn cục: mọi người đăng ký phải xếp hàng.

## 8. Câu hỏi tự kiểm
1. Vì sao mở link (GET) không được đánh dấu link đã dùng?
   <details><summary>Đáp án</summary>Trình quét link của hộp thư (Gmail, Outlook) tự mở link để kiểm mã độc. Nếu GET tiêu thụ link, người dùng bấm vào sẽ thấy link hết hạn.</details>
2. 20 request gõ sai cùng lúc, vì sao DB vẫn chỉ ghi 5 lần sai?
   <details><summary>Đáp án</summary>Mỗi lần sai là một câu UPDATE có điều kiện `code_attempts < 5`; Postgres khóa dòng khi cập nhật nên các câu chạy lần lượt, câu thứ 6 trở đi không khớp điều kiện.</details>
3. Vì sao băm mật khẩu trước khi mở transaction?
   <details><summary>Đáp án</summary>Băm mật khẩu cố tình chậm (hàng chục ms). Làm trong lúc giữ khóa chỗ toàn cục thì mọi người hoàn tất đăng ký phải chờ nhau.</details>
4. HIBP biết được gì về mật khẩu của người dùng?
   <details><summary>Đáp án</summary>Chỉ 5 ký tự hex đầu của SHA-1, chung cho hàng trăm mật khẩu khác. Phần so khớp làm ở API.</details>
5. (Phỏng vấn) Nếu chạy nhiều instance API, advisory lock còn đúng không?
   <details><summary>Đáp án</summary>Còn, vì khóa nằm ở Postgres (dùng chung), không nằm trong RAM của từng instance.</details>

## 9. Tham khảo
- HIBP range API: https://haveibeenpwned.com/API/v3#PwnedPasswords
- Advisory lock: https://www.postgresql.org/docs/current/explicit-locking.html#ADVISORY-LOCKS
- OWASP Authentication Cheat Sheet (giới hạn thử, thông báo lỗi chung): https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
