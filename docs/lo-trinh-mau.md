# Nội dung 6 lộ trình mẫu

Bản 0.4 · 28/12/2026 · Dựa trên SRS v1.25 (FR-16, FR-17, FR-18, BR-48, BR-54) · Trạng thái: **Chờ duyệt**. Bản 0.1 (3 mẫu) đã duyệt (Lộc, 21/12/2026).

Tự soạn từ lộ trình học của Lộc, không chép từ roadmap.sh. Bản tiếng Anh viết cùng lúc với file mẫu khi code. Link chỉ trỏ tới trang chính thức của công cụ hoặc khóa học; trạng thái link kiểm lại khi code.

Mỗi tuần có một bài tập về nhà gom các bài của tuần thành một sản phẩm có link để nộp. Bài tập gồm đề, "bắt đầu từ đâu", "chỗ dễ sai" và 2 đến 4 tiêu chí; bài học nào cũng có ít nhất một tiêu chí trỏ về. Đa số tuần ngoại ngữ có thêm bài mẫu. Tuần sau mở khi nộp bài (BR-50). Lộ trình tạo trước bản này không có bài tập, muốn có thì tự thêm hoặc tạo lại từ mẫu.

Mỗi mục có mô tả: học để làm gì, các bước hoặc từ mới, thế nào là xong, đọc thêm. Nội dung đầy đủ nằm trong `roadmap-templates.vi.json` và `roadmap-templates.en.json`; các bảng dưới chỉ ghi tên mục.

## Fullstack .NET

Mã `fullstack-dotnet` · Nhóm Lập trình · Trình độ người mới · 10 tuần · 29 mục · Từ thiết kế, API .NET, giao diện Next.js tới đưa app lên mạng.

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

Mã `devops` · Nhóm Lập trình · Trình độ trung cấp · 10 tuần · 28 mục · Từ Docker tới giám sát hệ thống chạy thật.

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

Mã `ai-engineer` · Nhóm Lập trình · Trình độ trung cấp · 9 tuần · 25 mục · Xây sản phẩm dùng mô hình ngôn ngữ có sẵn, từ Python tới đánh giá và vận hành.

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

## Tiếng Anh

Mã `english` · Nhóm Ngoại ngữ · Trình độ người mới · 6 tuần · 14 mục · Từ A1 tới C2 theo khung châu Âu (CEFR): chào hỏi, kể chuyện, rồi trình bày và viết đúng văn phong.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | A1 | Chào hỏi và giới thiệu bản thân · Một ngày của tôi · Gọi món và hỏi giá |
| 2 | A2 | Kể việc đã xảy ra · Hỏi và chỉ đường · So sánh và kế hoạch |
| 3 | B1 | Nêu ý kiến và lý do · Câu điều kiện |
| 4 | B2 | Đọc báo và rút ý chính · Suy đoán và tường thuật |
| 5 | C1 | Trình bày trôi chảy · Đọc tài liệu chuyên môn |
| 6 | C2 | Hàm ý và thành ngữ · Viết đúng văn phong |

## Tiếng Trung

Mã `chinese` · Nhóm Ngoại ngữ · Trình độ người mới · 8 tuần · 17 mục · Từ pinyin tới HSK 7–9: phát âm, giao tiếp, rồi đọc báo. Nội dung chưa có người giỏi tiếng Trung soát lại.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | Pinyin | Bốn thanh và thanh nhẹ · Thanh mẫu và vận mẫu |
| 2 | HSK 1 | Chào hỏi, tên và nước · Gọi món và hỏi giá · Ngày và giờ |
| 3 | HSK 2 | Việc đã xong với 了 · So sánh với 比 |
| 4 | HSK 3 | Câu với 把 · Bổ ngữ kết quả |
| 5 | HSK 4 | Nối hai vế câu · Đọc đoạn ngắn không pinyin |
| 6 | HSK 5 | Đọc báo và hư từ · Xem phim và bắt ý |
| 7 | HSK 6 | Liên kết đoạn văn · Văn phong trang trọng |
| 8 | HSK 7–9 | Thành ngữ bốn chữ · Dịch và nghiên cứu |

## Tiếng Nhật

Mã `japanese` · Nhóm Ngoại ngữ · Trình độ người mới · 6 tuần · 14 mục · Từ bảng chữ kana tới N1: tự giới thiệu, ngữ pháp, rồi đọc báo. Nội dung chưa có người giỏi tiếng Nhật soát lại.

| Tuần | Tên | Mục học |
|---|---|---|
| 1 | Kana | Hiragana cơ bản · Âm đục, âm ghép, âm ngắt · Katakana |
| 2 | N5 | Giới thiệu với は và です · Ăn uống với を và で · Nhờ vả với thể て |
| 3 | N4 | Cho và nhận · Điều kiện ～たら và ～ば |
| 4 | N3 | Câu bị động · Cố gắng và thay đổi |
| 5 | N2 | Đọc báo · Phủ định một phần |
| 6 | N1 | Mẫu câu trang trọng · Đọc văn chương |
