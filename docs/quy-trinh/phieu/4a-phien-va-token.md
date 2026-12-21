# Phiếu 4a – Phiên đăng nhập và token (làm mới, đăng xuất)

Nhánh: `feat/api-session` · Worktree: `F:/learnops-wt/api-session` · Người làm: agy · Người review: Claude · Trạng thái: Chờ làm

Mục 4 (xác thực) chia 5 phiếu: **4a phiên và token** → 4b đăng nhập → 4c đăng ký → 4d quên/đặt lại mật khẩu → 4e đổi mật khẩu, xác thực lại, thông tin tài khoản. 4a làm trước vì mọi API cần đăng nhập đều dựa vào nó.

## 1. Mục tiêu
API cấp và kiểm access token (JWT), xoay vòng refresh token, phát hiện token dùng lại, thu hồi phiên có hiệu lực ngay. Xong phiếu này, phiếu 4b chỉ cần gọi một hàm để tạo phiên sau khi kiểm mật khẩu đúng.

## 2. Nguồn bắt buộc đọc
- Spec: `docs/api/xac-thuc/lam-moi-token.md`, `docs/api/xac-thuc/dang-xuat.md`, phần response 200 của `docs/api/xac-thuc/dang-nhap.md`, `docs/api/README.md` (quy ước, lỗi chung)
- SRS: FR-12, BR-16, BR-17, BR-18, NFR-02
- ERD: bảng `sessions`, `refresh_tokens` (`docs/erd.dbml`); entity có sẵn `Modules/Accounts/Session.cs`, `RefreshToken.cs`
- ADR-0003 (BFF, phiên trong DB, 7/90 ngày), ADR-0001 (ranh giới module)
- Code có sẵn: `Common/Errors/*` (Problem Details), `Modules/Platform/Contracts/IEmailOutbox.cs`, `Modules/Accounts/Emails/TokenReuseAlertEmail.cs`

## 3. Phạm vi
**Làm:**
- Dịch vụ tạo phiên: `SessionService.CreateAsync(userId, userAgent, ip)` trả về cặp token như response 200 của đăng nhập (chưa có endpoint đăng nhập).
- Kiểm access token cho mọi API cần đăng nhập, kèm kiểm phiên trong DB.
- `POST /api/auth/refresh`, `POST /api/auth/logout`.

**Không làm:** endpoint đăng nhập, khóa đăng nhập, Turnstile (4b); xác thực lại 10 phút (4e); job dọn phiên cũ (mục 7); phía BFF (single-flight, cookie).

## 4. Quyết định kỹ thuật đã chốt
- **Package:** `Microsoft.AspNetCore.Authentication.JwtBearer` bản 10.0.16 (cùng bản vá ASP.NET Core trong `Directory.Packages.props`). Không thêm package khác.
- **Access token:** JWT ký **ES256** (theo mẫu response trong spec), sống 5 phút. Claim: `sub` = user id, `sid` = session id, `auth_time` (giây Unix), `iat`, `exp`. Issuer `learnops-api`, audience `learnops-bff`. `ClockSkew` = 30 giây.
- **Khóa ký:** biến môi trường `Auth__JwtSigningKey` chứa khóa riêng P-256 dạng PEM. Thiếu biến thì API không khởi động (fail fast). Thêm vào `.env.example` kèm lệnh `openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt` để tự tạo. Test tự sinh khóa bằng `ECDsa.Create(ECCurve.NamedCurves.nistP256)`.
- **Kiểm phiên mỗi request** (BR-17): trong `JwtBearerEvents.OnTokenValidated`, đọc `sessions` theo `sid`: đã thu hồi, quá `absolute_expires_at`, hoặc `last_seen_at` cách quá 7 ngày → fail, trả 401 `unauthenticated` theo định dạng Problem Details sẵn có. Ghi `last_seen_at` chỉ khi đã cách lần trước ≥ 5 phút, bằng `ExecuteUpdate` có điều kiện (không load rồi SaveChanges).
- **Refresh token:** 32 byte ngẫu nhiên (`RandomNumberGenerator`), chuỗi gửi đi = `rt_` + base64url; DB chỉ lưu SHA-256. Hạn = min(bây giờ + 7 ngày, `absolute_expires_at` của phiên). Phiên mới: `absolute_expires_at` = bây giờ + 90 ngày.
- **Xoay vòng không bị đua:** đánh dấu token cũ đã dùng bằng UPDATE có điều kiện `used_at IS NULL` (`ExecuteUpdateAsync`); 1 dòng = thắng, tạo token mới trong cùng transaction; 0 dòng = token đã dùng → nhánh `reused`.
- **Nhánh `reused`:** thu hồi phiên (lý do `TokenReuse`) bằng UPDATE có điều kiện `revoked_at IS NULL`; chỉ khi UPDATE trúng 1 dòng mới `Enqueue` email `TokenReuseAlert` (payload: `Device` = user agent của phiên, `At` = giờ phát hiện), cùng transaction. Phiên đã thu hồi sẵn → 401 `reason: expired`, không email (spec + TC-153 b).
- **Đăng xuất idempotent:** spec yêu cầu phiên đã thu hồi vẫn trả 204. Endpoint logout dùng policy riêng: chữ ký và hạn JWT vẫn kiểm, nhưng bỏ qua kiểm `revoked_at`. Thu hồi phiên + đánh dấu mọi refresh token chưa dùng của phiên là đã dùng.
- **Thời gian:** luôn lấy từ `TimeProvider` đã đăng ký (test dùng `FakeTimeProvider` hoặc lớp tự viết), không gọi `DateTimeOffset.UtcNow`.
- **Mã lỗi:** `reason` (`expired` / `reused`) là trường mở rộng của Problem Details, giống `retryAfterSeconds`. Thêm vào `ApiProblemWriter` nếu cần, không đổi định dạng các lỗi khác.
- Code đặt trong `Modules/Accounts/Sessions/`. Không gọi thẳng code bên trong module khác (test `ModuleBoundaryTests` phải qua).

## 5. File được sửa / tạo
- `apps/api/Directory.Packages.props`, `apps/api/src/LearnOps.Api/LearnOps.Api.csproj` (thêm JwtBearer)
- `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/*` (mới), `Modules/Accounts/AccountsSetup.cs`
- `apps/api/src/LearnOps.Api/Program.cs` (UseAuthentication/UseAuthorization, map endpoint)
- `apps/api/src/LearnOps.Api/Common/Errors/*` (chỉ khi cần trường `reason`)
- `apps/api/tests/LearnOps.Api.Tests/*` (test mới; `ApiFactory` được thêm khóa ký test và một endpoint chỉ có trong test `GET /test/whoami` cần đăng nhập)
- `.env.example`
- `docs/ky-thuat/04a-phien-va-token.md` (theo `docs/ky-thuat/_mau.md`)

## 6. Test phải có
Test tích hợp với Postgres thật (fixture có sẵn), không dùng InMemory.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| — | Tạo phiên rồi gọi `/test/whoami` bằng access token | 200, đúng user id |
| — | Không có token; token sai chữ ký; token `alg: none`; token hết hạn 5 phút 31 giây | 401 `unauthenticated` |
| TC-56 | Đăng xuất rồi dùng lại access token cũ | Logout 204; `/test/whoami` 401; `sessions.revoked_at` có giá trị, lý do `Logout` |
| — | Đăng xuất 2 lần với cùng access token | Cả 2 lần 204 |
| — | Đăng xuất rồi dùng refresh token của phiên | 401 `expired` |
| TC-58 | Làm mới R1 → R2; gửi lại R1 | Lần 1: 200, R2 khác R1. Lần 2: 401 `reused`; R2 cũng hết hiệu lực; outbox có đúng 1 email `TokenReuseAlert` |
| TC-153 b | Sau khi đã `reused`, gửi R1 lần nữa | 401 `expired`; vẫn đúng 1 email |
| — | Hai request làm mới cùng R1 chạy song song | Đúng 1 lần 200 và 1 lần 401 `reused` (không bao giờ 2 lần 200) |
| — | Refresh token không có trong DB | 401 `expired` |
| TC-59 a | Phiên không dùng 7 ngày 1 phút | Làm mới 401 `expired`; access token cấp lúc 7 ngày 1 phút trước (giả lập ký với `exp` còn hạn) cũng 401 vì phiên hết hạn |
| TC-59 b | Dùng đều đặn đến ngày 90 + 1 phút | 401, phải đăng nhập lại |
| TC-59 c | Dùng đều đặn đến ngày 89 | Vẫn làm mới được; `refreshTokenExpiresAt` không vượt mốc 90 ngày |
| TC-112 | `last_seen_at` = 10:00, gọi API lúc 10:02 và 10:06 | Sau 10:02 vẫn 10:00; sau 10:06 thành 10:06 |
| — | Thiếu `Auth__JwtSigningKey` | API không khởi động, lỗi nói rõ thiếu biến (không in giá trị khóa) |
| — | Log của các request trên | Không chứa access token, refresh token |

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
```
Không cần migration mới (bảng đã có). Nếu thấy cần đổi schema thì dừng, ghi câu hỏi ở mục 9.

## 8. Tiêu chí xong
- Đủ test mục 6, lệnh mục 7 qua.
- `docs/ky-thuat/04a-phien-va-token.md` đủ 7 phần. Ít nhất phải giải thích: JWT và chữ ký ES256 (vì sao không HS256), vì sao JWT ngắn hạn + kiểm phiên trong DB (đánh đổi so với JWT thuần), xoay vòng refresh token và phát hiện dùng lại, UPDATE có điều kiện thay cho khóa dòng, vì sao chỉ lưu hash, vì sao `last_seen_at` không ghi mỗi request, outbox trong cùng transaction.
- Không sửa file ngoài mục 5 (hoặc đã ghi lý do ở mục 9).
- agy không commit, không push.

## 9. Câu hỏi của agy

## 10. Kết quả review
