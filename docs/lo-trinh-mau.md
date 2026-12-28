# Nội dung 3 lộ trình mẫu

Bản 0.1 · 20/12/2026 · Dựa trên SRS v1.11 (FR-16, BR-48) · Trạng thái: **Đã duyệt** (Lộc, 21/12/2026).

Tự soạn từ lộ trình học của Lộc, không chép từ roadmap.sh. Bản tiếng Anh viết cùng lúc với file mẫu khi code. Link chỉ trỏ tới trang chính thức của công cụ hoặc khóa học; trạng thái link kiểm lại khi code.

## Fullstack .NET

Từ 28/12/2026, mỗi mục của mẫu này có link chính và mô tả (học để làm gì, thế nào là xong, đọc thêm). Nội dung đầy đủ nằm trong `roadmap-templates.vi.json` và `roadmap-templates.en.json`; bảng dưới chỉ ghi tên mục.

Mã `fullstack-dotnet` · 10 tuần · 29 mục · Từ thiết kế, API .NET, giao diện Next.js tới đưa app lên mạng.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | Đặc tả và thiết kế | Viết user story kèm tiêu chí chấp nhận · Vẽ ERD cho app của mình · Vẽ C4 mức 1 và 2 · Viết ADR đầu tiên |
| 2 | API .NET đầu tiên | Tạo CRUD bằng ASP.NET Core · Lưu dữ liệu bằng EF Core và migration · Trả lỗi theo ProblemDetails |
| 3 | Viết test cho API | Unit test bằng xUnit · Integration test với Testcontainers · Test người này không đọc được dữ liệu người kia |
| 4 | TypeScript và React | Kiểu, union và generic trong TypeScript · Component, props và state · Làm form có kiểm dữ liệu |
| 5 | Next.js gọi API thật | Trang danh sách và chi tiết · Đủ 4 trạng thái: đang tải, rỗng, lỗi, có dữ liệu · Test giao diện bằng Playwright |
| 6 | Đăng nhập và phân quyền | Phân biệt phiên và token · Đăng nhập bằng cookie HttpOnly · Chống CSRF và giới hạn số lần thử |
| 7 | Docker | [Viết Dockerfile nhiều giai đoạn](https://docs.docker.com/get-started/) · Dựng web, API và DB bằng docker compose |
| 8 | CI với GitHub Actions | [Build và test trên mỗi pull request](https://docs.github.com/actions) · Quét lỗ hổng trong thư viện |
| 9 | Đưa app lên mạng | Deploy bản chạy có HTTPS · Quản lý secret ngoài mã nguồn · Chạy migration an toàn khi phát hành |
| 10 | Vận hành | Log có cấu trúc và mã tra cứu · Cảnh báo khi app lỗi · Sao lưu và khôi phục thử DB |

## DevOps

Mã `devops` · 10 tuần · 28 mục · Từ Docker tới giám sát hệ thống chạy thật.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | Linux và mạng cơ bản | Dùng dòng lệnh, quyền file, tiến trình · Hiểu DNS, cổng, HTTP và TLS · Viết một shell script tự động hóa |
| 2 | Docker cơ bản | [Viết Dockerfile cho một API](https://docs.docker.com/get-started/) · Dựng nhiều container bằng docker compose · Giảm kích thước image |
| 3 | CI | [Chạy build và test trên mỗi pull request](https://docs.github.com/actions) · Lưu cache để CI nhanh hơn · Đẩy image lên registry |
| 4 | CD | Deploy tự động lên môi trường thử · Quay lại bản trước khi bản mới lỗi · Chạy migration trước khi đổi bản |
| 5 | Cloud | Dựng máy chủ, DB và tên miền có HTTPS · Phân quyền tối thiểu cho tài khoản cloud · Theo dõi chi phí |
| 6 | Hạ tầng bằng mã | [Dựng lại hạ tầng bằng Terraform](https://developer.hashicorp.com/terraform/tutorials) · Quản lý file state an toàn |
| 7 | Reverse proxy | [Đặt 2 bản app sau Nginx](https://nginx.org/en/docs/beginners_guide.html) · Bật TLS và chuyển hướng HTTPS |
| 8 | Kubernetes | [Hiểu pod, deployment, service](https://kubernetes.io/docs/tutorials/) · Cấu hình health check và giới hạn tài nguyên · Cập nhật app không gián đoạn |
| 9 | Giám sát | [Thu số liệu bằng Prometheus](https://prometheus.io/docs/introduction/overview/) · [Dựng dashboard Grafana](https://grafana.com/tutorials/) · Đặt mục tiêu dịch vụ và cảnh báo |
| 10 | Bảo mật và độ tin cậy | [Quét image và thư viện](https://trivy.dev) · Diễn tập khôi phục DB · Viết báo cáo sau sự cố |

## AI Engineer

Mã `ai-engineer` · 9 tuần · 25 mục · Xây sản phẩm dùng mô hình ngôn ngữ có sẵn, từ Python tới đánh giá và vận hành.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | Python | [Cú pháp, kiểu dữ liệu và hàm](https://docs.python.org/3/tutorial/) · Môi trường ảo và quản lý thư viện · Viết một API nhỏ bằng FastAPI |
| 2 | Dữ liệu và ML cơ bản | [Phân tích một bộ dữ liệu bằng Pandas](https://www.kaggle.com/learn) · [Huấn luyện mô hình phân loại](https://developers.google.com/machine-learning/crash-course) · Hiểu tập train, test và quá khớp |
| 3 | Mô hình ngôn ngữ chạy thế nào | Token, ngữ cảnh và nhiệt độ · [Ý tưởng chính của Transformer](https://huggingface.co/learn/llm-course) |
| 4 | Gọi LLM qua API | [Viết prompt có ví dụ và ràng buộc](https://www.promptingguide.ai) · Nhận kết quả JSON đúng schema · Xử lý lỗi, hết hạn mức và chi phí |
| 5 | Tool use | Cho mô hình gọi một hàm của mình · Kiểm dữ liệu trước khi chạy hàm |
| 6 | RAG | Chia tài liệu và tạo embedding · [Tìm theo ý nghĩa bằng pgvector](https://github.com/pgvector/pgvector) · Trả lời kèm trích dẫn nguồn |
| 7 | Agent và MCP | [Các mẫu thiết kế agent](https://www.anthropic.com/engineering/building-effective-agents) · [Viết một MCP server nhỏ](https://modelcontextprotocol.io) · Giới hạn quyền của agent |
| 8 | Đánh giá | Soạn bộ 20 câu hỏi có đáp án mẫu · Chạy đánh giá mỗi khi đổi prompt · So sánh hai mô hình trên cùng bộ câu hỏi |
| 9 | Vận hành và bảo mật | Theo dõi chi phí và độ trễ · Chống prompt injection · Có phương án dự phòng khi nhà cung cấp lỗi |
