# 04a – Phiên đăng nhập và token (làm mới, đăng xuất): kỹ thuật dùng

Phiếu: `docs/quy-trinh/phieu/4a-phien-va-token.md` · PR: (chờ mở) · Spec: `docs/api/xac-thuc/lam-moi-token.md`, `docs/api/xac-thuc/dang-xuat.md`

Tài liệu này giúp bạn hiểu code phiên đăng nhập và token làm việc ra sao, vì sao chọn từng kỹ thuật, và nếu bỏ bớt một lớp thì hệ thống hỏng ở chỗ nào.

## 1. Bài toán
Mỗi khi người dùng đã đăng nhập gọi API, hệ thống phải trả lời nhanh 3 câu hỏi: *đúng là token do máy chủ cấp không, phiên này còn sống không, và có ai đang dùng trộm token cũ không?*
Điểm khó nằm ở hai chỗ: (1) JWT thuần rất nhanh nhưng không thu hồi ngay được khi bấm Đăng xuất hay đổi mật khẩu, và (2) khi hai request cùng gửi một refresh token (do mạng trễ hoặc kẻ xấu đánh cắp), hệ thống phải đảm bảo **không bao giờ cấp 2 token mới**, đồng thời chỉ gửi **đúng 1 email cảnh báo**.
Ngoài ra, mọi khóa ký và token đều là bí mật nên không được lưu nguyên bản trong DB hay lộ ra log/thông báo lỗi.

## 2. Các kỹ thuật dùng

### 2.1 Access token JWT ký bằng ES256 (bất đối xứng)
- **Là gì:** JWT giống như một tấm vé giấy có ghi sẵn thông tin người giữ (`sub` = mã user, `sid` = mã phiên, `auth_time`, `iat`, `exp`) và có chữ ký chống sửa ở cuối. **ES256** (ECDSA trên đường cong P-256) dùng *một cặp khóa*: khóa riêng (chỉ API giữ) để ký vé, khóa công khai để kiểm vé. Khác với **HS256** dùng chung một bí mật cho cả ký lẫn kiểm.
- **Dùng ở đâu trong code:**
  - Nạp và kiểm khóa riêng P-256 lúc khởi động: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/JwtOptions.cs:28-63`
  - Ký token 5 phút với claim tối thiểu (chuẩn hóa `expiresAt` từ `exp` để khớp từng giây): `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/AccessTokenIssuer.cs:12-32`
  - Ép chỉ chấp nhận thuật toán `ES256` (chặn `alg: none` nhờ cả `RequireSignedTokens = true` mặc định lẫn `ValidAlgorithms`, và chặn chuyển sang `HS256`): `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs:53`
- **Vì sao chọn:** Khớp mẫu response trong spec (`alg: ES256`) và sẵn sàng tách trách nhiệm sau này: nếu một service khác (ví dụ AI service Đợt 2) cần tự kiểm chữ ký JWT thì chỉ cần đưa khóa công khai, không bao giờ phải chia sẻ khóa ký. Đồng thời nếu khóa kiểm bị lộ cũng không ai giả mạo được token mới.
- **Đánh đổi:** Khóa PEM dài hơn chuỗi bí mật HS256 và phải xử lý định dạng xuống dòng trong `.env` (`JwtOptions.cs:38`). Ký/kiểm bằng P-256 chậm hơn HMAC vài chục micro-giây nhưng không đáng kể với tải `< 1 QPS`.
- **Phương án đã loại:** HS256 (dùng chung bí mật giữa bên ký và bên kiểm, dễ nhầm khi mở rộng nhiều service; và từng dính lỗi kinh điển khi code kiểm không ghim thuật toán).

### 2.2 JWT ngắn hạn (5 phút) + kiểm phiên trong DB mỗi request
- **Là gì:** Access token chỉ sống 5 phút (sai lệch đồng hồ tối đa 30 giây), nhưng API vẫn tra bảng `sessions` theo `sid` mỗi lần nhận request để biết phiên đã bị thu hồi hay hết hạn chưa.
- **Dùng ở đâu trong code:**
  - Khai báo 5 phút, `ClockSkew` 30 giây, 7 ngày không dùng, 90 ngày tối đa: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/JwtOptions.cs:15-19`
  - Kiểm `LifetimeValidator` theo `TimeProvider` (để test tua đồng hồ được): `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs:57-58`, `84-108`
  - Kiểm `sessions` trong `OnTokenValidated`: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs:128-140`
- **Vì sao chọn:** Đáp ứng **BR-17** và **TC-56**: bấm Đăng xuất hoặc thu hồi từ xa phải có hiệu lực ngay lập tức, không được chờ token hết hạn. Còn việc JWT sống 5 phút giới hạn thiệt hại nếu token lọt ra ngoài và khớp luồng làm mới của BFF (ADR-0003).
- **Đánh đổi:** Được khả năng thu hồi tức thì; mất 1 lần đọc DB theo khóa chính (`sid`) trên mỗi request đã đăng nhập. Với tải `< 1 QPS`, tra khóa chính UUID trong PostgreSQL tốn dưới 1 ms.
- **Phương án đã loại:** JWT thuần không tra DB (không làm được BR-17/TC-56; đăng xuất xong người cầm token cũ vẫn gọi API thêm tới 5 phút).

### 2.3 Xoay vòng refresh token và phát hiện dùng lại (token reuse)
- **Là gì:** Refresh token giống tấm phiếu đổi vé dùng đúng **1 lần**. Khi BFF đổi `R1` lấy `R2`, `R1` bị đánh dấu đã dùng. Nếu sau đó có ai gửi lại `R1`, máy chủ suy luận `R1` đã bị đánh cắp (hoặc lộ), nên thu hồi luôn cả phiên (kể cả `R2`) và gửi email cảnh báo cho chủ tài khoản.
- **Dùng ở đâu trong code:**
  - Sinh token 32 byte ngẫu nhiên có tiền tố `rt_` và tính hạn `min(now + 7 ngày, absolute_expires_at)`: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:219-241`
  - Giữ nguyên `auth_time` ban đầu khi cấp access token mới (tránh làm mới token vô tình gia hạn ngưỡng xác thực lại 10 phút): `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:152-154`
  - Nhánh phát hiện dùng lại, thu hồi phiên và vô hiệu toàn bộ token chưa dùng: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:83-89`, `127-140`, `180-217`
- **Vì sao chọn:** Đáp ứng **BR-18**, **TC-58**, **TC-59 c**, **TC-153 b**. Nếu phiên đã thu hồi trước đó (ví dụ do logout, đổi mật khẩu hoặc đã báo `reused` rồi) thì trả `401 expired` và **không** gửi email cảnh báo thêm (`SessionService.cs:78-81`, `129-135`, `190-193`).
- **Đánh đổi:** Rủi ro chấp nhận (ADR-0003): nếu API đã đổi `R1` → `R2` mà mạng rớt giữa chừng làm BFF không nhận được `R2`, lần sau BFF gửi lại `R1` sẽ bị coi là dùng lại và người dùng phải đăng nhập lại.

### 2.4 Khóa dòng `sessions` (`FOR NO KEY UPDATE`) kết hợp `UPDATE` có điều kiện
- **Là gì:** Trong nhánh làm mới bình thường, ngay đầu transaction ta khóa dòng `sessions` không điều kiện bằng `SELECT revoked_at FROM sessions WHERE id = @sid FOR NO KEY UPDATE` (SQL thô có tham số) rồi kiểm `revoked_at IS NULL` ngay. Với các bước đổi trạng thái (`used_at`, `revoked_at`), ta đẩy điều kiện kiểm tra thẳng vào mệnh đề `WHERE` của câu `UPDATE` trong PostgreSQL để chỉ đúng 1 request thắng (`1` dòng = thắng, `0` dòng = có người đi trước).
- **Dùng ở đâu trong code:**
  - Khóa dòng `sessions` không điều kiện đầu transaction của `RefreshAsync` và kiểm `revoked_at IS NULL`: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:103-112`
  - Đánh dấu refresh token cũ kèm điều kiện phiên chưa thu hồi: `Where(t => t.Id == row.TokenId && t.UsedAt == null && db.Sessions.Any(s => s.Id == t.SessionId && s.RevokedAt == null)).ExecuteUpdateAsync(...)` tại `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:122-125`
  - Thu hồi phiên vì dùng lại: `Where(s => s.Id == row.SessionId && s.RevokedAt == null).ExecuteUpdateAsync(...)` tại `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:184-188`
  - Giữ chặt thứ tự khóa `sessions → refresh_tokens` ở mọi đường: `refresh` (`SessionService.cs:103-106`), `logout` (`SessionService.cs:163-172`), `reuse` (`SessionService.cs:184-197`)
- **Vì sao chọn (cơ chế `FOR NO KEY UPDATE` vs `FOR KEY SHARE`):**
  - Trước đây code dựa vào câu `UPDATE sessions SET last_seen_at ... WHERE last_seen_at <= staleBefore` để "chạm `sessions` trước". Khi phiên mới hoạt động **< 5 phút**, câu đó khớp **0 dòng** nên thực tế **không lấy khóa dòng nào trên `sessions`**.
  - Ở trạng thái đó, khi `LogoutAsync`/`RevokeForReuse` chạy chen trước `INSERT refresh_tokens (R2)`, `INSERT` chỉ lấy khóa **`FOR KEY SHARE`** trên `sessions` (để bảo vệ khóa ngoại `session_id`). Vì **`FOR KEY SHARE` tương thích với `FOR NO KEY UPDATE`** mà `UPDATE sessions SET revoked_at = ...` lấy, hai giao dịch **không deadlock**, nhưng `LogoutAsync` có thể bỏ sót `R2` mới chèn (để `R2.used_at IS NULL` sau khi câu `UPDATE refresh_tokens` chạy xong theo snapshot `READ COMMITTED` cũ).
  - Thêm `SELECT ... FOR NO KEY UPDATE` không điều kiện ngay đầu transaction buộc `LogoutAsync`/`RevokeForReuse` phải chờ `RefreshAsync` commit xong rồi mới đánh dấu thu hồi phiên và quét `refresh_tokens` theo snapshot mới, nên **không bao giờ để sót `R2` có `used_at IS NULL`**, đồng thời giữ đúng thứ tự khóa `sessions → refresh_tokens`.
- **Đánh đổi:** Thêm 1 câu `SELECT ... FOR NO KEY UPDATE` rất nhẹ theo khóa chính UUID ở nhánh làm mới bình thường (tải `< 1 QPS` nên không đáng kể), đổi lại loại bỏ hoàn toàn trường hợp biên sót `R2`.
- **Phương án đã loại:** Đọc entity rồi đổi `UsedAt` và `SaveChanges` (2 request cùng đọc `UsedAt == null` rồi cùng thành công → cấp 2 token mới); chỉ dựa vào `UPDATE last_seen_at` (không khóa `sessions` khi `< 5 phút`, vẫn sót `R2`).

### 2.5 Chỉ lưu hash SHA-256 của refresh token
- **Là gì:** Chuỗi gốc `rt_...` chỉ trả về đúng 1 lần cho BFF. Trong bảng `refresh_tokens`, DB chỉ lưu mã băm một chiều **SHA-256** (`bytea`, có unique index). Khi BFF gửi token lên, API băm chuỗi đó rồi mới tìm trong DB.
- **Dùng ở đâu trong code:** `HashRefreshToken` tại `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:243-244`, dùng khi tạo mới (`SessionService.cs:236`) và khi tra cứu (`SessionService.cs:58`, `64`).
- **Vì sao chọn:** Nếu DB hoặc bản sao lưu bị rò rỉ, kẻ xấu vẫn không lấy được chuỗi `rt_...` gốc để mạo danh người dùng. Vì token có 32 byte ngẫu nhiên (256 bit entropy), không cần băm chậm như mật khẩu (Argon2/PBKDF2) mà SHA-256 là vừa an toàn vừa cực nhanh.
- **Đánh đổi:** Không thể tra cứu token gốc nếu mất; phía BFF phải giữ bản mã hóa trong `bff.sessions`.

### 2.6 Giảm tần suất ghi `last_seen_at` (tối đa 5 phút/lần)
- **Là gì:** Để biết phiên có quá 7 ngày không dùng hay không, ta cần cột `last_seen_at`. Nhưng thay vì cập nhật cột này ở **mọi** request, code chỉ ghi khi lần ghi trước đã cách ít nhất 5 phút.
- **Dùng ở đâu trong code:**
  - Hằng số 5 phút: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/JwtOptions.cs:20`
  - Trong `OnTokenValidated`: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs:143-149`
  - Trong `RefreshAsync`: `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:115-118`
- **Vì sao chọn:** Đáp ứng **BR-17** và **TC-112**: giảm mạnh thao tác ghi vào DB (và giảm tạo rác WAL/row version trong Postgres) khi người dùng bấm liên tục hoặc mở nhiều tab. Điều kiện `s.LastSeenAt <= staleBefore` nằm trong cả `if` (để bỏ qua câu UPDATE luôn) lẫn `WHERE` (để hai request song song ở phút thứ 6 không ghi chồng vô ích).
- **Đánh đổi:** `last_seen_at` có thể trễ tối đa 5 phút so với thao tác thật — hoàn toàn vô nghĩa so với ngưỡng hết hạn 7 ngày.

### 2.7 Outbox email trong cùng transaction
- **Là gì:** Khi phát hiện dùng lại token, API không gọi SMTP/Resend trực tiếp giữa request. Thay vào đó API ghi một dòng vào bảng `email_outbox` **cùng transaction** với lệnh thu hồi phiên; sau khi transaction commit, worker nền mới gửi email.
- **Dùng ở đâu trong code:** `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs:85-88`, `137-139`, `206-213`.
- **Vì sao chọn:** Nếu DB lỗi/rollback thì không bao giờ gửi email cảnh báo giả; nếu SMTP/Resend tạm chậm thì request làm mới vẫn trả `401 reused` ngay và worker tự thử lại email sau. Đồng thời payload chỉ chứa tên trình duyệt (`Device`) và giờ phát hiện (`At`), không chứa token hay bí mật.
- **Đánh đổi:** Email tới trễ vài giây so với gửi trực tiếp, nhưng tin cậy hơn hẳn và không chặn request của người dùng.

## 3. Các kỹ thuật kết hợp với nhau thế nào

```mermaid
sequenceDiagram
  autonumber
  participant F as BFF
  participant A as API (SessionService)
  participant D as PostgreSQL
  participant O as Email Outbox

  F->>A: POST /api/auth/refresh (R1)
  Note over A: Băm SHA-256 (mục 2.5)
  A->>D: Tìm R1 JOIN sessions theo hash
  alt Không có, phiên thu hồi hoặc quá 7/90 ngày
    A-->>F: 401 unauthenticated (reason: expired)
  else R1 đã dùng (fast-path reuse — mục 2.3)
    A->>D: BEGIN transaction
    A->>D: UPDATE sessions SET revoked_at WHERE revoked_at IS NULL
    alt Chưa thu hồi (1 dòng)
      A->>D: Đánh dấu mọi refresh token chưa dùng của phiên
      A->>O: Enqueue TokenReuseAlert (mục 2.7)
      A->>D: COMMIT
      A-->>F: 401 unauthenticated (reason: reused)
    else Đã thu hồi sẵn (0 dòng)
      A->>D: COMMIT
      A-->>F: 401 unauthenticated (reason: expired)
    end
  else R1 chưa dùng và còn hạn
    A->>D: BEGIN transaction
    A->>D: SELECT revoked_at FROM sessions WHERE id=S FOR NO KEY UPDATE (mục 2.4)
    alt Phiên không tồn tại hoặc đã thu hồi
      A->>D: ROLLBACK
      A-->>F: 401 unauthenticated (reason: expired)
    else Phiên còn sống (đã giữ khóa FOR NO KEY UPDATE)
      A->>D: UPDATE sessions SET last_seen_at nếu >= 5 phút (mục 2.6)
      A->>D: UPDATE refresh_tokens SET used_at WHERE id=R1 AND used_at IS NULL AND sessions.revoked_at IS NULL (mục 2.4)
      alt Thắng (1 dòng)
        A->>D: INSERT R2 (hash) + UPDATE R1.replaced_by_id = R2
        A->>D: COMMIT
        Note over A: Ký JWT ES256 5 phút, giữ auth_time (mục 2.1)
        A-->>F: 200 + accessToken + R2
      else 0 dòng (phiên vừa thu hồi hoặc token đã dùng)
        A->>D: Kiểm sessions.revoked_at != null
        alt Phiên đã thu hồi
          A->>D: ROLLBACK
          A-->>F: 401 unauthenticated (reason: expired)
        else Token đã bị dùng — nhánh reused (mục 2.3)
          A->>D: UPDATE sessions SET revoked_at WHERE revoked_at IS NULL
          alt Chưa thu hồi (1 dòng)
            A->>D: Đánh dấu mọi refresh token chưa dùng của phiên
            A->>O: Enqueue TokenReuseAlert (mục 2.7)
            A->>D: COMMIT
            A-->>F: 401 unauthenticated (reason: reused)
          else Đã thu hồi sẵn (0 dòng)
            A->>D: COMMIT
            A-->>F: 401 unauthenticated (reason: expired)
          end
        end
      end
    end
  end
```

Thiếu bất kỳ kỹ thuật nào cũng tạo lỗ hổng:
- Không khóa `sessions` bằng `FOR NO KEY UPDATE` trước khi làm mới (chỉ dựa vào `UPDATE last_seen_at`) → khi `< 5 phút`, `LogoutAsync` vẫn chạy xen trước `INSERT R2` (vì `FOR KEY SHARE` của khóa ngoại tương thích với `FOR NO KEY UPDATE` nên không deadlock), để sót `R2` có `used_at IS NULL` sau khi phiên đã thu hồi.
- Có xoay vòng mà **không** có `UPDATE` có điều kiện (`WHERE used_at IS NULL`) → 2 request `R1` song song cùng cấp token mới (`R2`, `R3`) mà không phát hiện dùng lại.
- Có `UPDATE` có điều kiện mà **không** có `WHERE revoked_at IS NULL` trước khi `Enqueue` → gửi trùng nhiều email cảnh báo (sai TC-153 b).
- Có `sessions` trước `refresh_tokens` ở `LogoutAsync` nhưng ngược lại ở `RefreshAsync` → có nguy cơ deadlock khi người dùng bấm đăng xuất đúng lúc BFF tự làm mới token.
- Có JWT ES256 mà **không** tra DB mỗi request → bấm đăng xuất xong access token cũ vẫn dùng được cho đến hết 5 phút.
- Có outbox mà đặt **ngoài** transaction → phiên thu hồi thất bại vẫn gửi email cảnh báo, hoặc phiên đã thu hồi nhưng server crash trước khi xếp mail thì người dùng không hề được báo.

## 4. Đi theo code
Đọc theo thứ tự sau để dễ nắm từ ngoài vào trong:
1. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/JwtOptions.cs`: mọi hằng số thời hạn (5 phút / 30 giây / 7 ngày / 90 ngày) và cách nạp khóa P-256 an toàn lúc khởi động.
2. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionTokens.cs`: kiểu dữ liệu trả về (`SessionTokens`, `RefreshResult`) và mã lý do (`expired`, `reused`).
3. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/AccessTokenIssuer.cs`: cách ký JWT ES256 dùng `TimeProvider`.
4. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionAuthentication.cs`: middleware kiểm JWT + kiểm bảng `sessions` + cập nhật `last_seen_at` + ngoại lệ bỏ qua kiểm `revoked_at` cho logout.
5. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionService.cs`: toàn bộ nghiệp vụ `CreateAsync`, `RefreshAsync`, `LogoutAsync`.
6. `apps/api/src/LearnOps.Api/Modules/Accounts/Sessions/SessionEndpoints.cs`: nối `POST /api/auth/refresh` và `POST /api/auth/logout` vào HTTP.
7. `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs`: cách gắn thêm trường `reason` vào Problem Details.
8. `apps/api/src/LearnOps.Api/Program.cs`: thứ tự middleware (`InternalKey` → `Authentication` → `Authorization` → `RateLimiter`).
9. `apps/api/tests/LearnOps.Api.Tests/SessionTests.cs`: các bài kiểm thử mô phỏng từng kịch bản.

## 5. Lỗi hay gặp

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Quên `MapInboundClaims = false` | Claim `sub` bị đổi tên thành `ClaimTypes.NameIdentifier`; `WriteRateLimit` và `/test/whoami` không đọc được user id | `Tao_phien_roi_goi_whoami_bang_access_token_tra_200_dung_user_id` |
| Không ghim `ValidAlgorithms = [ES256]` | Mở lỗ hổng chấp nhận token giả `alg: none` hoặc chuyển thuật toán | `Khong_co_token_sai_chu_ky_alg_none_va_het_han_5m31s_deu_tra_401` |
| Quên `SetDefaultTimesOnTokenCreation = false` | Thư viện tự lấy giờ máy thật cho `nbf`, sai khi tua đồng hồ test hoặc lệch giờ | Các test tua đồng hồ trong `SessionTests.cs` |
| Ghi đè `auth_time = now` khi làm mới token | Người dùng cứ làm mới mỗi 5 phút là né được yêu cầu xác thực lại sau 10 phút | `TC58_va_TC153b_Lam_moi_xoay_vong_va_phat_hien_dung_lai_R1_chi_gui_1_email` |
| Kiểm `UsedAt` trước khi kiểm `RevokedAt` | Gửi lại token cũ sau khi phiên đã thu hồi lại báo `reused` và gửi thêm email cảnh báo | `Dang_xuat_roi_dung_refresh_token_tra_401_expired_va_khong_gui_email`, `TC58_va_TC153b_...` |
| Không dùng `UPDATE ... WHERE used_at IS NULL` | Hai request làm mới song song đều thành công (2 lần `200`); riêng `Task.WhenAll` không chắc chắn chen vào giữa `SELECT` và `UPDATE` nên cần interceptor tất định | `Hai_request_lam_moi_cung_R1_song_song_chi_dung_1_lan_200_va_1_lan_401_reused`, `Tranh_chap_token_bi_danh_dau_used_truoc_UPDATE_tra_401_reused_va_gui_1_email` |
| Bỏ điều kiện `sessions.revoked_at IS NULL` khi khóa/đánh dấu token | Nếu phiên bị thu hồi (vd. đổi mật khẩu) xen trước khi làm mới mà không đụng `refresh_tokens`, request làm mới vẫn cấp token mới (`200`) | `Tranh_chap_phien_bi_thu_hoi_truoc_UPDATE_danh_dau_token_tra_401_expired_khong_tao_token_moi` |
| Bỏ khóa `SELECT ... FOR NO KEY UPDATE` trên `sessions` đầu `RefreshAsync` | Khi `last_seen_at` < 5 phút, `UPDATE last_seen_at` không khóa dòng; `INSERT R2` chỉ lấy `FOR KEY SHARE` (tương thích `FOR NO KEY UPDATE` của `LogoutAsync`) nên không deadlock nhưng để sót `R2` có `used_at IS NULL` | `Tranh_chap_logout_truoc_INSERT_refresh_token_khong_de_sot_token_used_at_null` |
| Không kiểm `if (revoked == 0)` sau khi thu hồi phiên vì reuse | Hai request cùng gửi lại token cũ đua nhau thu hồi sẽ trả nhầm `401 reused` và gửi lặp email `TokenReuseAlert` (sai TC-153 b) | `Tranh_chap_phien_da_thu_hoi_truoc_UPDATE_reuse_tra_401_expired_va_khong_gui_email_moi` |
| Không giới hạn hạn refresh token theo `absolute_expires_at` | Ngày 89 cấp token hạn tới ngày 96, vượt giới hạn phiên 90 ngày | `TC59b_va_TC59c_Ngay_89_lam_moi_duoc_khong_vuot_90_ngay_va_ngay_90_cong_1_phut_bi_tu_choi` |
| Quên chặn `revoked_at` với ngoại lệ riêng cho logout | Bấm đăng xuất lần 2 bị trả `401` thay vì `204` (phá tính idempotent) | `Dang_xuat_2_lan_voi_cung_access_token_deu_tra_204` |
| In nguyên giá trị `Auth__JwtSigningKey` khi báo lỗi cấu hình | Lộ khóa ký mật ngay trong log khởi động | `Thieu_hoac_sai_Auth_JwtSigningKey_thi_khong_khoi_dong_va_khong_lo_gia_tri` |
| Ghi access/refresh token vào log request hoặc lỗi | Kẻ đọc log chiếm được phiên người dùng | `AssertLogsDoNotContain(...)` trong `SessionTests.cs` |

## 6. Câu hỏi tự kiểm

1. **Vì sao trong LearnOps ta dùng ES256 thay vì HS256 để ký access token?**
   <details><summary>Đáp án</summary>
   ES256 dùng cặp khóa bất đối xứng: chỉ API giữ khóa riêng để ký, nơi nào chỉ cần kiểm chữ ký (hoặc các service tương lai) chỉ cần khóa công khai. Như vậy nếu lộ khóa kiểm vẫn không giả mạo được token. HS256 dùng chung một bí mật cho cả ký lẫn kiểm nên phạm vi rủi ro lớn hơn.
   </details>

2. **Access token đã có hạn ngắn 5 phút, vì sao vẫn phải đọc bảng `sessions` trên mỗi request?**
   <details><summary>Đáp án</summary>
   Vì JWT thuần là không trạng thái: nếu người dùng bấm Đăng xuất hoặc đổi mật khẩu, token đã ký vẫn hợp lệ về mặt chữ ký cho tới khi hết 5 phút. Đọc `sessions.revoked_at` mỗi request đảm bảo thu hồi có hiệu lực ngay lập tức (BR-17, TC-56) và bắt được trường hợp quá 7 ngày không dùng / 90 ngày tuyệt đối.
   </details>

3. **Tại sao `RefreshAsync` phải khóa `sessions` bằng `FOR NO KEY UPDATE` không điều kiện thay vì chỉ dựa vào `UPDATE last_seen_at`?**
   <details><summary>Đáp án</summary>
   Vì `UPDATE last_seen_at` có điều kiện `last_seen_at <= now - 5 phút`. Khi phiên mới dùng dưới 5 phút, câu `UPDATE` khớp 0 dòng và không lấy khóa dòng nào trên `sessions`. Lúc đó `LogoutAsync` vẫn chạy xen trước `INSERT refresh_tokens (R2)` được vì khóa ngoại chỉ lấy `FOR KEY SHARE` (tương thích với `FOR NO KEY UPDATE` của `LogoutAsync`), nên tuy không deadlock nhưng có thể để sót `R2` có `used_at IS NULL` dù phiên đã thu hồi. Khóa `SELECT ... FOR NO KEY UPDATE` không điều kiện đầu transaction giữ chặt thứ tự khóa `sessions → refresh_tokens` ở mọi nhánh và ngăn hẳn tình huống sót `R2`.
   </details>

4. **Trong `RefreshAsync`, chuyện gì xảy ra nếu ta không kiểm `revoked == 0` trước khi `emailOutbox.Enqueue(...)`?**
   <details><summary>Đáp án</summary>
   Hai request dùng lại token chạy song song (hoặc các lần gửi lại sau đó) sẽ cùng xếp nhiều email `TokenReuseAlert` vào outbox dù phiên thực chất chỉ bị thu hồi đúng một lần (vi phạm TC-153 b và làm tốn hạn mức email).
   </details>

5. **Vì sao khi làm mới token ta không được đặt `auth_time = now`?**
   <details><summary>Đáp án</summary>
   Vì `auth_time` ghi lại lần cuối người dùng thực sự nhập mật khẩu/xác thực lại. Thao tác nhạy cảm yêu cầu `auth_time ≤ 10 phút` (phiếu 4e). Nếu làm mới token đẩy `auth_time` lên `now`, một kẻ trộm phiên hoặc tab mở suốt ngày chỉ cần xoay token mỗi 5 phút là không bao giờ bị hỏi lại mật khẩu.
   </details>

6. **(Phỏng vấn) Nếu tải tăng 100 lần (khoảng 100 req/giây) và mỗi request đều tra bảng `sessions`, bạn sẽ xử lý thế nào?**
   <details><summary>Đáp án</summary>
   Đo thực tế p95 trước (`EXPLAIN ANALYZE` tra PK UUID, thêm pool kết nối phù hợp). Nếu đọc DB thành nút thắt vượt SLA (300 ms, NFR-01): có thể thêm cache ngắn hạn trong RAM hoặc Redis (5–30 giây) lưu trạng thái `revoked_at`/hết hạn theo `sid`, và chấp nhận đánh đổi thu hồi trễ bằng đúng TTL cache (hoặc bắn tín hiệu xóa cache qua pub/sub khi đăng xuất/thu hồi). Nếu chạy nhiều bản API thì `last_seen_at` vẫn ghi có điều kiện 5 phút/lần nên không gây nghẽn ghi.
   </details>

7. **Vì sao refresh token chỉ băm SHA-256 thay vì Argon2/bcrypt như mật khẩu?**
   <details><summary>Đáp án</summary>
   Mật khẩu do con người nghĩ nên entropy thấp, dễ bị đoán bằng từ điển nếu DB lộ — phải dùng băm chậm có salt (Argon2/PBKDF2). Refresh token sinh ngẫu nhiên 32 byte (256 bit entropy), không thể dò ngược bằng từ điển hay brute-force nên SHA-256 vừa an toàn vừa tra cứu nhanh trên unique index.
   </details>

## 7. Tài liệu tham khảo
- [RFC 7519 – JSON Web Token (JWT)](https://datatracker.ietf.org/doc/html/rfc7519)
- [RFC 7518 – JSON Web Algorithms (ES256)](https://datatracker.ietf.org/doc/html/rfc7518#section-3.4)
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [RFC 9700 – OAuth 2.0 Security Best Current Practice (Refresh Token Rotation)](https://datatracker.ietf.org/doc/html/rfc9700#section-4.14)
- [Microsoft Learn – Configure JWT bearer authentication in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/configure-jwt-bearer-authentication)
- [EF Core – ExecuteUpdate and ExecuteDelete](https://learn.microsoft.com/en-us/ef/core/saving/execute-insert-update-delete)
- [PostgreSQL Documentation – Explicit Locking & Deadlocks](https://www.postgresql.org/docs/current/explicit-locking.html)
- Tài liệu nội bộ: `docs/adr/0003-dang-nhap-bff.md`, `docs/adr/0001-tach-service.md`, `docs/srs.md` (FR-12, BR-16..18, NFR-02).
