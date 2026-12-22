# 01 – Nền tảng HTTP, khuôn lỗi, log và cơ sở dữ liệu

Phiếu: [01-02](../quy-trinh/phieu/01-02-tai-lieu-hoc-nen-tang.md) · PR: #12, #13 (repo cũ) · Đọc trước: [bản đồ học](README.md).
Tài liệu nguồn: [lỗi chung API](../api/README.md); [ADR-0001](../adr/0001-tach-service.md); [ADR-0002](../adr/0002-postgresql.md); [ADR-0004](../adr/0004-truyen-ip-that.md); [STRIDE – mô hình phân loại mối đe dọa – đăng nhập](../bao-mat/stride-dang-nhap.md).

## 0. Tóm tắt trong 3 dòng
- Cụm nền tảng xử lý khuôn lỗi chung, khóa nội bộ, IP thật, giới hạn ghi, log JSON (JavaScript Object Notation) sạch và cơ sở dữ liệu đợt 1.
- Kỹ thuật chính gồm Problem Details (RFC 9457), băm SHA-256 (Secure Hash Algorithm 256) so thời gian cố định, `FixedWindowRateLimiter` trong RAM và 3 user DB quyền tối thiểu.
- Mọi request phải qua lớp chặn khóa nội bộ trước khi đọc IP, còn ràng buộc ở PostgreSQL tự giữ dữ liệu đúng dù code có lỗi.

## 1. Chức năng này làm gì (nghiệp vụ)

### Ví dụ xuyên suốt
Lúc `09:00:00`, Lộc (`user-loc`, giao diện tiếng Việt) bấm lưu ghi chú từ trình duyệt. API ghi chú (`POST /api/notes`) thuộc phiếu sau, chưa có trong code; ví dụ dùng nó vì mọi API ghi đều đi qua đúng các lớp dưới đây. Proxy Render chuyển request tới BFF (Backend for Frontend).

BFF tính được IP thật của Lộc là `::ffff:203.0.113.7` (dạng IPv4 ánh xạ sang IPv6). BFF gọi `POST /api/notes` sang API kèm `Accept-Language: vi`, `Authorization: Bearer <access-token>` và `X-LearnOps-Internal-Key` dài 40 ký tự. Header còn có `X-LearnOps-Client-IP: ::ffff:203.0.113.7` và `traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01`.

`InternalKeyMiddleware` gỡ 3 header (`X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`, `X-Forwarded-For`), xác thực khóa rồi chuẩn hóa IP thành `203.0.113.7`. Từ `09:00:00` tới `09:00:45`, 60 request `POST` của `user-loc` thành công.

Dữ liệu ghi vào PostgreSQL qua user `learnops_api`. User này chỉ vào được schema `public`, không xóa được dòng `activity_logs` hay `email_outbox`, và không đọc được `bff.sessions` hay `migrations.history`. Nếu code lỡ gán tuần học vào lộ trình của người khác, khóa ngoại ghép `(roadmap_id, user_id)` chặn ngay với lỗi PostgreSQL `23503`.

Lúc `09:00:46`, request `POST` thứ 61 của `user-loc` chạm ngưỡng `60 lần/phút`. API trả `429 rate_limited`, header `Retry-After: 14` và body `application/problem+json`. Body gồm `title: "Thử quá nhiều lần"`, `status: 429`, `code: "rate_limited"`, `retryAfterSeconds: 14` và `traceId` nối từ `traceparent`. Cùng giây `09:00:46`, request `GET` của `user-loc` và `POST` của `user-khac` vẫn trả `200`.

Kết thúc request thứ 61, `RequestLogMiddleware` và `SafeJsonFormatter` in đúng 1 dòng JSON ra console. Dòng log mang `traceId: "4bf92f3577b34da6a3ce929d0e0e4736"`, đường dẫn mẫu, mã `429` và thời gian xử lý. Log không chứa khóa nội bộ, IP `203.0.113.7`, email hay token.

### Các quy tắc nền tảng chính
- **Mọi lỗi dùng một khuôn Problem Details (RFC 9457, `docs/api/README.md`).** Body luôn có `title`, `status`, `code`, `detail`, `traceId`. Trường `code` cố định cho BFF xử lý; `title`/`detail` đổi theo `Accept-Language`.
- **API có địa chỉ công khai nên chỉ nhận khóa nội bộ (ADR-0004, TC-102, TC-136).** Khóa thiếu hoặc sai trả `401 internal_key_invalid`. Riêng `GET /health` miễn khóa để Render kiểm sống (ADR-0006).
- **IP thật chỉ lấy từ BFF sau khi xác thực khóa (ADR-0004, BR-40).** API xóa `X-Forwarded-For` bên ngoài, chuẩn hóa IPv4-mapped và gộp IPv6 theo `/64`.
- **Giới hạn ghi 60/phút mỗi người và 3 chính sách IP (NFR-02, BR-40, BR-47, TC-99).** Đếm trong RAM vì đợt 1 chạy 1 bản API.
- **Log JSON sạch, có `traceId` xuyên BFF và API (NFR-07, STRIDE I5, TC-75, TC-161).** Log không ghi email, mật khẩu, IP đầy đủ hay token trong đường dẫn.
- **Ba user DB quyền tối thiểu và ranh giới module (ADR-0001, ADR-0002, NFR-02, BR-25).** Quyền DB chia theo schema và bảng; module chỉ gọi nhau qua `Contracts/`.

## 2. Luồng đi từng bước

```mermaid
sequenceDiagram
  autonumber
  participant U as Trình duyệt
  participant B as Next.js BFF
  participant P as Pipeline middleware
  participant E as Endpoint API
  participant D as PostgreSQL
  participant L as Console log
  U->>B: POST /notes (cookie __Host-sid)
  B->>P: POST /api/notes + khóa nội bộ + IP thật + Bearer + traceparent
  P->>P: UseRequestLocalization đọc Accept-Language (vi/en)
  P->>P: RequestLogMiddleware bắt đầu bấm giờ
  P->>P: UseExceptionHandler / UseStatusCodePages bọc lỗi
  P->>P: InternalKeyMiddleware gỡ 3 header, kiểm khóa, chuẩn hóa IP
  P->>P: UseAuthentication / UseAuthorization đọc claim sub
  P->>P: UseRateLimiter đếm POST của user-loc (61/60)
  alt Lần ghi thứ 61
    P-->>B: 429 rate_limited + Retry-After: 14 + traceId (Problem Details)
  else Trong hạn mức
    P->>E: Chuyển vào endpoint nghiệp vụ
    E->>D: Ghi dữ liệu bằng learnops_api (schema public)
    D-->>E: Thành công hoặc lỗi ràng buộc (vd: 23503)
    E-->>B: 200 / 201 hoặc Problem Details
  end
  P->>L: SafeJsonFormatter ghi 1 dòng JSON (method, mẫu route, status, ms, traceId)
  B-->>U: Trả kết quả cho trình duyệt
```

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|
| 1 | `Program.cs` | Đọc `.env` khi dev, tắt header `Server`, đăng ký dịch vụ và lắp middleware đúng thứ tự | `apps/api/src/LearnOps.Api/Program.cs:19-52` | Thiếu biến bắt buộc (`INTERNAL_API_KEY`, `ConnectionStrings__Api`) thì API không khởi động |
| 2 | `UseRequestLocalization` | Đọc `Accept-Language`, chọn `vi` (mặc định) hoặc `en` cho chữ; giữ số và ngày bất biến | `apps/api/src/LearnOps.Api/Common/Errors/ApiErrorsSetup.cs:10-18` | Ngôn ngữ lạ (vd: `fr`) tự rơi về tiếng Việt |
| 3 | `RequestLogMiddleware` | Bỏ qua `/health`, bấm giờ rồi chờ phần sau chạy xong mới ghi log | `apps/api/src/LearnOps.Api/Common/Http/RequestLogMiddleware.cs:11-39` | Bọc ngoài `UseExceptionHandler` để luôn ghi đúng mã lỗi cuối cùng (kể cả `500`) |
| 4 | `UseExceptionHandler` / `UseStatusCodePages` | Bắt ngoại lệ và mã lỗi rỗng từ framework, giao cho `ApiProblemWriter` | `apps/api/src/LearnOps.Api/Common/Errors/ApiErrorsSetup.cs:20-25` | `BadHttpRequestException` thành `400 validation_failed`; lỗi khác thành `500 internal_error` |
| 5 | `InternalKeyMiddleware` | Miễn `/health`; gỡ 3 header; kiểm khóa; chuẩn hóa IPv4-mapped và bỏ `ScopeId` | `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:24-67` | Thiếu hoặc sai khóa trả `401 internal_key_invalid`; IP sai để `null` và ghi log cảnh báo |
| 6 | `UseAuthentication` / `UseAuthorization` | Kiểm token JWT và gắn claim `sub` vào `HttpContext.User` | `apps/api/src/LearnOps.Api/Program.cs:43-44` | Chưa xác thực thì API yêu cầu đăng nhập trả `401 unauthenticated` |
| 7 | `UseRateLimiter` | Đếm `60 lần ghi/phút` theo `sub` và 3 chính sách IP (`login-ip`, `signup-ip`, `link-ip`) | `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:23-100` | Quá ngưỡng trả `429 rate_limited`, gắn `Retry-After` và `retryAfterSeconds` |
| 8 | `ApiProblemWriter` | Ghi `application/problem+json` kèm `title`, `detail`, `code`, `traceId` và trường mở rộng | `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs:18-40` | Luôn ghi JSON (`CanWrite => true`), kể cả khi client gửi `Accept: text/html` |
| 9 | `SafeJsonFormatter` | In 1 dòng JSON gồm `time`, `level`, `category`, `traceId`, `message`, `exception` đã che token | `apps/api/src/LearnOps.Api/Common/Logging/SafeJsonFormatter.cs:27-42` | Không in scope của framework web nên không lộ URL gốc hay header |
| 10 | PostgreSQL + `db/roles.sql` | Chặn truy vấn vượt quyền bằng role runtime; chặn dữ liệu sai bằng khóa ngoại ghép và index | `db/roles.sql:1-61` | Vượt quyền trả lỗi PostgreSQL `42501`; lệch chủ sở hữu trả lỗi `23503` |

### Các nhánh lỗi chính
- Thiếu hoặc sai `X-LearnOps-Internal-Key` (hoặc gửi 2 header). Trả `401 internal_key_invalid`; BFF ghi cảnh báo và báo lỗi `500` cho người dùng (TC-102).
- Header `X-LearnOps-Client-IP` thiếu hoặc sai định dạng. Middleware để `RemoteIpAddress = null` và ghi log cảnh báo; endpoint yêu cầu IP trả `500 internal_error`.
- Lần ghi thứ 61 trong 1 phút của cùng `sub` (`POST`/`PUT`/`PATCH`/`DELETE`). Trả `429 rate_limited` kèm `Retry-After` (tối thiểu 1 giây); thao tác đọc và người khác vẫn chạy bình thường (TC-99).
- Client gửi request sai dạng làm framework ném `BadHttpRequestException`. Trả `400 validation_failed` thay vì `500 internal_error`.
- Ngoại lệ bất ngờ trong API. Trả `500 internal_error` kèm `traceId`, không lộ nội dung exception hay chi tiết nội bộ.
- Đường dẫn không khớp endpoint nào. `UseStatusCodePages` gọi `ApiProblemWriter`, trả `404 not_found` theo đúng ngôn ngữ `Accept-Language`.
- User `learnops_api` thử `DELETE` trên `activity_logs` hoặc `email_outbox`, hay `SELECT` trên `bff.sessions`. PostgreSQL chặn với mã `42501` (`insufficient_privilege`).
- Code gán `Week` hoặc `Item` sang `user_id` khác với `Roadmap` cha. PostgreSQL chặn bằng khóa ngoại ghép với mã `23503` (`foreign_key_violation`).

## 3. Code đã viết gì

| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|
| `apps/api/src/LearnOps.Api/Program.cs` | Khởi động host, tắt header `Server`, đăng ký DI (Dependency Injection) và lắp thứ tự middleware | 1 |
| `apps/api/src/LearnOps.Api/Common/EnvFile.cs` | Đọc file `.env` khi dev, biến `__` thành `:`, biến môi trường thật luôn thắng | 2 |
| `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs` | Danh sách 16 mã lỗi chuẩn `(Status, Code)` và hàm ánh xạ lỗi framework `FromStatus` | 3 |
| `apps/api/src/LearnOps.Api/Common/Errors/ApiErrorsSetup.cs` | Cấu hình `Accept-Language` (`vi`/`en`), ưu tiên `ApiProblemWriter` và `UseExceptionHandler` | 4 |
| `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs` | Ghi mọi lỗi theo RFC 9457 kèm `code`, `traceId` và các trường mở rộng | 5 |
| `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.cs` | Lớp neo tài nguyên chuỗi lỗi `ErrorTexts.resx` (vi) và `ErrorTexts.en.resx` (en) | 6 |
| `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs` | Chuẩn hóa IPv4-mapped về IPv4 và gộp IPv6 về dải `/64` làm khóa đếm | 7 |
| `apps/api/src/LearnOps.Api/Common/Http/InternalKeyOptions.cs` | Đọc `INTERNAL_API_KEY` và `INTERNAL_API_KEY_PREVIOUS`, kiểm tối thiểu 32 ký tự lúc khởi động | 8 |
| `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs` | Chặn khóa sai bằng so sánh thời gian cố định, gỡ header giả và chuẩn hóa IP BFF | 9 |
| `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs` | Bộ đếm 60 lần ghi/phút theo `sub` và 3 chính sách IP (`login-ip`, `signup-ip`, `link-ip`) | 10 |
| `apps/api/src/LearnOps.Api/Common/Http/RequestLogMiddleware.cs` | Ghi 1 dòng log mỗi request theo mẫu route đã che token; bỏ qua `/health` | 11 |
| `apps/api/src/LearnOps.Api/Common/Logging/SafeJsonFormatter.cs` | Định dạng log JSON 1 dòng không dùng scope; regex `TokenPathMask` che token | 12 |
| `apps/api/src/LearnOps.Api/Data/DatabaseSetup.cs` | Kết nối Postgres, map 4 enum, đặt bảng lịch sử ở `migrations.history`, factory chạy EF CLI | 13 |
| `apps/api/src/LearnOps.Api/Data/LearnOpsDbContext.cs` | Khai báo 15 `DbSet` đợt 1, bỏ tự tạo index khóa ngoại, bật `citext`/`pgcrypto`/`unaccent` | 14 |
| `apps/api/src/LearnOps.Api/Data/SnakeCaseEnumConverter.cs` | Lưu enum thành chữ `snake_case` (vd: `TokenReuse` thành `"token_reuse"`) đúng ERD | 15 |
| `apps/api/src/LearnOps.Api/Data/Configurations/*.cs` | 4 file cấu hình bảng (`Accounts`, `Roadmaps`, `Content`, `Platform`), khóa ghép và query filter | 16 |
| `apps/api/src/LearnOps.Api/Data/Migrations/20261220171859_InitialSchema.cs` | Migration gốc tạo schema `bff`, hàm `immutable_unaccent`, bảng đợt 1, index và thu quyền `DELETE` | 17 |
| `db/roles.sql` | Script chạy lặp an toàn tạo 3 user runtime và cấp quyền tối thiểu theo ADR-0002 | 18 |
| `apps/api/tests/LearnOps.Api.Tests/ErrorResponseTests.cs` | Kiểm lỗi `500`/`400`/`404`, ngôn ngữ, `Accept: text/html`, `traceId`, đủ khóa vi/en | 19 |
| `apps/api/tests/LearnOps.Api.Tests/ClientIpTests.cs` | Kiểm `ClientIp.ToLimitKey` với IPv4, IPv4-mapped và IPv6 `/64` | 20 |
| `apps/api/tests/LearnOps.Api.Tests/InternalKeyTests.cs` | Kiểm thiếu/sai/2 khóa, xoay 2 khóa, gỡ header giả, bỏ `ScopeId`, kiểm lúc khởi động | 21 |
| `apps/api/tests/LearnOps.Api.Tests/RequestLogTests.cs` | Kiểm log có `traceId`, không lộ bí mật/email/khóa/IP, `TokenPathMask`, bỏ `/health` | 22 |
| `apps/api/tests/LearnOps.Api.Tests/WriteRateLimitTests.cs` | Kiểm lần ghi 61 trả `429`, đọc và người khác vẫn `200` | 23 |
| `apps/api/tests/LearnOps.Api.Tests/DatabaseSchemaTests.cs` | Kiểm model khớp migration, khóa ghép, xóa mềm, tìm không dấu, concurrency, enum | 24 |
| `apps/api/tests/LearnOps.Api.Tests/DatabaseRoleTests.cs` | Kiểm quyền làm được và bị chặn (`42501`) của cả 3 user DB và cột `serial` | 25 |
| `apps/api/tests/LearnOps.Api.Tests/ModuleBoundaryTests.cs` | Kiểm regex đảm bảo module chỉ tham chiếu `Contracts` của module khác (ADR-0001) | 26 |
| `apps/api/tests/LearnOps.Api.Tests/EnvFileTests.cs` | Kiểm cách parse `.env` (chú thích, dấu `=` trong giá trị, `__` thành `:`) | 27 |
| `apps/api/tests/LearnOps.Api.Tests/HealthEndpointTests.cs` | Kiểm `GET /health` trả `200 Healthy` không cần khóa nội bộ | 28 |

### Thay đổi ở các phiếu sau (4a–4d)
- `ApiError.cs` và `ErrorTexts*.resx`: PR #12 tạo khuôn đầu tiên; các phiếu 4a–4d bổ sung thêm mã lỗi xác thực và chuẩn hóa lại tiêu đề lỗi khớp `docs/api/README.md` (commit `afaff85`).
- `InternalKeyMiddleware.cs`: phiếu 4b (commit `f5c0ef4`) thêm bước bỏ `ScopeId` của IPv6 trước khi đưa vào `RemoteIpAddress`.
- `WriteRateLimit.cs`: phiếu 4b, 4c1, 4c2 lần lượt thêm 3 chính sách `login-ip`, `signup-ip` và `link-ip` dùng `ClientIp.ToLimitKey`.
- `SafeJsonFormatter.cs` và `RequestLogMiddleware.cs`: phiếu 4c2 bổ sung `TokenPathMask` để che token trong đường dẫn link đăng ký và đặt lại mật khẩu.
- `Program.cs`: gắn thêm các endpoint `MapSessionEndpoints`, `MapLoginEndpoints`, `MapSignupEndpoints`, `MapPasswordResetEndpoints` ở dòng 49–52.

## 4. Các kỹ thuật dùng

### 4.1 Khuôn lỗi Problem Details (RFC 9457) và đa ngôn ngữ qua `ErrorTexts*.resx`
- **Là gì:** Problem Details giống tờ biên nhận lỗi in theo một mẫu cố định. Mọi lỗi API đều trả `title`, `status`, `code`, `detail` và `traceId`.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Common/Errors/ApiError.cs:7-55`, `apps/api/src/LearnOps.Api/Common/Errors/ApiErrorsSetup.cs:8-25`, `apps/api/src/LearnOps.Api/Common/Errors/ApiProblemWriter.cs:10-101`, `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx:13-140`, `apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.en.resx:13-140`.
- **Vì sao cần:** BFF dựa vào `code` cố định để rẽ nhánh xử lý, còn người dùng đọc `title`/`detail` đúng ngôn ngữ (`docs/api/README.md`). Đăng ký `IProblemDetailsWriter` trước `AddProblemDetails()` để ghi đè writer mặc định, còn `CanWrite => true` ép trả JSON cả khi client gửi `Accept: text/html`.
- **Ví dụ có số:** Lúc `09:00:46`, `user-loc` gửi `Accept-Language: vi` chạm ngưỡng 60 lần/phút nên nhận `429` với `title: "Thử quá nhiều lần"`. Nếu gửi `Accept-Language: en-US,en;q=0.9`, tiêu đề đổi thành `"Too many attempts"`. Ngôn ngữ lạ như `fr` tự rơi về tiếng Việt. `traceId` nối từ header `traceparent` (`4bf92f3577b34da6a3ce929d0e0e4736`) để tra log xuyên BFF và API.
- **Nếu bỏ đi thì hỏng gì:** Nếu dùng writer mặc định, request mang `Accept: text/html` nhận trang lỗi rỗng thay vì JSON. Nếu mỗi endpoint tự viết câu lỗi, BFF phải đoán theo chữ tiếng Việt và `scripts/kiem-api.py` sẽ báo lỗi lệch tiêu đề.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Bọc `result/isSuccess/message` cho cả 200 và lỗi | Một khuôn bao ngoài | Thừa lớp bọc ở response thành công, lệch chuẩn HTTP | Lộc chốt dùng RFC 9457 ngày 18/12/2026 |
  | Nhúng thẳng chuỗi lỗi trong C# | Ít file `.resx` | Khó giữ song ngữ `vi`/`en` và dễ lệch tiêu đề | `ErrorResponseTests` và `kiem-api.py` cần so cặp file |

- **Có tối ưu hơn được không:** Hiện có 16 mã lỗi nên file `.resx` đọc từ RAM tốn gần 0 ms. Không cần chuyển sang bảng DB hay dịch vụ dịch thuật.

### 4.2 Lấy IP thật từ BFF và chuẩn hóa IPv4-mapped cùng dải IPv6 `/64`
- **Là gì:** Cơ chế này giống bảo vệ tòa nhà chỉ nhận giấy thông hành của quầy lễ tân thay vì lời tự khai. API chỉ đọc `X-LearnOps-Client-IP` khi khóa nội bộ đúng.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:30-67` và `apps/api/src/LearnOps.Api/Common/Http/ClientIp.cs:6-29`.
- **Vì sao cần:** Proxy của Render nối thêm IP vào `X-Forwarded-For` chứ không xóa phần client tự gửi (ADR-0004). IPv6 một máy thường đổi được 64 bit cuối nên phải gộp theo `/64` (BR-40). Chuẩn hóa IPv4-mapped (`::ffff:a.b.c.d`) sang IPv4 và bỏ `ScopeId` (`%1`) để không làm sai phép đếm và lỗi ghi cột `inet`.
- **Ví dụ có số:** Lộc gửi request từ `::ffff:203.0.113.7` kèm header giả `X-Forwarded-For: 198.51.100.1`. Middleware xóa `X-Forwarded-For`, giữ IP `203.0.113.7`. Với IPv6 `2001:db8:1:1:abcd:ef01:2345:6789`, `ClientIp.ToLimitKey` xóa 8 byte cuối thành `2001:db8:1:1::`.
- **Nếu bỏ đi thì hỏng gì:** Nếu API dùng IP của BFF, 1 người thử sai mật khẩu sẽ khóa cả 50 người dùng. Nếu API tin `X-Forwarded-For`, kẻ xấu chỉ cần đổi header giả để vượt mọi giới hạn IP (TC-102). Bỏ xóa `ScopeId` làm `2001:db8::7%1` lỗi khi ghi cột `inet`.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Dùng `ForwardedHeadersMiddleware` đọc thẳng `X-Forwarded-For` | Có sẵn trong ASP.NET Core | Không tin được số proxy Render; phần đầu giả được | Chưa xác minh số hop cố định (ADR-0004) |
  | Đếm giới hạn theo đủ 128 bit của IPv6 | Dễ dùng chuỗi nguyên bản | Kẻ xấu đổi 64 bit cuối có hàng tỷ địa chỉ miễn phí | Vi phạm BR-40 yêu cầu gộp `/64` |

- **Có tối ưu hơn được không:** Khi thêm CDN (Content Delivery Network – mạng phân phối nội dung) phía trước, chạy lại TC-145 để chốt `TRUSTED_PROXY_HOPS`. Phần API không cần sửa.

### 4.3 Khóa nội bộ so thời gian cố định và xoay 2 khóa không gián đoạn
- **Là gì:** Khóa nội bộ giống mật khẩu cửa hậu giữa BFF và API. API băm khóa bằng SHA-256 trước khi gọi `FixedTimeEquals` để thời gian so luôn bằng nhau.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:21-38`, `apps/api/src/LearnOps.Api/Common/Http/InternalKeyMiddleware.cs:70-88`, `apps/api/src/LearnOps.Api/Common/Http/InternalKeyOptions.cs:7-35`.
- **Vì sao cần:** Render gói free không có mạng nội bộ nên API có địa chỉ công khai (ADR-0004, ADR-0006). So sánh chuỗi thông thường dừng ngay ở ký tự sai đầu tiên nên có thể lộ qua thời gian phản hồi. Chấp nhận cả `INTERNAL_API_KEY` và `INTERNAL_API_KEY_PREVIOUS` giúp đổi khóa mà không làm sập BFF.
- **Ví dụ có số:** Khóa tối thiểu 32 ký tự (nếu 31 ký tự, `ValidateOnStart` chặn khởi động). Lúc xoay khóa, API nhận cả khóa mới lẫn khóa cũ; vòng lặp dùng toán tử `|=` nên luôn duyệt đủ 2 hash SHA-256 (32 byte mỗi hash). Gửi kèm 2 header khóa cùng lúc bị từ chối (`value.Count != 1`). Riêng `GET /health` trả `200 Healthy` mà không cần khóa.
- **Nếu bỏ đi thì hỏng gì:** Không có khóa nội bộ, ai trên Internet cũng gọi thẳng API và tự khai `X-LearnOps-Client-IP`. Nếu dùng `if (match) return true` trong vòng lặp, kẻ tấn công có thể phân biệt request khớp khóa thứ nhất nhanh hơn khóa thứ hai.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Chỉ giữ 1 biến `INTERNAL_API_KEY` | Ít hơn 1 biến cấu hình | Đổi khóa gây lỗi `401` ngắn hạn giữa lúc deploy BFF và API | Gián đoạn người dùng lúc xoay secret |
  | mTLS (xác thực chứng chỉ 2 chiều) | Bảo mật tầng vận chuyển | Phức tạp khi quản lý chứng chỉ trên Render gói free | Quá tay với 1 hop BFF → API (ADR-0004) |

- **Có tối ưu hơn được không:** Khi chạy qua nhiều hop nội bộ hoặc có mạng riêng, chuyển sang mTLS hoặc JWT ký ngắn hạn.

### 4.4 Giới hạn ghi 60 lần/phút và chính sách IP trong RAM
- **Là gì:** Bộ đếm này giống đồng hồ bấm giờ đặt trước cửa quầy. Mỗi cửa sổ cố định 1 phút (hoặc 1 giờ) chỉ cho qua đúng số lượt tối đa rồi chặn.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Common/Http/WriteRateLimit.cs:12-104`.
- **Vì sao cần:** Chặn script spam tạo/sửa dữ liệu làm đầy DB (NFR-02, TC-99). Ba chính sách theo IP bảo vệ các API chưa đăng nhập: `login-ip` (20/phút), `signup-ip` (5/giờ), `link-ip` (30/phút) (BR-40). Thiếu IP thì trả `GetNoLimiter` để endpoint xử lý lỗi `500` thay vì gom mọi request lỗi vào chung 1 khóa giả.
- **Ví dụ có số:** Từ `09:00:00` đến `09:00:45`, `user-loc` gửi 60 request `POST /api/notes` thành công. Lúc `09:00:46`, lần ghi thứ 61 bị chặn `429` kèm `Retry-After: 14` (số giây còn lại tới hết cửa sổ, tối thiểu 1). Request `GET` của `user-loc` (`IsRead`) và `POST` của `user-khac` vẫn trả `200`.
- **Nếu bỏ đi thì hỏng gì:** Không có giới hạn ghi, một tài khoản lỗi vòng lặp ở trình duyệt có thể xả hàng nghìn ghi chú trong 1 phút. Dùng chung 1 cửa sổ cho `GET` sẽ chặn luôn người dùng tải trang khi vừa bấm lưu nhiều lần.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Đặt bộ đếm trong Redis | Đúng khi chạy nhiều bản API | Tốn thêm dịch vụ vận hành, trái ngân sách 0 đồng | Đợt 1 chỉ 1 bản API (BR-47, ADR-0002) |
  | Đặt bộ đếm trong PostgreSQL | Không mất khi khởi động lại | Thêm 1 lượt ghi DB cho mỗi request ghi | Chấp nhận về 0 khi restart (BR-47) |

- **Có tối ưu hơn được không:** Khi chạy từ 2 bản API trở lên, bộ đếm RAM sẽ cho phép `N × 60` lần ghi/phút. Lúc đó bắt buộc chuyển bộ đếm sang Redis hoặc bảng đếm chung trong PostgreSQL.

### 4.5 Log JSON một dòng không dùng scope và che token trên đường dẫn
- **Là gì:** Cơ chế này giống sổ trực ghi mã hồ sơ thay vì chép nguyên nội dung thư. API chỉ in JSON 1 dòng chứa mã tra cứu, phương thức, mẫu đường dẫn, mã trả về và thời gian.
- **Dùng ở đâu:** `apps/api/src/LearnOps.Api/Common/Logging/SafeJsonFormatter.cs:11-48`, `apps/api/src/LearnOps.Api/Common/Http/RequestLogMiddleware.cs:11-39`, `apps/api/src/LearnOps.Api/appsettings.json:1-14`.
- **Vì sao cần:** Log của Render free giữ 7 ngày và có thể bị lộ khi sao chép sửa lỗi (NFR-07, STRIDE I5, TC-75, TC-161). Formatter JSON mặc định kèm scope của ASP.NET Core tự ghi nguyên URL request, dễ làm lộ token link trong email.
- **Ví dụ có số:** Khi gọi `GET /api/khong-ton-tai/BI-MAT-123?email=a@learnops.test`, `RequestLogMiddleware` ghi `(không khớp API nào)` và không ghi query string. Khi gọi `/api/auth/password-reset/links/pr_SECRET-456?x=1`, `TokenPathMask` đổi thành `/api/auth/password-reset/links/***?x=1` trên cả `message` lẫn `exception`. Phương thức lạ do client tự đặt đổi thành `(khác)`, còn `/health` không ghi log để tránh spam log.
- **Nếu bỏ đi thì hỏng gì:** Nếu dùng formatter JSON mặc định, bất kỳ ai đọc log đều lấy được token đặt lại mật khẩu hoặc email người dùng. Đặt `RequestLogMiddleware` bên trong `UseExceptionHandler` làm mất dòng log của các lỗi `500`.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Formatter JSON có sẵn của .NET | Không phải tự viết code | Scope mặc định ghi nguyên đường dẫn chứa token | Trái STRIDE I5 và TC-161 |
  | Che log bằng cấu hình nền tảng ngoài API | Tập trung nhiều service | Phụ thuộc nhà cung cấp, dễ hở khi chạy local | Tự che ngay tại API an toàn ở mọi môi trường |

- **Có tối ưu hơn được không:** Khi có từ 2 service trở lên hoặc cần giữ log quá 7 ngày, đẩy stdout sang hệ thu gom log. Giữ nguyên `SafeJsonFormatter`.

### 4.6 Ba user DB quyền tối thiểu, ràng buộc PostgreSQL và ranh giới module
- **Là gì:** Cơ chế này giống chia 3 chùm chìa khóa khác nhau cho nhân viên quầy, lễ tân và đội dọn vệ sinh. Mỗi tiến trình chỉ mở được đúng bảng nó cần.
- **Dùng ở đâu:** `db/roles.sql:1-61`, `apps/api/src/LearnOps.Api/Data/DatabaseSetup.cs:10-51`, `apps/api/src/LearnOps.Api/Data/LearnOpsDbContext.cs:11-54`, `apps/api/src/LearnOps.Api/Data/Configurations/RoadmapsConfiguration.cs:14-64`, `apps/api/src/LearnOps.Api/Data/Configurations/ContentConfiguration.cs:16-61`, `apps/api/src/LearnOps.Api/Data/Migrations/20261220171859_InitialSchema.cs:29-53`, `apps/api/src/LearnOps.Api/Data/Migrations/20261220171859_InitialSchema.cs:365-368`, `apps/api/src/LearnOps.Api/Data/Migrations/20261220171859_InitialSchema.cs:698-704`.
- **Vì sao cần:** Chặn thiệt hại lan rộng nếu lộ 1 chuỗi kết nối (ADR-0002, STRIDE E4). Khóa ngoại ghép kèm `user_id` ép DB tự chặn lệch chủ sở hữu (NFR-02). `HasQueryFilter(x => x.DeletedAt == null)` ngăn quên lọc bản ghi trong thùng rác (FR-13). Cột `search_vector` sinh tự động qua `immutable_unaccent` hỗ trợ tìm không dấu (BR-25). `ModuleBoundaryTests` ngăn module này dùng thẳng lớp nội bộ của module khác (ADR-0001).
- **Phân quyền 3 user DB runtime và user chủ:**

  | User DB | Schema `public` | Schema `bff` | Schema `migrations` / DDL (Data Definition Language) | Test chứng minh (`DatabaseRoleTests.cs`) |
  |---|---|---|---|---|
  | `learnops_api` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` (riêng `activity_logs` và `email_outbox` bị `REVOKE DELETE`) | Không có quyền | Không có quyền (`42501`) | `Lam_duoc_viec_cua_minh`, `Bi_chan_khi_vuot_quyen` (`DELETE` 2 bảng, `SELECT bff.sessions`, `CREATE TABLE`, `DROP TABLE`, `migrations.history`), `Bang_co_cot_serial_tao_sau_nay_van_INSERT_duoc` |
  | `learnops_bff` | Không có quyền (`REVOKE ALL ON SCHEMA public FROM PUBLIC`) | `SELECT`, `INSERT`, `UPDATE`, `DELETE` + `USAGE` sequence | Không có quyền (`42501`) | `Lam_duoc_viec_cua_minh` (`INSERT`/`UPDATE bff.sessions`), `Bi_chan_khi_vuot_quyen` (`SELECT public.users`, `CREATE TABLE bff.hack`), `Bang_co_cot_serial_tao_sau_nay_van_INSERT_duoc` |
  | `learnops_job` | `SELECT`, `INSERT`, `UPDATE`, `DELETE` + `USAGE` sequence (để dọn dữ liệu quá hạn BR-36) | Chỉ `SELECT`, `DELETE` (dọn dòng `bff.sessions` sót) | Không có quyền (`42501`) | `Lam_duoc_viec_cua_minh` (`SELECT users`, `DELETE bff.sessions`, `activity_logs`, `email_outbox`), `Bi_chan_khi_vuot_quyen` (`INSERT`/`UPDATE bff.sessions`, `TRUNCATE users`) |
  | User chủ (`Owner`) | Toàn quyền | Toàn quyền | Chạy migration qua `DesignTimeDbContextFactory` | `DatabaseFixture.InitializeAsync` |

- **Ví dụ có số:** Trong `DatabaseSchemaTests`, gán `Week` của `stranger` vào `Roadmap` khác chủ bị chặn với mã `23503`. Xóa cứng tuần cũ chỉ đặt `prev_week_id = NULL` (giữ mục học) nhờ `items_prev_week_fk` viết tay bằng SQL. Tìm `"ghi chu docker"` vẫn khớp `"Ghi chú Docker"` nhờ `immutable_unaccent` và index GIN (Generalized Inverted Index). Hai tab cùng sửa 1 ghi chú làm lần lưu sau ném `DbUpdateConcurrencyException`.
- **Nếu bỏ đi thì hỏng gì:** Nếu BFF và API chung user chủ, lỗi SQL ở BFF có thể đọc/xóa toàn bộ `public.users`. Bỏ khóa ngoại ghép thì một lỗi thiếu điều kiện `WHERE user_id` sẽ gắn nhầm mục học vào lộ trình người khác. Bỏ `REVOKE DELETE` trên `activity_logs` và `email_outbox` cho phép API xóa dấu vết kiểm toán.
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|
  | Dùng chung 1 user DB cho BFF, API, job | Dễ cấu hình chuỗi kết nối | Lộ BFF là lộ toàn bộ dữ liệu nghiệp vụ và migration | Vi phạm ADR-0002 và STRIDE E4 |
  | Tách API thành nhiều project `.csproj` ngay từ đầu | Trình biên dịch tự chặn gọi chéo | Chậm build, phức tạp khi 1 người làm | `ModuleBoundaryTests` đủ chặn trong 1 project (ADR-0001) |

- **Có tối ưu hơn được không:** Khi có người thứ hai cùng phát triển một module, cân nhắc tách module đó thành project riêng. Ở quy mô 1 người, 1 project + `ModuleBoundaryTests` giữ chi phí thấp nhất.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Mỗi lớp nền tảng chặn đúng một điểm mù của lớp khác. Không có `InternalKeyMiddleware`, kẻ xấu gọi thẳng API và giả `X-Forwarded-For` để vô hiệu hóa `WriteRateLimit` cùng khóa đăng nhập. Có khóa nội bộ nhưng thiếu `ClientIp.ToLimitKey` thì chúng đổi 64 bit cuối IPv6 hoặc gửi dạng IPv4-mapped để lách BR-40. Có chặn `429` nhưng thiếu `ApiProblemWriter` và `ErrorTexts*.resx` thì BFF nhận JSON không đồng nhất hoặc lộ stack trace khi lỗi `500`. Có phản hồi chuẩn nhưng thiếu `SafeJsonFormatter` và `TokenPathMask` thì token trong đường dẫn vẫn rò ra log. Cuối cùng, nếu bug ở endpoint lọt qua mọi lớp HTTP, ba user DB, khóa ngoại ghép và `HasQueryFilter` vẫn chặn lệch chủ sở hữu. Các bảng `activity_logs` và `email_outbox` cũng không bị API xóa nhầm.

## 6. Lỗi đã gặp và đã sửa trong lúc làm

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|
| Tiêu đề lỗi trong `ErrorTexts.resx` lệch spec ở 4 mã (`validation_failed`, `unauthenticated`, `rate_limited`, `locked`) | Viết từ phiếu nền tảng, chưa đối chiếu từng `title` trong `docs/api/README.md` | Soát phiếu 4b (commit `afaff85`, `AGENTS.md` 21/12/2026) | Đồng bộ `ErrorTexts.resx` và `ErrorTexts.en.resx` theo spec; thêm kiểm tra trong `scripts/kiem-api.py` | `ErrorResponseTests.Moi_ma_loi_co_du_chu_tieng_Viet_va_tieng_Anh` và `scripts/kiem-api.py` |
| IPv6 kèm `%scope` (vd: `2001:db8::7%1`) có thể gây lỗi ghi cột `inet` | `IPAddress.TryParse` giữ lại `ScopeId` | Review phiếu 4b (commit `f5c0ef4`, `AGENTS.md` 21/12/2026) | Dựng lại `new IPAddress(ip.GetAddressBytes())` khi `ScopeId != 0` trong `InternalKeyMiddleware.ParseIp` | `InternalKeyTests.Khoa_dung_thi_lay_IP_tu_BFF_va_bo_header_gia` |
| Chạy lại `db/roles.sql` cấp lại quyền `DELETE` trên `activity_logs` và `email_outbox` cho `learnops_api`; thiếu `USAGE` sequence cho cột `serial` | Câu `GRANT ... ON ALL TABLES` chạy lại sau migration đã ghi đè `REVOKE` trước đó | Review PR #13 (commit `c7d1d20`) | Thêm vòng lặp `REVOKE DELETE` ngay trong `db/roles.sql` và `InitialSchema.cs`; cấp `GRANT USAGE ON ALL SEQUENCES` và `ALTER DEFAULT PRIVILEGES` | `DatabaseRoleTests.Bi_chan_khi_vuot_quyen` và `Bang_co_cot_serial_tao_sau_nay_van_INSERT_duoc` |
| Cả bộ test đỏ lỗi `53300` (hết kết nối PostgreSQL) dù đã gọi `ClearPool` | `UseLearnOpsPostgres` gọi `MapEnum` làm EF Core tạo `NpgsqlDataSource` riêng mà `ClearPool` không đóng được | Chạy cả bộ test phiếu 4b và 4c1b (commit `f5c0ef4`, `09a8520`, `AGENTS.md`) | Đặt `Pooling = false` cho chuỗi kết nối của DB dùng một lần trong `DatabaseFixture.CreateSeparateDatabaseAsync` | `DatabaseFixture.cs:46-57` (chạy cả bộ 2–3 lần liên tiếp) |
| Test cấu hình khóa nội bộ chạy cả host lỗi không ổn định theo thời điểm tắt host | `WebApplicationFactory` ném lỗi phụ thuộc lúc đóng host | PR #12 (commit `2ad4a63`) | Kiểm thẳng `IStartupValidator.Validate()` trên `ServiceCollection` | `InternalKeyTests.Cau_hinh_khoa_sai_thi_khong_khoi_dong` |

## 7. Lỗi hay gặp khi tự viết lại

| Lỗi | Hậu quả | Test bắt |
|---|---|---|
| Đặt `RequestLogMiddleware` bên trong `UseExceptionHandler` | Mất dòng log hoặc sai mã trạng thái khi xảy ra lỗi `500` | `RequestLogTests.Log_co_trace_id_nhung_khong_co_duong_dan_khoa_hay_IP` |
| Trả `CanWrite` theo header `Accept` của client | Client gửi `Accept: text/html` nhận phản hồi lỗi không phải JSON | `ErrorResponseTests.Client_chi_nhan_html_van_nhan_dung_mau_loi` |
| Dùng `==` để so khóa nội bộ hoặc dừng vòng lặp sớm | Lộ thông tin khóa qua thời gian phản hồi | `InternalKeyTests.Thieu_hoac_sai_khoa_tra_401` |
| Quên gỡ `X-Forwarded-For` và `X-LearnOps-Internal-Key` sau khi kiểm | Lớp sau có thể đọc nhầm header giả hoặc vô tình ghi khóa ra log | `InternalKeyTests.Khoa_dung_thi_lay_IP_tu_BFF_va_bo_header_gia` |
| Gộp luôn request `GET` vào bộ đếm 60 lần ghi/phút | Người dùng chỉ đọc trang liên tục cũng bị `429` | `WriteRateLimitTests.Lan_ghi_thu_61_tra_429_con_doc_va_nguoi_khac_khong_bi_anh_huong` |
| Dùng SQLite hoặc EF InMemory thay PostgreSQL thật | Bỏ sót lỗi `citext`, `immutable_unaccent`, khóa ghép và `42501` | `DatabaseSchemaTests` và `DatabaseRoleTests` (Testcontainers) |
| Quên `REVOKE ALL ON SCHEMA public FROM PUBLIC` trong `db/roles.sql` | `learnops_bff` vẫn đọc được bảng nghiệp vụ ở `public` | `DatabaseRoleTests.Bi_chan_khi_vuot_quyen` |
| Quên tách module qua `Contracts/` | Dính chặt mã nguồn giữa `Accounts` và `Platform`, trái ADR-0001 | `ModuleBoundaryTests.Module_khong_dung_thang_phan_ben_trong_cua_module_khac` |

## 8. Câu hỏi tự kiểm

1. **Vì sao `ApiProblemWriter.CanWrite` luôn trả `true` thay vì kiểm header `Accept`?**
   <details><summary>Đáp án</summary>Client duy nhất của API là BFF. Luôn trả `true` đảm bảo mọi lỗi đều ra `application/problem+json` kể cả khi client gửi `Accept: text/html` (`ErrorResponseTests.Client_chi_nhan_html_van_nhan_dung_mau_loi`).</details>
2. **Vì sao `InternalKeyMiddleware` băm SHA-256 trước khi gọi `CryptographicOperations.FixedTimeEquals`?**
   <details><summary>Đáp án</summary>So trực tiếp hai chuỗi khác độ dài có thể lộ độ dài khóa thật. Băm SHA-256 đưa mọi khóa về đúng 32 byte để thời gian so luôn đồng đều (`InternalKeyMiddleware.cs:70-88`).</details>
3. **Vì sao `InternalKeyMiddleware` trả `null` khi `X-LearnOps-Client-IP` thiếu hoặc sai, thay vì lấy IP kết nối TCP (Transmission Control Protocol)?**
   <details><summary>Đáp án</summary>IP kết nối TCP khi chạy thật là IP của BFF. Nếu dùng nó, một người bị khóa sẽ khóa luôn mọi người dùng khác (`InternalKeyMiddleware.cs:40-44`).</details>
4. **Vì sao `SafeJsonFormatter` bỏ qua `scopeProvider` của ASP.NET Core?**
   <details><summary>Đáp án</summary>Scope mặc định của framework chứa nguyên đường dẫn request. Đường dẫn đó có thể mang token link đăng ký hoặc đặt lại mật khẩu, vi phạm STRIDE I5 và TC-161.</details>
5. **Điểm khác nhau cốt lõi về quyền DB giữa `learnops_api`, `learnops_bff` và `learnops_job` là gì?**
   <details><summary>Đáp án</summary>`learnops_api` chỉ dùng `public` (bị thu `DELETE` ở `activity_logs` và `email_outbox`). `learnops_bff` chỉ dùng `bff`. `learnops_job` dùng `public` để dọn dữ liệu và chỉ có `SELECT, DELETE` ở `bff` (`db/roles.sql:25-59`).</details>
6. **(Phỏng vấn) Nếu API tăng từ 1 bản lên 3 bản song song, thành phần nào ở phần nền tảng hỏng đầu tiên?**
   <details><summary>Đáp án</summary>`WriteRateLimit` hỏng trước vì bộ đếm nằm trong RAM của từng bản. Khi đó người dùng có `3 × 60 = 180` lần ghi/phút (BR-47). Cần chuyển bộ đếm sang Redis hoặc bảng chung ở PostgreSQL. Khóa nội bộ, `ApiProblemWriter`, log JSON và quyền DB vẫn chạy đúng.</details>
7. **(Phỏng vấn) Giả sử kẻ tấn công lấy được mật khẩu DB của `learnops_bff`, thiệt hại tối đa là gì và lớp nào chặn lan sang dữ liệu học tập?**
   <details><summary>Đáp án</summary>Kẻ tấn công đọc, sửa, xóa được `bff.sessions` (token đã mã hóa bằng khóa riêng của BFF). Chúng không đọc được `public.users`, lộ trình hay ghi chú vì `REVOKE ALL ON SCHEMA public FROM PUBLIC` chặn với mã `42501`.</details>

## 9. Tài liệu tham khảo
- [RFC 9457 – Problem Details for HTTP APIs](https://datatracker.ietf.org/doc/html/rfc9457)
- [W3C (World Wide Web Consortium) – Trace Context](https://www.w3.org/TR/trace-context/)
- [Microsoft Learn – Rate limiting middleware in ASP.NET Core](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit)
- [Microsoft Learn – CryptographicOperations.FixedTimeEquals](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.cryptographicoperations.fixedtimeequals)
- [Microsoft Learn – EF Core Global Query Filters](https://learn.microsoft.com/en-us/ef/core/querying/filters)
- [PostgreSQL Documentation – Privileges](https://www.postgresql.org/docs/current/ddl-priv.html)
- [PostgreSQL Documentation – `citext` and `unaccent`](https://www.postgresql.org/docs/current/citext.html)
- Tài liệu nội bộ: [lỗi chung API](../api/README.md); [ADR-0001](../adr/0001-tach-service.md); [ADR-0002](../adr/0002-postgresql.md); [ADR-0004](../adr/0004-truyen-ip-that.md); [STRIDE đăng nhập](../bao-mat/stride-dang-nhap.md).
