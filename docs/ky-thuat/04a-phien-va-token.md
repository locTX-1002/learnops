# 04a – Phiên đăng nhập và token (làm mới, đăng xuất)

Phiếu: `docs/quy-trinh/phieu/4a-phien-va-token.md` · PR: #20 · Spec: `docs/api/xac-thuc/lam-moi-token.md`, `docs/api/xac-thuc/dang-xuat.md` · Đọc trước: [bản đồ học](README.md)

Tài liệu này giải thích cách LearnOps giữ người dùng đăng nhập, đổi vé hết hạn và đăng xuất ngay lập tức. Đọc xong bạn sẽ nắm luồng dữ liệu, biết code nằm ở file nào, hiểu vì sao chọn từng kỹ thuật và nhớ các lỗi thật đã gặp khi làm phiếu 4a. Các khái niệm chung như BFF, JWT, hash, transaction, khóa dòng đã có ở mục Từ điển trong [bản đồ học](README.md).

## 0. Tóm tắt trong 3 dòng
Phiếu 4a tạo phiên đăng nhập, cấp cặp token (access token 5 phút + refresh token dùng 1 lần), kiểm phiên trên mọi request, xoay vòng refresh token để phát hiện token bị trộm và cho phép đăng xuất có hiệu lực ngay.
Kỹ thuật chính gồm chữ ký ES256 cho JWT, kiểm bảng `sessions` mỗi request, xoay vòng refresh token kèm hash SHA-256, khóa dòng `sessions` bằng `FOR NO KEY UPDATE` cùng `UPDATE` có điều kiện, ghi `last_seen_at` cách quãng 5 phút và email outbox trong cùng transaction.
Điều quan trọng nhất cần nhớ: mọi nhánh động vào `sessions` và `refresh_tokens` phải khóa cùng thứ tự (`sessions` trước, `refresh_tokens` sau) để không sót token mới còn sống sau khi đã đăng xuất.

## 1. Chức năng này làm gì (nghiệp vụ)
Khi Lộc đã đăng nhập vào LearnOps, trình duyệt không tự cầm token mà chỉ cầm cookie `__Host-sid` gửi tới BFF (mô hình BFF, xem [bản đồ học](README.md)). BFF giữ hai loại vé ở phía máy chủ để nói chuyện với API:
- **Access token (vé vào cửa ngắn hạn):** JWT sống đúng 5 phút (cho phép đồng hồ lệch tối đa 30 giây).
- **Refresh token (vé đổi vé):** chuỗi bắt đầu bằng `rt_`, dùng đúng một lần để xin cặp token mới.

**Ví dụ cụ thể từ đầu tới cuối:**
1. **10:00:** Lộc đăng nhập bằng `loc@example.com` trên Firefox (`Firefox/134.0`) từ IP `203.0.113.10`. API tạo một phiên mới (`sessions`) với `auth_time = 10:00`, `last_seen_at = 10:00`, `absolute_expires_at` = 90 ngày sau. API trả về access token `A1` (hết hạn lúc 10:05) và refresh token `R1` (hết hạn sau 7 ngày, không vượt quá mốc 90 ngày).
2. **10:02:** Lộc mở trang lộ trình. BFF gửi `A1` lên API. API kiểm chữ ký `A1` và tra bảng `sessions` thấy phiên còn sống. Vì mới cách lần ghi `last_seen_at` trước có 2 phút (chưa đủ 5 phút), API **không** ghi lại `last_seen_at`.
3. **10:06:** Lộc bấm tải tiếp. `A1` đã hết hạn lúc 10:05 (và quá mốc 30 giây sai lệch đồng hồ ở 10:05:31). BFF gọi `POST /api/auth/refresh` gửi `R1`. API đánh dấu `R1` đã dùng, tạo `R2` mới (giữ nguyên `auth_time = 10:00`), cập nhật `last_seen_at = 10:06`, ký access token `A2` (hết hạn 10:11) và trả cả hai cho BFF.
4. **10:07 (tình huống bị trộm token):** Giả sử kẻ xấu lấy được `R1` cũ rồi gửi lên `POST /api/auth/refresh`. API thấy `R1` đã có `used_at`, lập tức thu hồi cả phiên (lý do `TokenReuse`), đánh dấu `R2` là đã dùng luôn, xếp 1 email cảnh báo `TokenReuseAlert` vào hàng đợi rồi trả `401` kèm `reason: "reused"`.
5. **10:08:** Kẻ xấu (hoặc chính BFF) thử gửi lại `R1` hoặc `R2`. Vì phiên đã bị thu hồi trước đó, API chỉ trả `401` kèm `reason: "expired"` và **không** gửi thêm email cảnh báo nào.
6. **Bấm Đăng xuất (ví dụ phiên khác đang sống):** Lộc bấm Đăng xuất. BFF gọi `POST /api/auth/logout`. API ghi `revoked_at` (lý do `Logout`), đánh dấu mọi refresh token chưa dùng là đã dùng và trả `204`. Dù sau đó Lộc cầm access token cũ (vẫn chưa hết 5 phút) gọi API dữ liệu, API từ chối ngay với `401`. Bấm Đăng xuất lần 2 với cùng access token còn hạn vẫn trả `204`.

**Các quy tắc nghiệp vụ chính và vì sao cần chúng:**
- **Access token sống 5 phút, nhưng API vẫn kiểm `sessions` mỗi request (BR-17, TC-56):** Chống người cầm token cũ (máy bị mất, kẻ trộm token) tiếp tục gọi API sau khi chủ tài khoản đã bấm Đăng xuất hoặc đổi mật khẩu.
- **Xoay vòng refresh token dùng 1 lần, dùng lại thì hủy cả phiên (BR-18, TC-58):** Chống kẻ trộm dùng lại refresh token đã đánh cắp. Nếu phiên đã bị thu hồi sẵn thì chỉ trả `expired` và không gửi lặp email (TC-153 b), tránh bị lợi dụng gửi spam cảnh báo.
- **Giữ nguyên `auth_time` khi làm mới token:** Chống kẻ trộm phiên hoặc tab mở lâu ngày cứ xoay token mỗi 5 phút để né yêu cầu nhập lại mật khẩu cho thao tác nhạy cảm (`auth_time` tối đa 10 phút, phiếu 4e).
- **7 ngày không dùng thì hết hạn, tối đa 90 ngày dù dùng đều (BR-17, TC-59a/b/c):** Chống phiên cũ bỏ quên sống mãi; buộc người dùng xác thực lại định kỳ.
- **Chỉ ghi `last_seen_at` khi đã cách lần trước ít nhất 5 phút (TC-112):** Giảm thao tác ghi DB vô ích khi người dùng thao tác liên tục hoặc mở nhiều tab.
- **Đăng xuất gọi lại vẫn trả 204 (idempotent):** Mạng chập chờn khiến BFF gửi lại lệnh đăng xuất không được làm báo lỗi khó hiểu cho người dùng.

## 2. Luồng đi từng bước

Sơ đồ dưới đây mô tả luồng chính của **làm mới token (`POST /api/auth/refresh`)**, nhánh khó nhất của phiếu 4a:

```mermaid
sequenceDiagram
  autonumber
  actor N as Người dùng
  participant B as Trình duyệt
  participant F as BFF
  participant A as API (SessionService)
  participant D as PostgreSQL
  participant O as Email Outbox

  N->>B: Mở trang khi access token đã hết 5 phút
  B->>F: Gửi request kèm cookie __Host-sid
  F->>A: POST /api/auth/refresh kèm R1
  A->>A: Kiểm tiền tố rt_ và băm SHA-256
  A->>D: Tìm R1 JOIN sessions theo hash
  alt Không có, phiên đã thu hồi hoặc quá 7/90 ngày
    A-->>F: 401 unauthenticated (reason expired)
    F-->>B: Xóa phiên BFF và chuyển về trang đăng nhập
  else R1 đã dùng trước đó (phát hiện dùng lại)
    A->>D: BEGIN rồi UPDATE sessions SET revoked_at WHERE revoked_at IS NULL
    alt Vừa thu hồi được (1 dòng)
      A->>D: Đánh dấu mọi refresh token chưa dùng của phiên
      A->>O: Xếp email TokenReuseAlert trong cùng transaction
      A->>D: COMMIT
      A-->>F: 401 unauthenticated (reason reused)
    else Đã thu hồi sẵn (0 dòng)
      A->>D: COMMIT
      A-->>F: 401 unauthenticated (reason expired)
    end
  else R1 chưa dùng và còn hạn
    A->>D: BEGIN rồi SELECT revoked_at FROM sessions FOR NO KEY UPDATE
    alt Phiên không còn hoặc đã thu hồi
      A->>D: ROLLBACK
      A-->>F: 401 unauthenticated (reason expired)
    else Phiên còn sống và đang giữ khóa
      A->>D: UPDATE last_seen_at nếu cách lần trước từ 5 phút
      A->>D: UPDATE R1 SET used_at WHERE used_at IS NULL và phiên chưa thu hồi
      alt Thắng (1 dòng)
        A->>D: INSERT R2 (hash) và cập nhật R1.replaced_by_id
        A->>D: COMMIT
        A->>A: Ký JWT ES256 mới (giữ auth_time cũ)
        A-->>F: 200 kèm accessToken và R2
      else Thua (0 dòng)
        A->>D: Kiểm sessions.revoked_at có khác NULL không
        alt Phiên đã thu hồi
          A->>D: ROLLBACK
          A-->>F: 401 unauthenticated (reason expired)
        else Token đã bị request khác dùng trước
          A->>D: Thu hồi phiên (WHERE revoked_at IS NULL) và xếp tối đa 1 email
          A->>D: COMMIT
          A-->>F: 401 unauthenticated (reason reused hoặc expired)
        end
      end
    end
  end
```

Bảng từng bước cho cả luồng **làm mới**, **kiểm token mỗi request** và **đăng xuất**:

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `SessionEndpoints` | Nhận `POST /api/auth/refresh`, truyền `refreshToken` và IP vào `SessionService.RefreshAsync` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionEndpoints.cs:11-21` | Thiếu khóa nội bộ bị `InternalKeyMiddleware` chặn `401 internal_key_invalid` trước khi vào endpoint |
| 2 | `SessionService` | Kiểm `rawRefreshToken` khác rỗng và bắt đầu bằng `rt_` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:51-55` | Trả `401 unauthenticated` (`reason: "expired"`), không chạm DB |
| 3 | `SessionService` | Băm SHA-256 rồi tra `refresh_tokens` ghép `sessions` theo `token_hash` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:58-76` | Không có dòng, phiên đã thu hồi hoặc quá 7/90 ngày thì trả `401 expired` (`SessionService.cs:78-80`) |
| 4 | `SessionService` | Nếu `row.UsedAt != null`, mở transaction đi thẳng nhánh thu hồi do dùng lại | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:83-89` | Nếu `revoked == 0` (đã thu hồi sẵn) thì trả `401 expired`, không gửi thêm email (`SessionService.cs:184-193`) |
| 5 | `SessionService` | Kiểm `row.ExpiresAt <= now` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:91-94` | Quá hạn refresh token thì trả `401 expired` |
| 6 | `SessionService` | Mở transaction và khóa dòng `sessions` bằng `SELECT revoked_at ... FOR NO KEY UPDATE` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:96-112` | Không còn dòng hoặc `revoked_at != null` thì rollback và trả `401 expired` |
| 7 | `SessionService` | Ghi `last_seen_at = now` nếu đã cách lần trước ít nhất 5 phút | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:115-118` | Chỉ là tối ưu ghi; nếu phiên mới dùng dưới 5 phút thì khớp 0 dòng, vẫn an toàn vì đã khóa ở bước 6 |
| 8 | `SessionService` | Đánh dấu `R1.used_at = now` kèm điều kiện `used_at IS NULL` và `sessions.revoked_at IS NULL` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:122-125` | Trả 0 dòng thì kiểm phiên đã thu hồi chưa (dòng `129-135`): thu hồi rồi trả `expired`, chưa thì sang nhánh `reused` (dòng `137-139`) |
| 9 | `SessionService` | Sinh `R2` (`min(now + 7 ngày, absolute_expires_at)`), lưu hash, ghi `R1.replaced_by_id = R2.Id`, commit | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:142-150`, `227-240` | Lỗi DB thì transaction rollback, `R1` vẫn chưa bị đánh dấu |
| 10 | `AccessTokenIssuer` | Ký JWT ES256 sống 5 phút, giữ nguyên `row.SessionAuthTime` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:153-154`, `AccessTokenIssuer.cs:12-32` | Khóa ký sai thì API đã không khởi động được từ lúc boot (`JwtOptions.cs:28-63`) |
| 11 | `SessionAuthentication` | Trên request cần đăng nhập: kiểm chữ ký ES256, `iss`, `aud`, `exp` (sai lệch 30 giây), rồi tra `sessions` và throttle `last_seen_at` | `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs:44-68`, `110-150` | Sai chữ ký, `alg: none`, hết hạn hoặc phiên không hoạt động đều trả `401 unauthenticated` qua `OnChallenge` |
| 12 | `SessionEndpoints` + `SessionService` | `POST /api/auth/logout`: vẫn kiểm chữ ký và hạn JWT, bỏ qua kiểm thu hồi phiên ở middleware, khóa/thu hồi `sessions` rồi đánh dấu `refresh_tokens.used_at` | `SessionEndpoints.cs:23-37`, `SessionAuthentication.cs:119-122`, `SessionService.cs:158-174` | Gọi lại khi phiên đã thu hồi vẫn trả `204`; JWT hết hạn (5 phút 31 giây) vẫn trả `401` |

**Các nhánh lỗi chính:**
- Thiếu token, sai chữ ký, `alg: none`, quá 5 phút 30 giây hoặc phiên đã thu hồi / quá 7/90 ngày → `401 unauthenticated` → BFF thử làm mới token; nếu làm mới cũng hỏng thì xóa phiên phía BFF và đưa người dùng về trang đăng nhập.
- `refreshToken` rỗng, sai tiền tố `rt_`, không tồn tại trong DB, quá hạn hoặc phiên đã thu hồi trước đó → `401 unauthenticated` kèm `reason: "expired"` → BFF xóa phiên, không gửi email cảnh báo.
- `refreshToken` đã dùng bị gửi lại khi phiên còn đang sống → `401 unauthenticated` kèm `reason: "reused"` → API hủy cả phiên, hẹn 1 email cảnh báo `TokenReuseAlert`, BFF xóa phiên.
- Thiếu hoặc sai định dạng `Auth__JwtSigningKey` khi khởi động → API dừng ngay lúc boot (fail fast), thông báo rõ tên biến nhưng không in giá trị khóa.
- Đăng xuất khi access token còn hạn và phiên đã thu hồi → `204 No Content` (không lỗi).

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/JwtOptions.cs` | Chứa các hằng số thời hạn (5 phút, 30 giây, 7 ngày, 90 ngày) và hàm đọc/kiểm khóa riêng ECDSA P-256 lúc khởi động | 1 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionTokens.cs` | Kiểu dữ liệu trả về (`SessionTokens`, `RefreshResult`) và hai lý do lỗi (`expired`, `reused`) | 2 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/AccessTokenIssuer.cs` | Ký access token JWT bằng thuật toán ES256, lấy giờ từ `TimeProvider` | 3 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs` | Middleware kiểm chữ ký JWT, kiểm bảng `sessions`, cập nhật `last_seen_at` cách quãng 5 phút, ngoại lệ `LogoutPolicy` cho đăng xuất | 4 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs` | Toàn bộ nghiệp vụ tạo phiên, xoay vòng refresh token, phát hiện dùng lại, khóa `FOR NO KEY UPDATE` và đăng xuất | 5 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionEndpoints.cs` | Khai báo 2 endpoint `POST /api/auth/refresh` và `POST /api/auth/logout` | 6 |
| `apps/api/src/LearnOps.Api/Modules/Accounts/Emails/TokenReuseAlertEmail.cs` | Mẫu email cảnh báo khi phát hiện refresh token bị dùng lại (chỉ nhận tên thiết bị và giờ phát hiện) | 7 |
| `apps/api/tests/LearnOps.Api.Tests/SessionTests.cs` | Bộ test tích hợp trên Postgres thật (Testcontainers), có interceptor tạo tranh chấp tất định và kiểm không rò token ra log | 8 |

**File của phiếu trước đã sửa (và lý do):**
- `apps/api/Directory.Packages.props:5`, `11`, `14` và `apps/api/src/LearnOps.Api/LearnOps.Api.csproj:5`: thêm `Microsoft.AspNetCore.Authentication.JwtBearer` bản `10.0.16`, bật ghim gói gián tiếp để vá `Microsoft.Bcl.Cryptography` lên `10.0.16`.
- `apps/api/src/LearnOps.Api/Modules/Accounts/AccountsSetup.cs:20`: gọi `services.AddSessionAuth(configuration)` để đăng ký toàn bộ dịch vụ phiên.
- `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs:13`, `41-69`, `72-92`: thêm trường mở rộng `reason` (cho `expired` / `reused`) và hàm `ToResult` cho Minimal API (4b, 4c2 thêm trường khác vào cùng hàm).
- `apps/api/src/LearnOps.Api/Program.cs:45`, `51`: gắn `UseAuthentication()` (giữa `InternalKeyMiddleware` và `UseRateLimiter()`) và gọi `MapSessionEndpoints()`.
- `.env.example`: thêm biến `Auth__JwtSigningKey` kèm lệnh `openssl` tự tạo khóa và hướng dẫn viết `\n` trên 1 dòng.

*Ghi chú về phiếu 4b:* hàm `NormalizeUserAgent` trong `SessionService.cs:246-261` được sửa thêm khi làm review phiếu 4b để bỏ ký tự `\0` (tránh lỗi Postgres `22021` trên cột `varchar(400)`).

## 4. Các kỹ thuật dùng

### 4.1 Access token JWT ký bằng ES256 (bất đối xứng)
- **Là gì:** JWT giống tấm vé ghi sẵn thông tin (`sub` là id người dùng, `sid` là id phiên, `auth_time`, `iat`, `exp`) kèm chữ ký chống sửa ở cuối. **ES256** dùng cặp khóa khác nhau: khóa riêng chỉ API giữ để ký, khóa công khai để bất kỳ ai cần kiểm chữ ký xác minh.
- **Dùng ở đâu:** nạp và kiểm khóa P-256 ở `JwtOptions.cs:28-63` (chỉ nhận khóa riêng có đủ `D`, độ dài 256 bit, OID P-256); ký vé ở `AccessTokenIssuer.cs:12-32` (tắt giờ mặc định của thư viện tại dòng `10`); ghim thuật toán `ES256` ở `SessionAuthentication.cs:53`.
- **Vì sao cần:** Khớp mẫu spec (`alg: ES256`) và chặn lỗi tấn công giả chữ ký kiểu `alg: none` hoặc đổi thuật toán sang `HS256`. Nếu bỏ ghim `ValidAlgorithms`, kẻ xấu có thể gửi vé không chữ ký hoặc lợi dụng khóa công khai làm khóa bí mật HS256.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | HS256 (khóa đối xứng) | Ngắn gọn, ký nhanh hơn vài chục micro-giây | Một khóa dùng cho cả ký lẫn kiểm; chia sẻ cho service khác dễ lộ quyền ký | Không khớp spec và kém an toàn khi tách AI service sau này |
  | RS256 (RSA 2048) | Phổ biến lâu đời | Khóa PEM và chữ ký dài hơn nhiều so với ES256 | ES256 gọn và hiện đại hơn trên cùng mức bảo mật |

- **Có tối ưu hơn được không:** Ở tải dưới 1 request/giây, P-256 không tốn đáng kể. Khi cần xoay khóa không gián đoạn (nhiều khóa ký cùng lúc), sẽ cần thêm `kid` trong header và danh sách khóa công khai cũ. Việc đó tốn thêm cấu hình và logic chọn khóa, chưa cần ở Đợt 1.

### 4.2 JWT ngắn hạn 5 phút kết hợp kiểm phiên trong DB mỗi request
- **Là gì:** Access token chỉ sống 5 phút, nhưng mỗi khi nhận request đã đăng nhập, API vẫn tra bảng `sessions` theo `sid` để xem phiên đã bị thu hồi hoặc quá hạn 7/90 ngày chưa.
- **Dùng ở đâu:** hằng số thời hạn tại `JwtOptions.cs:15-19`; kiểm hạn theo `TimeProvider` tại `SessionAuthentication.cs:56-58`, `84-108`; tra bảng `sessions` tại `SessionAuthentication.cs:128-140`.
- **Vì sao cần:** Đáp ứng BR-17 và TC-56: bấm Đăng xuất hoặc đổi mật khẩu phải chặn token cũ ngay lập tức. Nếu bỏ kiểm DB, người cầm token cũ vẫn gọi API thêm tới 5 phút sau khi đăng xuất.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | JWT thuần không tra DB | Không tốn 1 câu SELECT mỗi request | Không thu hồi ngay được khi đăng xuất | Trái BR-17 và TC-56 |
  | Session cookie thuần (opaque ID) | Thu hồi ngay, không cần ký JWT | API phải đọc định danh phiên kiểu cookie, trái mô hình BFF dùng JWT | ADR-0003 đã chốt BFF cầm JWT |

- **Có tối ưu hơn được không:** Khi tải tăng lớn (ví dụ hàng trăm request/giây) và 1 câu SELECT khóa chính UUID trở thành nút thắt, có thể thêm cache ngắn 5 đến 30 giây trong RAM hoặc Redis (chấp nhận thu hồi trễ bằng TTL cache hoặc phát tín hiệu xóa cache). Đổi lại phải vận hành thêm cache và chấp nhận nguy cơ dữ liệu lệch tạm thời.

### 4.3 Xoay vòng refresh token và phát hiện dùng lại (token reuse)
- **Là gì:** Refresh token giống phiếu đổi vé dùng đúng 1 lần. Đổi `R1` lấy `R2` thì `R1` bị gạch tên. Nếu `R1` xuất hiện lần nữa, API coi như vé đã lộ nên hủy luôn cả phiên (kể cả `R2`) và báo email cho chủ tài khoản.
- **Dùng ở đâu:** tạo token mới (`min(now + 7 ngày, absolute_expires_at)`) tại `SessionService.cs:227-240`; giữ nguyên `auth_time` tại `SessionService.cs:153-154`; nhánh thu hồi do dùng lại tại `SessionService.cs:83-89`, `137-139`, `180-217`.
- **Vì sao cần:** Đáp ứng BR-18, TC-58, TC-59c và TC-153b. Nếu bỏ bước kiểm dùng lại, kẻ trộm cầm `R1` cứ đổi token song song với chủ tài khoản mà không ai phát hiện. Nếu gửi cảnh báo cả khi phiên đã thu hồi sẵn thì kẻ xấu spam email người dùng được.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Refresh token cố định (không xoay) | Đơn giản, không bị lỗi mạng làm mất phiên | Lộ 1 lần là kẻ xấu dùng tới 90 ngày không hay biết | Trái BR-18 |
  | Grace window (cho phép `R1` sống thêm vài giây sau khi đổi) | Chịu được mạng chập chờn hoặc tab đua nhau | Mở khe cho kẻ xấu dùng lại token trong cửa sổ đó | BFF đã có single-flight (ADR-0003); rủi ro rớt mạng được chấp nhận |

- **Có tối ưu hơn được không:** Nếu sau này người dùng trên mạng di động yếu thường xuyên bị đăng xuất oan do API đổi `R1` sang `R2` xong nhưng BFF rớt mạng trước khi nhận `R2`, có thể cân nhắc cửa sổ ân hạn 5 đến 10 giây chỉ trả lại đúng cặp token đã tạo. Đổi lại logic lưu/mã hóa token phức tạp hơn.

### 4.4 Khóa dòng `sessions` (`FOR NO KEY UPDATE`) và `UPDATE` có điều kiện
- **Là gì:** Trong cùng một transaction, khi hai người cùng sửa `sessions` và `refresh_tokens`, ta luôn **khóa dòng `sessions` trước** bằng câu `SELECT revoked_at FROM sessions WHERE id = ... FOR NO KEY UPDATE`. Sau đó mọi lệnh đổi trạng thái (`used_at`, `revoked_at`) đều đặt điều kiện vào mệnh đề `WHERE` trong SQL để chỉ 1 request thắng.
- **Dùng ở đâu:**
  - Khóa dòng `sessions` không điều kiện đầu transaction trong `RefreshAsync`: `SessionService.cs:103-112`.
  - Đánh dấu token cũ kèm kiểm phiên chưa thu hồi: `SessionService.cs:122-125`.
  - Thu hồi phiên trong `LogoutAsync`: `SessionService.cs:163-172` (`sessions` trước, `refresh_tokens` sau).
  - Thu hồi phiên vì dùng lại trong `RevokeForReuseInTransactionAsync`: `SessionService.cs:184-197`.
- **Vì sao cần:** Nếu chỉ dựa vào `UPDATE last_seen_at` (chỉ chạy khi cách lần trước từ 5 phút), lúc phiên mới dùng dưới 5 phút thì câu `UPDATE` khớp 0 dòng và không khóa `sessions`. Khi đó `LogoutAsync` chạy xen trước `INSERT R2` được vì khóa ngoại `session_id` chỉ lấy `FOR KEY SHARE` (không xung đột với `FOR NO KEY UPDATE` của lệnh thu hồi phiên). Kết quả: không deadlock nhưng sót `R2` có `used_at IS NULL` sau khi phiên đã đăng xuất. Khóa chủ động đầu transaction chặn hẳn lỗi đó.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đọc entity rồi đổi cờ và `SaveChanges` | Code C# ngắn | Hai request cùng đọc `UsedAt == null` rồi cùng cấp token mới | Lỗi tranh chấp (race condition) |
  | Chỉ dựa vào `UPDATE last_seen_at` | Bớt 1 câu SQL khi >= 5 phút | Dưới 5 phút không khóa `sessions`, sót `R2` | Sai khi đăng xuất trùng lúc làm mới |
  | Khóa cả bảng hoặc `SERIALIZABLE` | An toàn cao | Dễ bị lỗi retry `40001`, chậm hơn | Quá nặng so với khóa đúng 1 dòng theo UUID |

- **Có tối ưu hơn được không:** Hiện thêm 1 câu `SELECT ... FOR NO KEY UPDATE` theo khóa chính UUID tốn dưới 1 ms ở tải nhỏ. Nếu tải rất cao thì chỉ cần tối ưu khi đo thấy lock contention trên cùng một phiên (hiếm vì mỗi người chỉ có 1 BFF single-flight).

### 4.5 Chỉ lưu hash SHA-256 của refresh token
- **Là gì:** Chuỗi gốc `rt_...` chỉ trả về 1 lần cho BFF. Trong bảng `refresh_tokens`, DB chỉ lưu mã băm một chiều SHA-256. Mỗi lần BFF gửi token lên, API băm chuỗi đó rồi mới tra DB.
- **Dùng ở đâu:** `BuildRefreshToken` tại `SessionService.cs:227-240` (32 byte ngẫu nhiên + tiền tố `rt_`); `HashRefreshToken` tại `SessionService.cs:243-244`, dùng ở dòng `58` và `236`.
- **Vì sao cần:** Nếu lộ DB hoặc bản sao lưu, kẻ xấu vẫn không lấy được chuỗi `rt_...` gốc để mạo danh.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Lưu nguyên văn token | Tra cứu dễ khi debug | Lộ DB là mất toàn bộ phiên còn sống | Nguy hiểm bảo mật |
  | Băm chậm (Argon2 / PBKDF2) | Rất tốt cho mật khẩu ngắn | Tốn CPU vô ích và không tìm nhanh bằng unique index (mỗi lần phải có salt riêng) | Refresh token dài 256 bit ngẫu nhiên, không dò từ điển được |

- **Có tối ưu hơn được không:** Không cần đổi. SHA-256 là chuẩn tối ưu cho token ngẫu nhiên entropy cao.

### 4.6 Giảm tần suất ghi `last_seen_at` (5 phút/lần)
- **Là gì:** Cột `last_seen_at` chỉ dùng để xét hạn 7 ngày không dùng, nên không cần ghi ở mọi click. API chỉ cập nhật cột này khi lần ghi trước đã cách ít nhất 5 phút.
- **Dùng ở đâu:** hằng số tại `JwtOptions.cs:20`; trong `SessionAuthentication.cs:143-149` và `SessionService.cs:115-118`.
- **Vì sao cần:** Đáp ứng BR-17 và TC-112. Nếu bỏ điều kiện 5 phút, mỗi lần tải trang gọi 5 API sẽ sinh 5 lần ghi DB và nhiều rác WAL/MVCC trong Postgres.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Ghi `last_seen_at` ở mọi request | Chính xác tới từng giây | Tốn ghi DB gấp nhiều lần, tạo tranh chấp dòng khi mở nhiều tab | Không cần thiết cho ngưỡng 7 ngày |
  | Chỉ ghi lúc refresh token (không ghi ở middleware) | Bớt code kiểm ở middleware | Đúng ra vẫn lệch tối đa 5 phút nhưng làm `last_seen_at` phụ thuộc hoàn toàn vào vòng đời JWT | Phiếu 4a và TC-112 yêu cầu ghi theo 5 phút ở `OnTokenValidated` |

- **Có tối ưu hơn được không:** Nếu sau này cần chính xác hơn hoặc bớt ghi hơn nữa, có thể tăng khoảng cách lên 15 đến 30 phút (vẫn rất nhỏ so với 7 ngày). Ở tải hiện tại, 5 phút là hợp lý.

### 4.7 Email outbox trong cùng transaction
- **Là gì:** Khi phát hiện dùng lại token, API không tự kết nối Resend/SMTP ngay giữa request. API ghi 1 dòng việc cần gửi vào bảng `email_outbox` ngay trong transaction thu hồi phiên; sau khi commit, worker nền mới gửi.
- **Dùng ở đâu:** gọi `emailOutbox.Enqueue(...)` tại `SessionService.cs:206-213` (sau bước `revoked == 1` tại dòng `184-193`); mẫu email tại `TokenReuseAlertEmail.cs:14-33`.
- **Vì sao cần:** Nếu DB lỗi rồi rollback thì không gửi email báo động giả. Nếu nhà cung cấp email tạm chậm thì request làm mới vẫn trả `401 reused` ngay. Payload chỉ mang `Device` và `At` (`TokenReuseAlertEmail.cs:12`), không chứa token hay bí mật.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Gửi SMTP/Resend thẳng trong request | Không cần bảng `email_outbox` | Chậm request; lỗi mạng mất email hoặc thu hồi fail vẫn gửi email | Không tin cậy |
  | Hàng đợi riêng (RabbitMQ, SQS) | Tách hẳn worker ở tải lớn | Tốn tiền và công vận hành | Trái nguyên tắc 0 đồng (ADR-0002) |

- **Có tối ưu hơn được không:** Đủ dùng tới khi tải tăng nhiều lần hoặc có nhiều loại job nền phức tạp.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Mỗi lớp bù đúng một lỗ hổng của lớp khác:
- **Có ES256 mà không tra DB mỗi request:** bấm Đăng xuất xong token cũ vẫn chạy thêm 5 phút.
- **Có xoay vòng token mà không có `UPDATE ... WHERE used_at IS NULL`:** hai request cầm `R1` cùng lúc đều thành công, cấp ra 2 token mới mà không phát hiện dùng lại.
- **Có `UPDATE` có điều kiện mà không có `if (revoked == 0)` trước khi gọi outbox:** hai request dùng lại token sẽ gửi lặp nhiều email cảnh báo (sai TC-153b).
- **Có `LogoutAsync` khóa `sessions` trước `refresh_tokens` mà `RefreshAsync` không khóa `sessions` ngay đầu transaction:** ở mốc dưới 5 phút, `R2` mới có thể bị bỏ sót với `used_at IS NULL` dù phiên đã thu hồi.
- **Có outbox nhưng đặt ngoài transaction:** DB rollback vẫn gửi email giả, hoặc tiến trình chết giữa chừng thì người dùng không bao giờ được cảnh báo.
- **Có lưu hash mà quên tắt log token:** lộ log vẫn chiếm được phiên người dùng.

## 6. Lỗi đã gặp và đã sửa trong lúc làm
Hai lỗi thật của phiếu 4a từ bảng "Nhật ký sửa lỗi" trong [`AGENTS.md`](../../AGENTS.md):

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| `dotnet restore` báo lỗ hổng mức cao (`NU1903`) sau khi thêm JwtBearer | Gói `Microsoft.AspNetCore.Authentication.JwtBearer` `10.0.16` kéo theo gói gián tiếp `Microsoft.Bcl.Cryptography` `10.0.2` dính `GHSA-jhxf-6qff-p2jg` (bản vá là `10.0.16`). Do bật cảnh báo thành lỗi (`TreatWarningsAsErrors`) nên restore đỏ | Chạy `dotnet restore` / kiểm gói khi làm phiếu 4a (ghi nhận trong `docs/quy-trinh/phieu-4a-cau-hoi.md`) | Bật `CentralPackageTransitivePinningEnabled` và ghim `Microsoft.Bcl.Cryptography` lên `10.0.16` tại `apps/api/Directory.Packages.props:5`, `14` (không thêm reference thừa vào `.csproj`) | Chạy `dotnet list package --vulnerable --include-transitive` sau mỗi lần thêm gói |
| Làm mới token và đăng xuất chạy cùng lúc để sót refresh token mới (`used_at IS NULL`) | Ở phiên mới hoạt động dưới 5 phút, `UPDATE last_seen_at` khớp 0 dòng nên `RefreshAsync` không khóa dòng `sessions`. Lệnh `INSERT refresh_tokens` chỉ lấy khóa `FOR KEY SHARE` (không chặn `FOR NO KEY UPDATE` của `LogoutAsync`), nên `LogoutAsync` quét `refresh_tokens` theo snapshot cũ và bỏ sót `R2` | Review và phân tích tranh chấp khóa dòng của Postgres | Thêm `SELECT revoked_at AS "Value" FROM sessions WHERE id = {row.SessionId} FOR NO KEY UPDATE` ngay đầu transaction ở `SessionService.cs:103-112` để giữ chặt thứ tự khóa `sessions` rồi `refresh_tokens` | `Tranh_chap_logout_truoc_INSERT_refresh_token_khong_de_sot_token_used_at_null` trong `SessionTests.cs:434` (dùng `OneShotCommandInterceptor` tại dòng `805` và kiểm `pg_stat_activity` qua `WaitForLockWaitAsync` tại dòng `726`, không dùng `Task.Delay`) |

**Các điểm đã chốt tạm trong `docs/quy-trinh/phieu-4a-cau-hoi.md`:**
- `refreshToken` rỗng hoặc sai tiền tố `rt_` trả `401 expired` (`SessionService.cs:51-55`), không trả `400` để không lộ định dạng token.
- `POST /api/auth/logout` bỏ qua toàn bộ kiểm tra DB (cả `revoked_at` lẫn 7/90 ngày) miễn là JWT đúng chữ ký và còn hạn (`SessionAuthentication.cs:119-122`), giúp đăng xuất luôn idempotent.
- `JwtOptions.TryLoadSigningKey` (`JwtOptions.cs:38`) đổi `\n` thành xuống dòng thật để `.env` local viết khóa PEM trên 1 dòng; không sửa `EnvFile.cs`.
- Khi làm mới token thành công cũng cập nhật `last_seen_at` theo ngưỡng 5 phút (`SessionService.cs:115-118`).
- Chưa kiểm `users.status` (`PendingDeletion`) vì xóa tài khoản thuộc Đợt 2.

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Quên `options.MapInboundClaims = false` | Claim `sub` bị đổi tên dài, `WriteRateLimit` và endpoint không đọc được user id | `Tao_phien_roi_goi_whoami_bang_access_token_tra_200_dung_user_id` (`SessionTests.cs:90`) |
| Không ghim `ValidAlgorithms = [ES256]` | Chấp nhận token `alg: none` hoặc bị tấn công đổi thuật toán | `Khong_co_token_sai_chu_ky_alg_none_va_het_han_5m31s_deu_tra_401` (`SessionTests.cs:127`) |
| Quên `SetDefaultTimesOnTokenCreation = false` | Thư viện tự lấy giờ máy thật cho `nbf`, sai khi tua đồng hồ test | Các test tua đồng hồ trong `SessionTests.cs` |
| Đặt `auth_time = now` khi làm mới token | Né được ngưỡng xác thực lại 10 phút chỉ bằng cách xoay token | `TC58_va_TC153b_Lam_moi_xoay_vong_va_phat_hien_dung_lai_R1_chi_gui_1_email` (`SessionTests.cs:251`) |
| Kiểm `UsedAt` trước khi kiểm `RevokedAt` | Phiên đã thu hồi vẫn bị báo `reused` và gửi thêm email cảnh báo | `Dang_xuat_roi_dung_refresh_token_tra_401_expired_va_khong_gui_email` (`SessionTests.cs:203`) |
| Không có `UPDATE ... WHERE used_at IS NULL` | Hai request làm mới song song đều trả `200` | `Hai_request_lam_moi_cung_R1_song_song_chi_dung_1_lan_200_va_1_lan_401_reused` (`SessionTests.cs:297`), `Tranh_chap_token_bi_danh_dau_used_truoc_UPDATE_tra_401_reused_va_gui_1_email` (`SessionTests.cs:322`) |
| Bỏ kiểm `sessions.revoked_at IS NULL` khi đánh dấu token | Phiên bị thu hồi qua đường khác vẫn cấp token mới | `Tranh_chap_phien_bi_thu_hoi_truoc_UPDATE_danh_dau_token_tra_401_expired_khong_tao_token_moi` (`SessionTests.cs:355`) |
| Quên `if (revoked == 0)` trước khi xếp email | Hai request dùng lại đua nhau gửi trùng email cảnh báo | `Tranh_chap_phien_da_thu_hoi_truoc_UPDATE_reuse_tra_401_expired_va_khong_gui_email_moi` (`SessionTests.cs:392`) |
| Quên giới hạn hạn refresh token theo `absolute_expires_at` | Ngày 89 cấp vé sống tới ngày 96, vượt mốc 90 ngày | `TC59b_va_TC59c_Ngay_89_lam_moi_duoc_khong_vuot_90_ngay_va_ngay_90_cong_1_phut_bi_tu_choi` (`SessionTests.cs:538`) |
| Quên ngoại lệ `AllowRevokedSessionMetadata` cho logout | Đăng xuất lần 2 bị `401` thay vì `204` | `Dang_xuat_2_lan_voi_cung_access_token_deu_tra_204` (`SessionTests.cs:179`) |
| In giá trị `Auth__JwtSigningKey` khi báo lỗi cấu hình | Lộ khóa ký ngay trong log khởi động | `Thieu_hoac_sai_Auth_JwtSigningKey_thi_khong_khoi_dong_va_khong_lo_gia_tri` (`SessionTests.cs:606`) |

## 8. Câu hỏi tự kiểm

1. **Vì sao LearnOps ký JWT bằng ES256 thay vì HS256?**
   <details><summary>Đáp án</summary>
   ES256 dùng cặp khóa bất đối xứng: chỉ API giữ khóa riêng để ký, bên khác chỉ cần khóa công khai để kiểm. Nếu lộ khóa kiểm vẫn không giả mạo được token. HS256 dùng chung một khóa bí mật cho cả ký lẫn kiểm nên rủi ro lớn hơn khi mở rộng thêm service.
   </details>

2. **Access token chỉ sống 5 phút, sao API vẫn phải đọc bảng `sessions` trên mỗi request?**
   <details><summary>Đáp án</summary>
   Vì JWT thuần không thể thu hồi trước khi hết hạn. Nếu người dùng bấm Đăng xuất hoặc đổi mật khẩu, token đã ký vẫn còn hợp lệ về chữ ký tới hết 5 phút. Tra `sessions.revoked_at` mỗi request đảm bảo thu hồi có hiệu lực ngay (BR-17, TC-56) và bắt được phiên quá hạn 7/90 ngày.
   </details>

3. **Vì sao `RefreshAsync` phải chạy `SELECT ... FOR NO KEY UPDATE` đầu transaction thay vì chỉ dựa vào `UPDATE last_seen_at`?**
   <details><summary>Đáp án</summary>
   Khi phiên mới dùng dưới 5 phút, `UPDATE last_seen_at` khớp 0 dòng nên không khóa dòng `sessions`. Lúc đó `LogoutAsync` vẫn chạy chen trước `INSERT R2` được (vì khóa ngoại chỉ lấy `FOR KEY SHARE`, tương thích với `FOR NO KEY UPDATE`), dẫn tới sót `R2` có `used_at IS NULL` dù phiên đã thu hồi. Khóa chủ động đầu transaction giữ chặt thứ tự khóa `sessions` trước `refresh_tokens` ở mọi nhánh.
   </details>

4. **Chuyện gì xảy ra nếu trong `RefreshAsync` ta quên kiểm `if (revoked == 0)` trước khi gọi `emailOutbox.Enqueue`?**
   <details><summary>Đáp án</summary>
   Hai request dùng lại token chạy song song (hoặc các lần gửi lại sau) sẽ cùng xếp nhiều email `TokenReuseAlert` vào hàng đợi dù phiên chỉ bị thu hồi đúng một lần, vi phạm TC-153b và tốn hạn mức gửi email.
   </details>

5. **Vì sao khi làm mới token ta không cập nhật `auth_time` thành giờ hiện tại?**
   <details><summary>Đáp án</summary>
   `auth_time` ghi lại lần gần nhất người dùng tự xác thực (nhập mật khẩu). Các thao tác nhạy cảm đòi hỏi `auth_time` tối đa 10 phút (phiếu 4e). Nếu làm mới token đẩy `auth_time` lên giờ hiện tại, ai giữ phiên cũng né được bước xác thực lại mãi mãi.
   </details>

6. **Vì sao refresh token chỉ băm SHA-256 thay vì PBKDF2 hay Argon2 như mật khẩu?**
   <details><summary>Đáp án</summary>
   Mật khẩu do người chọn nên dễ đoán, cần thuật toán chậm và salt riêng để chống dò khi lộ DB. Refresh token sinh ngẫu nhiên 32 byte (256 bit), không thể dò bằng từ điển, nên SHA-256 vừa an toàn vừa tra được nhanh trên unique index.
   </details>

7. **(Phỏng vấn) Nếu tải tăng 100 lần (100 request/giây) và chạy 2 bản API, bạn có phải sửa cơ chế phiên và token không, sửa phần nào?**
   <details><summary>Đáp án</summary>
   Phần xoay vòng token và phát hiện dùng lại vẫn đúng khi chạy nhiều bản API vì khóa dòng `FOR NO KEY UPDATE` và `UPDATE` có điều kiện nằm trong PostgreSQL. Nút thắt cần đo trước là câu SELECT tra `sessions` ở mỗi request và lượng kết nối DB. Nếu độ trễ tăng vượt NFR-01, có thể thêm cache ngắn (5 đến 30 giây) trong Redis dùng chung giữa 2 bản API và xóa cache khi đăng xuất/thu hồi (chấp nhận đánh đổi thêm chi phí vận hành Redis). Cũng cần đảm bảo cả 2 bản API cùng dùng chung một biến khóa ký `Auth__JwtSigningKey`.
   </details>

## 9. Tài liệu tham khảo
- [RFC 7519 – JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- [RFC 7518 – JSON Web Algorithms (ES256)](https://datatracker.ietf.org/doc/html/rfc7518#section-3.4)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [RFC 9700 – OAuth 2.0 Security Best Current Practice (Refresh Token Rotation)](https://datatracker.ietf.org/doc/html/rfc9700#section-4.14)
- [Microsoft Learn – Configure JWT bearer authentication in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-jwt-bearer-authentication)
- [EF Core – ExecuteUpdate and ExecuteDelete](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete)
- [PostgreSQL Documentation – Explicit Locking & Deadlocks](https://www.postgresql.org/docs/current/explicit-locking.html)
- Tài liệu nội bộ: `docs/adr/0003-dang-nhap-bff.md`, `docs/adr/0001-tach-service.md`, `docs/srs.md` (FR-12, BR-16..18, NFR-02).
