# LearnOps

Trợ lý học tập: lộ trình, nhật ký lỗi, ghi chú markdown và câu hỏi ôn tập sinh bằng AI.

Stack dự kiến: Next.js (TypeScript, BFF), ASP.NET Core (C#), FastAPI (Python), PostgreSQL, Docker.

## Tài liệu

| Tài liệu | Trạng thái |
|---|---|
| [SRS](docs/srs.md) | v1.11 (v1.8 đã duyệt 17/12/2026; v1.9 chỉ thêm truy vết, chờ duyệt; v1.10 ghi 7 điểm xác thực Lộc chốt 20/12/2026; v1.11 thêm lộ trình mẫu, chờ duyệt nội dung) |
| [Test case đợt 1](docs/test-cases-dot-1.md) | 0.12, nháp, chờ Lộc duyệt |
| [ERD](docs/erd.dbml) + [phép thử thêm](docs/erd-kiem-them.sql) | 0.10 (0.9 đã duyệt 17/12/2026; 0.10 thêm vé đặt mật khẩu theo chốt 20/12/2026); kiểm bằng skill `review-erd` |
| [Sơ đồ](docs/so-do/) (use case, swimlane, tuần tự, trạng thái) | 0.4–0.7 (mỗi file ghi bản riêng); C4 lên 0.4 vì vẽ lại hình mức 2, chờ soát |
| [C4](docs/kien-truc/c4.md) | 0.3, đã duyệt (17/12/2026) |
| [API design đợt 1](docs/api/README.md) (46 API, theo template 7 mục) | 0.4: 12 API xác thực đã duyệt (20/12/2026); 34 API còn lại chờ review nội dung |
| [STRIDE xác thực](docs/bao-mat/stride-dang-nhap.md) | 0.1, nháp, chờ Lộc duyệt |
| [ADR](docs/adr/) 0001–0007 | Đã chấp nhận (0001–0006 Lộc duyệt 17/12/2026; 0007 tên miền email Lộc chọn 18/12/2026, chờ soát nội dung) |
| [Wireframe](docs/wireframe/index.html) (3 màn) | Kiểu "tuyến tàu", Lộc chọn 18/12/2026 |
| [Moodboard](docs/moodboard.md) (5 mẫu) | 0.1, Lộc chọn hướng A "công cụ developer yên tĩnh" |

Ảnh sơ đồ, ERD, wireframe: [docs/so-do/anh](docs/so-do/anh/). Bản chốt để đọc/in (DOCX + PDF, không đưa lên git) dựng lại bằng `scripts/ban-chot/dung.ps1` sau mỗi lần sửa tài liệu, ra thư mục `ban-chot/`.

Kiểm tài liệu: `python scripts/doi-chieu-kien-truc.py`. Cách làm việc với AI trong repo: [CLAUDE.md](CLAUDE.md).

## Chạy local

Cần Docker Desktop (có Docker Compose v2).

```bash
cp .env.example .env   # điền POSTGRES_PASSWORD và mật khẩu trong ConnectionStrings__Owner
docker compose up -d   # Postgres 18 + Mailpit
```

- Postgres: `127.0.0.1:5432`, database `learnops`, user `learnops_owner` (chỉ cho migration).
- Mail gửi từ app khi dev vào Mailpit: http://localhost:8025. Muốn nhận vào Gmail thật thì làm theo khối Gmail trong `.env.example`.
- Dừng: `docker compose stop`. Không dùng `docker compose down -v` (xóa dữ liệu DB).

API (.NET 10, thư mục `apps/api`): `dotnet build`, `dotnet test` (cần Docker đang chạy vì test tích hợp dùng Postgres thật qua Testcontainers). Mỗi PR chạy CI trên GitHub Actions: `ci-api` (format, build, test, quét gói lỗi) và `ci-docs` (đối chiếu tài liệu).

Chuẩn bị DB và chạy API lần đầu (Postgres local đang chạy, đã điền `POSTGRES_PASSWORD`, `ConnectionStrings__Owner`, `INTERNAL_API_KEY` trong `.env`):

```powershell
# Ở gốc repo: tạo 3 user quyền hạn chế, rồi đặt mật khẩu cho user của API (gõ khi được hỏi)
docker compose up -d
docker compose cp db/roles.sql postgres:/tmp/roles.sql
docker compose exec postgres psql -U learnops_owner -d learnops -v ON_ERROR_STOP=1 -f /tmp/roles.sql
docker compose exec postgres psql -U learnops_owner -d learnops -c "\password learnops_api"
# Điền mật khẩu vừa đặt vào ConnectionStrings__Api trong .env

# Trong apps/api: tạo bảng bằng user chủ DB, rồi chạy API
dotnet tool restore
dotnet ef database update --project src/LearnOps.Api
dotnet run --project src/LearnOps.Api     # http://localhost:5131, /health không cần khóa
```

Mọi request khác phải có header `X-LearnOps-Internal-Key`. Đổi bảng thì sửa entity và cấu hình trong `Data/Configurations`, rồi `dotnet ef migrations add <Tên> --project src/LearnOps.Api -o Data/Migrations`.
