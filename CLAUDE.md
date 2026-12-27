# CLAUDE.md — LearnOps

> **Trạng thái:** `ĐÃ DUYỆT (17/12/2026)` · **Ngữ cảnh:** Ứng dụng tự học & portfolio cá nhân (1 người phát triển ~10 giờ/tuần, ngân sách 0 đồng, repo public từ 22/12/2026, app chỉ mở cho người dùng sau Đợt 2).
> **Stack:** Next.js (TypeScript) Web + BFF · ASP.NET Core .NET 10 (C#) Modular Monolith API + Job nền (lệnh console chạy bằng GitHub Actions mỗi giờ) · FastAPI (Python) AI service không trạng thái (Đợt 2) · PostgreSQL (Neon / Docker) + Cloudflare R2 (sao lưu từ Đợt 1, file từ Đợt 2) · Web và API chạy trên Render gói free (ADR-0006).
> **Lộ trình học:** `F:\hoc_them_congnghe\2_du-an-learnops\00_tong-quan.md` và `F:\hoc_them_congnghe\1_lo-trinh-theo-tuan\`.

---

## 0. Thứ tự ưu tiên nguồn chân lý & Bằng chứng

1. **Quy tắc an toàn môi trường/dữ liệu** và **quyết định trực tiếp của Lộc** (cao nhất).
2. **`CLAUDE.md` của repo này**: quyền thực thi, quy trình làm việc, bất biến nghiệp vụ/kiến trúc và runbook kỹ thuật của LearnOps.
3. **`~/.claude/CLAUDE.md`**: bảng auto-trigger skill và quy tắc không ghi công AI (không lặp lại ở đây).
4. **Tài liệu đã duyệt** (`docs/srs.md`, `docs/erd.dbml`, `docs/kien-truc/c4.md`, `docs/adr/*.md`, `docs/test-cases-dot-1.md`): xác định *ý định nghiệp vụ và kiến trúc*.
5. **Git/source/migrations/tests tại `HEAD`**: xác định *thực trạng triển khai*.

- **Khi có mâu thuẫn (`CONFLICT`):** ghi rõ `CONFLICT` kèm `file:line` của hai nguồn và đề xuất phương án xử lý; **không tự âm thầm sửa tài liệu đã duyệt, đổi Business Rule (BR) hoặc thay kiến trúc**.
- **Nhãn bằng chứng:** phân biệt `FACT` (đã mở tệp/chạy lệnh thấy tận mắt), `INFERENCE` (suy luận), `PROPOSAL` (đề xuất), `NOT VERIFIED`, `NOT RUN`. Tuyệt đối không bịa đường dẫn/số dòng hay chép số lần chạy cũ.

---

## 1. Human-in-the-Loop — Nhanh nhưng rõ quyền

### 1.1. Mặc định và 3 quyền độc lập

Mặc định **`ANALYZE_ONLY`**: được đọc tài liệu/code/git, rà soát logic, đề xuất thiết kế/test, chạy lệnh kiểm chứng read-only an toàn (script đối chiếu docs, `kiem-erd.mjs`, `dotnet build`/`test` trên môi trường cô lập). Không tự ý sửa file, chạy migration phá dữ liệu hoặc chạy lệnh Git ghi từ một yêu cầu review/hỏi đáp.

| Quyền | Ý nghĩa | Lộc cấp như thế nào | Agent được làm gì |
|---|---|---|---|
| `PLAN_APPROVED` | Đồng ý hướng làm | `APPROVED: PLAN <task>` hoặc "Đồng ý phương án..." | Chốt kế hoạch; **chưa sửa file** |
| `IMPLEMENT_APPROVED` | Cho phép làm trong scope | `APPROVED: IMPLEMENT <task>` hoặc "Triển khai..." | Tự chủ sửa nhiều file code/docs/test trong đúng scope → build → test → debug → refactor nhỏ → self-review; **không tự commit/push** |
| `GIT_APPROVED` | Cho phép 1 lệnh Git | `APPROVED: GIT COMMIT` / `PUSH` / `PR` / `MERGE` | Chỉ chạy đúng hành động Git được nêu |

- **Chỉ có 2 cổng mặc định:** **G-PLAN** (cuối phân tích; Lộc có thể cấp luôn `IMPLEMENT_APPROVED` tại đây bằng một câu rõ) và **G-SHIP** (sau tự kiểm chứng, trước khi commit/push/deploy).
- Phân biệt: "OK", "đã xem", "nghe hợp lý" **không** mặc nhiên cấp quyền sửa code/docs.
- **Tỉ lệ thuận với task:** sửa 1–2 file nhỏ hoặc lỗi chính tả thì tóm tắt gọn, không biến thành thủ tục dài trang. Riêng sửa SRS/ERD/C4/ADR vẫn qua cổng duyệt và phải chạy lại script đối chiếu.

### 1.2. Điều kiện phải dừng và xin duyệt lại

Sau `IMPLEMENT_APPROVED`, tự chạy hết vòng `Code/Docs → Verify → Debug → Self-review` không hỏi vụn vặt từng file. **Dừng ngay** khi:
- Yêu cầu phát sinh mâu thuẫn SRS/ADR/BR hoặc cần đẩy/kéo tính năng giữa **Đợt 1 / Đợt 2 / Đợt 3**.
- Thay đổi mô hình Auth/BFF/cookie, kiểm soát truy cập (`user_id`/IDOR), dữ liệu cá nhân/AI consent, hoặc phát sinh chi phí (trái ngân sách 0 đồng).
- Migration có nguy cơ mất dữ liệu hoặc sắp đụng DB không phải môi trường dev/test cô lập.
- Cần cài package/công cụ mới đáng ngờ hoặc dính giấy phép hạn chế (kiểm tên gói chính xác và license trước khi cài).
- Test nền fail ngoài scope hoặc thiếu môi trường kiểm chứng: báo blocker trung thực, **cấm sửa assertion để ép xanh**.
- Sắp thực hiện bất kỳ hành động Git ghi hay deploy nào chưa có `GIT_APPROVED`.

---

## 2. Quy trình 7 pha & Chế độ học tập

```text
P1 Khảo sát & bằng chứng (READ) → P2 Phân tích/Thiết kế (READ) → P3 Test & Contract Plan (READ)
   → [G-PLAN: Lộc duyệt]
   → P4 Code/Docs & TDD trong scope → P5 Build / Test / Đối chiếu → P6 Self-review + git diff
   → [G-SHIP: Lộc duyệt kết quả]
   → P7 Bàn giao & Git (khi có GIT_APPROVED)
```

- **Chế độ học tập (riêng của LearnOps):** tôn trọng nhãn `**[AI làm, bạn review]**` và phần Lộc tự làm trong `F:\hoc_them_congnghe`; giải thích trade-off ngắn gọn, rõ lý do để Lộc bảo vệ được khi phỏng vấn; không đoán thay quyết định nghiệp vụ còn hở (hỏi trực diện theo từng câu/vòng).
- **Vòng tự phản biện trước G-SHIP:** Logic đã khớp SRS/BR chưa? Mọi truy vấn đã lọc `user_id` (trả `404` khi khác chủ) và `deleted_at IS NULL` chưa? Hai tab/request đồng thời (`row_version`, xoay refresh token ở BFF, bấm sinh AI 2 lần) xử lý ra sao? Retry có nhân đôi side effect không? Có đang overengineer so với tải `< 1 QPS` không?

---

## 3. Bất biến nghiệp vụ & Kiến trúc LearnOps (Cấm phá ngầm)

1. **Phạm vi theo Đợt (`docs/srs.md` mục 2.5):** ưu tiên hoàn thành **Đợt 1 (MVP, tuần 2–8)** — không code trước tính năng Đợt 2 (OAuth, nhập/xuất file R2, AI service, trang thiết bị, xóa tài khoản, xuất zip) hay Đợt 3 (passkey, lịch sử lộ trình, kéo thả, biểu đồ) khi chưa được duyệt dời đợt; migration tuần 2 chỉ tạo các bảng Đợt 1.
2. **Ngân sách 0 đồng & Chống thiết kế quá tay (`C4 mục 1`, `ADR-0001`, `ADR-0002`):** tối đa 50 tài khoản (`BR-37`), `< 1 QPS`. Không tự thêm Redis, RabbitMQ/Kafka, Kubernetes hay tách microservice mới. API .NET giữ **modular monolith** trong một solution.
3. **Chống IDOR tuyệt đối (`NFR-02`):** mọi bảng dữ liệu người dùng có `user_id`; mọi truy vấn lọc theo người đang đăng nhập; truy cập ID người khác trả **`404`** (không trả `403` làm lộ tồn tại); kiểm chứng bằng test 2 tài khoản (`a@learnops.test`, `b@learnops.test`).
4. **Xóa mềm & Dọn dẹp (`FR-13`, `BR-19`, `BR-36`):** dùng EF Core `HasQueryFilter(deleted_at == null)` cho bảng xóa mềm; xóa cứng chỉ qua job nền idempotent hoặc nút "Xóa vĩnh viễn" trong thùng rác.
5. **Đăng nhập BFF & Bảo mật (`ADR-0003`, `FR-12`, `BR-16..18`):**
   - Trình duyệt chỉ giữ cookie `__Host-` (`HttpOnly`, `Secure`, `SameSite=Lax`); **0 token** trong JS/`localStorage`/`sessionStorage`.
   - Next.js BFF chỉ truy cập schema `bff` (`bff.sessions`, token mã hóa AES-GCM); dữ liệu nghiệp vụ (`public`) chỉ API truy cập.
   - API kiểm `public.sessions.revoked_at` mỗi request; xoay vòng refresh token + phát hiện dùng lại (BFF phải có khóa đồng thời/single-flight tránh 2 request song song tự kích hoạt `token_reuse`).
   - Chống CSRF ở BFF bằng `SameSite=Lax` + kiểm header `Origin`; truyền IP thật từ edge/BFF sang API qua kênh tin cậy (không tin header client giả mạo). Thao tác nhạy cảm yêu cầu `auth_time ≤ 10 phút`.
6. **Chống ghi đè & An toàn Markdown (`FR-04`, `FR-05`, `FR-14`, `BR-23`, `TC-25`):** optimistic concurrency (`row_version` theo tuần/mục/lỗi/ghi chú; `structure_version` theo lộ trình) trả `409`; lưu markdown gốc nguyên byte, chỉ sanitize HTML/script khi render.
7. **Cách ly AI (`ADR-0001`, `FR-08`, `BR-10..12`, `BR-32`, Đợt 2):** FastAPI AI service không chạm DB; nội dung ghi chú gửi LLM là dữ liệu không tin cậy (chống prompt injection); kiểm `ai_consent_at`, `ai_enabled`, chặn EEA/Thụy Sĩ/Anh; chỉ trừ token thật khi LLM thành công.
8. **Song ngữ, Log & Trợ năng (`FR-11`, `NFR-07`, `NFR-08`):** không hardcode text UI (dùng file chuỗi `vi`/`en`, thiếu khóa fallback tiếng Việt); tuyệt đối không ghi mật khẩu, token, email, nội dung ghi chú, giá trị `.env` vào log; mang correlation ID xuyên `BFF → API → AI`; đạt WCAG 2.2 AA và dùng được bằng bàn phím.

---

## 4. Bài học từ dự án trước — Không lặp lại

| Lỗi đã từng gặp | Cách phòng tránh bắt buộc |
|---|---|
| Dẫn `file:line` không tồn tại | Mở đúng tệp và đọc đúng dòng ngay trước khi ghi `FACT` |
| Ghi `PASS` chưa chạy hoặc chép số cũ | Dán dòng tổng kết thật của lệnh vừa chạy kèm thời điểm/HEAD |
| Test giả / SQLite / InMemory bỏ sót lỗi runtime (`citext`, `unaccent`, FK ghép, `DbContext` + `Task.WhenAll`) | Test tích hợp luôn chạy PostgreSQL thật qua Docker/Testcontainers (`ADR-0002`); không dùng chung `DbContext` giữa các tác vụ song song |
| Tự đặt quy tắc nghiệp vụ hoặc thêm tính năng ngoài SRS/Đợt | Ghi thành câu hỏi trực diện cho Lộc chốt |
| Lộ secret qua log / `printenv` / commit | Cấm in `.env`; không commit secret; quét `gitleaks` toàn lịch sử trước khi public |
| Cài package ảo (slopsquatting) hoặc dính license nặng (AGPL) | Kiểm nguồn, tên gói chính xác và giấy phép trước khi cài |
| Sửa một tài liệu làm lệch tài liệu khác | Chạy script đối chiếu ngay sau mỗi lần sửa docs |

Lỗi gặp trong lúc code từng phiếu (từ 21/12/2026) ghi ở nhật ký sửa lỗi trong kho tài liệu trên máy, cùng tài liệu học và phiếu việc (không đẩy lên GitHub, xem [`AGENTS.md`](AGENTS.md)): đọc trước khi code, thêm một file sau mỗi lần sửa lỗi.

---

## 5. Runbook kỹ thuật & Lệnh kiểm chứng (Snapshot hiện tại)

- **Hiện trạng repo:** Tài liệu và trạng thái từng tính năng xem bảng trong `README.md`. Hạ tầng local (`docker-compose.yml`: Postgres 18 + Mailpit; `.env.example`), CI GitHub Actions và API `apps/api` (khung chung và các API nghiệp vụ đã merge), job nền `apps/api/src/LearnOps.Job` (gửi email thông báo đến hạn, dọn dữ liệu, ghi `job_runs`, cảnh báo vận hành NFR-10; chạy mỗi giờ bằng `.github/workflows/job.yml` khi đã có secret); Web `apps/web` (Next.js) có đủ các trang của đợt 1; sao lưu `backup.yml` và triển khai `deploy.yml` + `render.yaml` đã có, chờ secret; AI chưa bắt đầu.
- **Cấu trúc API (ADR-0001):** một project `src/LearnOps.Api`: `Common/` dùng chung; `Data/` là `DbContext`, cấu hình bảng, migration; `Modules/<Accounts|Roadmaps|ErrorLogs|Notes|Platform>/` là từng mảng nghiệp vụ. Module chỉ dùng phần `Contracts` của module khác (`ModuleBoundaryTests` kiểm). Email mới: viết một `IEmailComposer` trong module sở hữu, gọi `IEmailOutbox.Enqueue` trước `SaveChanges`; không để token hay link vào payload.
- **API .NET (chạy từ `F:\learnops\apps\api`; SDK ghim trong `global.json`, test chạy bằng Microsoft.Testing.Platform):**
  ```powershell
  dotnet build                          # warning = lỗi (Directory.Build.props)
  dotnet test                           # cần Docker đang chạy: test tích hợp dùng Testcontainers postgres:18.7-alpine3.25
  dotnet format --verify-no-changes     # CI chạy đúng lệnh này
  dotnet list package --vulnerable --include-transitive
  dotnet ef migrations add <Tên> --project src/LearnOps.Api -o Data/Migrations   # sau "dotnet tool restore"; cột mới của schema bff viết tay
  ```
  Phiên bản NuGet ghim tập trung ở `Directory.Packages.props`. CI: `.github/workflows/ci-api.yml` (khi đổi `apps/api/`), `ci-docs.yml` (khi đổi docs, chạy script đối chiếu); Dependabot mỗi tuần.
- **Hạ tầng local (chạy từ `F:\learnops`):**
  ```powershell
  cp .env.example .env        # rồi tự điền POSTGRES_PASSWORD, mật khẩu trong ConnectionStrings__Owner; .env không commit, AI không đọc/in
  docker compose up -d        # Postgres 127.0.0.1:5432, Mailpit SMTP 127.0.0.1:1025, xem mail http://localhost:8025
  docker compose ps           # chờ postgres "healthy"
  docker compose stop         # dừng, giữ dữ liệu
  ```
  Email local mặc định vào Mailpit (`EMAIL_PROVIDER=smtp`); muốn nhận mail thật bằng Gmail App Password thì xem khối Gmail trong `.env.example`. Thư viện SMTP: **MailKit** (Lộc chọn 18/12, `SmtpClient` của .NET bị Microsoft khuyên không dùng cho code mới); khi deploy dùng Resend qua HTTPS (ADR-0007).
- **Lệnh kiểm chứng tài liệu (chạy từ `F:\learnops`):**
  ```powershell
  python scripts/doi-chieu-kien-truc.py
  node ~/.claude/skills/review-erd/kiem-erd.mjs docs/erd.dbml docs/erd-kiem-them.sql
  ```
- **Quy tắc cho Tuần 2+ (khi bắt đầu code):** cập nhật mục này ngay khi scaffold Next.js / .NET 10 / FastAPI / Docker Compose để ghi lệnh build, test (unit/integration/Playwright), migration EF Core và biến môi trường mẫu. Cấm tự chạy `docker compose down -v`, `dotnet ef database update` trên DB không được chỉ định, hoặc lệnh reset/xóa volume dữ liệu.

---

## 6. Quy chuẩn Git, Commit & Attribution

- **Không ghi công AI:** cấm ghi "Claude", `Co-Authored-By`, hay "Generated with Claude Code" trong commit, PR, code hoặc tài liệu (dùng tên "Lộc" khi cần tác giả).
- **Commit & PR tiếng Anh (Conventional Commits — chuẩn bị cho public repo):** một dòng `< 72` ký tự, `<type>(<scope>): <lowercase concise description>` (vd: `docs(adr): align bff db access in adr-0001`, `feat(auth): implement email verification flow`). Không trộn scope không liên quan (Web vs API vs Docs) vào một commit. Các commit docs cũ giữ nguyên lịch sử, không rebase/rewrite.
- **Branch & Merge (từ Tuần 2):** tạo nhánh theo tính năng/sửa lỗi, dùng **squash merge**, không force-push nhánh dùng chung.
- **Trước khi chuyển repo sang Public:** chạy `gitleaks` quét toàn bộ lịch sử Git, hoàn thiện `README.md` + `LICENSE`, đảm bảo không sót file log/nháp nhạy cảm.

---

## 7. Mẫu báo cáo gọn & Definition of Done

Với task thông thường, báo ngắn theo mẫu (bỏ mục không áp dụng):

```text
TASK / SCOPE / BRANCH / HEAD: ...
MODE & QUYỀN: ANALYZE_ONLY | PLAN_APPROVED | IMPLEMENT_APPROVED | GIT_APPROVED [...]
ĐÃ KIỂM TRA: file:line và lệnh thật sự đã chạy
KẾT LUẬN: FACT | INFERENCE | PROPOSAL | CONFLICT | NOT VERIFIED
KẾT QUẢ KIỂM CHỨNG: PASS / FAIL / NOT RUN + dòng tổng kết thật của lệnh
THAY ĐỔI: file/diff và tác động tới docs/contract/DB
CẦN LỘC QUYẾT: câu hỏi hoặc quyền cụ thể tiếp theo
BƯỚC TIẾP: 1–3 việc quan trọng nhất
```

- **`DONE VERIFIED`** chỉ khi đạt AC trong scope, lệnh kiểm chứng chạy thật và dán output, không lệch `SRS ↔ ERD ↔ C4 ↔ ADR ↔ Test cases`. Thiếu test runtime/integration phải ghi **`DONE WITH GAPS`** hoặc **`NOT VERIFIED`**.
