# Bản đồ học LearnOps

Trang này giúp bạn hiểu **toàn cảnh** trước khi đọc tài liệu từng chức năng: dự án làm gì, các phần nói chuyện với nhau thế nào, vì sao chọn từng công nghệ, và nên đọc theo thứ tự nào. Code do AI viết thường dùng nhiều kỹ thuật cùng lúc nên dễ mơ hồ; đọc trang này trước, rồi mới mở code.

## 1. LearnOps là gì
Trợ lý tự học cho developer: tạo **lộ trình học** theo tuần, ghi **nhật ký lỗi** gặp khi học, viết **ghi chú markdown**, và (đợt 2) để AI **sinh câu hỏi ôn tập** từ ghi chú. Một người phát triển, khoảng 10 giờ/tuần, **ngân sách 0 đồng**, tối đa 50 tài khoản (BR-37), tải dưới 1 request/giây.

Hai ràng buộc này (0 đồng, tải nhỏ) giải thích gần như mọi lựa chọn bên dưới: chọn cách **đơn giản nhất mà vẫn đúng**, không thêm hạ tầng tốn tiền hoặc tốn công vận hành.

## 2. Các phần của hệ thống
```mermaid
flowchart LR
  U[Trình duyệt] -- cookie __Host-sid --> B[Next.js<br/>giao diện + BFF]
  B -- access token + khóa nội bộ + IP thật --> A[API .NET 10<br/>modular monolith]
  A --> D[(PostgreSQL)]
  B --> D2[(schema bff<br/>token đã mã hóa)]
  A -- worker gửi email --> M[Resend / Mailpit khi dev]
  A -- kiểm chống bot --> T[Cloudflare Turnstile]
  A -- kiểm mật khẩu lộ --> H[Have I Been Pwned]
  J[Job nền<br/>GitHub Actions mỗi giờ] --> D
```

| Phần | Làm gì | Vì sao tách như vậy |
|---|---|---|
| Next.js (BFF) | Vẽ giao diện; giữ token thay trình duyệt; gắn token vào request gọi API | Trình duyệt **không bao giờ** cầm token, JavaScript độc có chạy cũng không lấy được (ADR-0003) |
| API .NET | Toàn bộ nghiệp vụ và dữ liệu | Một chỗ duy nhất kiểm quyền, kiểm `user_id`, kiểm giới hạn |
| PostgreSQL | Lưu mọi dữ liệu có cấu trúc, kể cả hàng đợi email, bộ đếm khóa đăng nhập | Không cần Redis hay hàng đợi riêng ở tải này (ADR-0002) |
| Worker email | Chạy trong tiến trình API, lấy email từ bảng `email_outbox` rồi gửi | Gửi email không làm request chậm; lỗi thì thử lại (ADR-0006) |
| Job nền | Dọn dữ liệu quá hạn, gửi email bị dời | Render bản free ngủ sau 15 phút, nên việc định kỳ chạy ở GitHub Actions |

## 3. Vì sao chọn công nghệ này, còn cách nào khác
| Chọn | Cách khác | Vì sao không chọn cách khác (lúc này) | Khi nào nên đổi |
|---|---|---|---|
| **BFF giữ token**, trình duyệt chỉ có cookie HttpOnly | SPA tự giữ JWT trong `localStorage` | Lỗ XSS là mất token; khó thu hồi | Không đổi: đây là cách an toàn được khuyên cho app web |
| **JWT 5 phút + kiểm phiên trong DB mỗi request** | JWT thuần (không kiểm DB); session cookie thuần | JWT thuần không thu hồi được ngay khi đăng xuất; session thuần thì API phải tin cookie của trình duyệt, trái mô hình BFF | Tải lớn: thêm cache phiên (Redis) thay cho đọc DB mỗi request |
| **Modular monolith** (1 project, chia module) | Microservices | 1 người làm, tải nhỏ: tách service chỉ thêm việc deploy, gọi mạng, lỗi phân tán | Khi một module cần scale hoặc deploy riêng |
| **PostgreSQL cho mọi thứ** (outbox, khóa, hạn mức) | Redis cho bộ đếm, RabbitMQ cho hàng đợi | Thêm dịch vụ = thêm tiền và vận hành; Postgres đủ nhanh ở dưới 1 request/giây | Chạy từ 2 bản API trở lên hoặc tải tăng nhiều lần |
| **Rate limiter trong RAM** (có sẵn của ASP.NET Core) | Bảng đếm trong Postgres, Redis | Đợt 1 chỉ 1 bản API nên bộ đếm trong RAM đúng; API khởi động lại thì về 0 (chấp nhận, BR-47) | Chạy từ 2 bản API: chuyển bộ đếm sang Postgres hoặc Redis |
| **Test tích hợp với Postgres thật** (Testcontainers) | EF Core InMemory, SQLite | InMemory không có `citext`, khóa dòng, `ON CONFLICT`, transaction thật, nên test xanh mà chạy thật vẫn lỗi | Không đổi |
| **Render + Neon gói free** | Azure, VPS | 0 đồng; đánh đổi: máy ngủ sau 15 phút, request đầu chậm tới 90 giây (NFR-01) | Khi có ngân sách hoặc cần luôn thức |

## 4. Một request đi qua API thế nào
Thứ tự middleware ở `apps/api/src/LearnOps.Api/Program.cs`, mỗi lớp một việc:

1. **Ngôn ngữ** (`UseRequestLocalization`): đọc `Accept-Language` để lỗi trả về đúng tiếng Việt/Anh.
2. **Ghi log request** (`Common/Http/RequestLogMiddleware.cs`): ghi đường dẫn, mã trả về, thời gian; không ghi token, email, mật khẩu (NFR-07).
3. **Bắt lỗi** (`UseExceptionHandler`): lỗi không lường trước thành 500 có mã tra cứu, không lộ chi tiết.
4. **Khóa nội bộ** (`Common/Http/InternalKeyMiddleware.cs`): API có địa chỉ công khai nên chỉ nhận request có khóa của BFF; lấy IP thật của người dùng từ header BFF gửi (ADR-0004).
5. **Xác thực** (`Modules/Accounts/Sessions/SessionAuthentication.cs`): kiểm chữ ký JWT, rồi kiểm phiên trong DB còn sống không.
6. **Giới hạn tần suất** (`Common/Http/WriteRateLimit.cs`): 60 lần ghi/phút mỗi người; các API chưa đăng nhập có giới hạn riêng theo IP.
7. **Endpoint** của module (ví dụ `Modules/Accounts/Login/LoginEndpoints.cs`): kiểm dữ liệu, gọi service nghiệp vụ.

Lỗi luôn trả theo một khuôn (Problem Details): `code` cố định cho BFF xử lý, `title`/`detail` theo ngôn ngữ người dùng (`Common/Errors/`). Mỗi mã lỗi chỉ một tiêu đề ở mọi API; `scripts/kiem-api.py` kiểm điều này trong CI.

## 5. Cấu trúc thư mục code
```
apps/api/src/LearnOps.Api/
  Program.cs            lắp các lớp middleware và endpoint
  Common/               dùng chung: lỗi, HTTP (khóa nội bộ, IP, giới hạn), log
  Data/                 DbContext, cấu hình bảng, migration
  Modules/
    Accounts/           tài khoản: phiên, đăng nhập, đăng ký, email của tài khoản
    Platform/           hạ tầng nghiệp vụ dùng chung: email (outbox, worker), Turnstile
    Roadmaps/ ErrorLogs/ Notes/   chưa code (tuần sau)
apps/api/tests/LearnOps.Api.Tests/   test tích hợp, mỗi chức năng một file *Tests.cs
```
Module chỉ gọi nhau qua `Contracts/` (ví dụ Accounts gọi `Platform/Contracts/IEmailOutbox`). `ModuleBoundaryTests.cs` làm đỏ CI nếu module gọi thẳng vào bên trong module khác.

## 6. Chức năng đã làm và thứ tự đọc
| Thứ tự | Chức năng | Tài liệu | PR |
|---|---|---|---|
| 0 | Công cụ kiểm chất lượng test và CI (độ bao phủ, Stryker, kiem-tc, gitleaks) | [00-cong-cu-test-va-ci.md](00-cong-cu-test-va-ci.md) | chore/test-tooling |
| 1 | Nền tảng HTTP và DB: khuôn lỗi, IP thật, khóa nội bộ, giới hạn ghi, log JSON, schema đợt 1, user DB quyền hạn chế | [01-nen-tang-http-va-db.md](01-nen-tang-http-va-db.md) | #12, #13 (repo cũ) |
| 2 | Gửi email qua outbox, worker, đóng băng nội dung, hạn mức, HIBP và Turnstile | [02-gui-email-qua-outbox.md](02-gui-email-qua-outbox.md) | #14 (repo cũ) |
| 3 | Phiên đăng nhập, JWT, làm mới token, đăng xuất | [04a-phien-va-token.md](04a-phien-va-token.md) | #20 |
| 4 | Đăng nhập bằng email + mật khẩu | [04b-dang-nhap.md](04b-dang-nhap.md) | #21 |
| 5 | Đăng ký: yêu cầu và email | [04c1-yeu-cau-dang-ky.md](04c1-yeu-cau-dang-ky.md) | (chờ mở) |
| 6 | Đăng ký: kiểm link, nhập mã, hoàn tất | [04c2-hoan-tat-dang-ky.md](04c2-hoan-tat-dang-ky.md) | (chờ mở) |
| 7 | Đặt lại mật khẩu: quên mật khẩu, kiểm link, đặt mật khẩu mới | [04d-dat-lai-mat-khau.md](04d-dat-lai-mat-khau.md) | (chờ mở) |

Cách đọc một chức năng: (1) mục 1–2 của tài liệu (nghiệp vụ, luồng) → (2) mở file test của chức năng, đọc tên test như danh sách yêu cầu → (3) đọc code theo bảng ở mục 3 → (4) mục 4 kỹ thuật và mục 6 lỗi đã sửa → (5) tự trả lời câu hỏi mục 8 trước khi mở đáp án.

## 7. Từ điển
| Từ | Nghĩa ngắn |
|---|---|
| BFF (Backend for Frontend) | Máy chủ đứng giữa trình duyệt và API, giữ token thay trình duyệt |
| JWT | Chuỗi có chữ ký, mang thông tin "ai, phiên nào, hết hạn lúc nào"; ai cũng đọc được nhưng không sửa được |
| ES256 | Kiểu chữ ký JWT dùng khóa bất đối xứng: API giữ khóa riêng để ký, bên kiểm chỉ cần khóa công khai |
| Access token / refresh token | Vé vào cửa ngắn hạn (5 phút) / vé đổi lấy vé mới (dùng một lần) |
| Xoay vòng refresh token | Mỗi lần đổi vé thì vé cũ hết hiệu lực; vé cũ bị dùng lại nghĩa là có kẻ trộm, thu hồi cả phiên |
| Hash / băm | Biến dữ liệu thành chuỗi cố định, không đảo ngược được; DB lưu hash của token để lộ DB cũng không dùng được token |
| Salt, PBKDF2 | Chuỗi ngẫu nhiên trộn vào mật khẩu trước khi băm; băm lặp rất nhiều vòng cho chậm, cản dò mật khẩu |
| HMAC | Băm có khóa bí mật; dùng cho mã 6 số vì 6 chữ số băm thường thì thử hết 1 triệu khả năng trong tích tắc |
| Outbox | Ghi "việc cần gửi email" vào bảng trong cùng transaction với nghiệp vụ; worker gửi sau. Không mất email, không gửi email cho việc đã hủy |
| Transaction | Nhóm câu lệnh DB hoặc thành công hết, hoặc không câu nào có hiệu lực |
| Tranh chấp đồng thời (race condition) | Hai request chạy cùng lúc cùng đọc một giá trị cũ rồi cùng ghi, làm sai kết quả |
| Kiểm-rồi-làm (check-then-act) | Đọc để kiểm rồi mới ghi bằng câu lệnh khác; giữa hai bước, request khác có thể chen vào |
| UPDATE có điều kiện / CAS | `UPDATE ... WHERE giá_trị = giá_trị_lúc_đọc`: chỉ ghi nếu chưa ai đổi; trả 0 dòng nghĩa là đã có người đổi trước |
| UPSERT (`ON CONFLICT`) | Chèn dòng, nếu đã có thì cập nhật, trong một câu lệnh nguyên tử |
| Khóa dòng (`FOR UPDATE`, `FOR NO KEY UPDATE`) | Giữ dòng lại cho tới hết transaction, request khác muốn sửa phải chờ |
| Advisory lock | Khóa theo một con số do mình chọn (ví dụ băm của email), dùng khi không có dòng nào để khóa |
| Rate limiter, fixed window | Đếm số request trong từng ô thời gian cố định (ví dụ mỗi phút), vượt thì trả 429 |
| Fail open / fail closed | Dịch vụ ngoài lỗi thì cho qua / thì chặn lại |
| IDOR | Lỗi đọc được dữ liệu người khác bằng cách đổi id trên URL; LearnOps trả 404 cho id không phải của mình |
| Problem Details | Khuôn JSON chuẩn cho lỗi HTTP (RFC 9457) |
| Testcontainers | Thư viện bật Postgres thật trong Docker cho mỗi lần chạy test |
| Thử ngược (mutation test bằng tay) | Cố tình cài lỗi vào code; test phải đỏ. Không đỏ nghĩa là test chưa bảo vệ được quy tắc đó |
