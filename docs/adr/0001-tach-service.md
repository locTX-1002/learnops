# ADR-0001: Tách 3 service (Next.js BFF, API .NET, AI service Python)

Ngày: 17/12/2026 · Trạng thái: **Đã chấp nhận** (Lộc, vòng 11, 17/12/2026) · Liên quan: SRS 2.1, 2.4; [C4](../kien-truc/c4.md)

## Bối cảnh
- SRS 2.4 đã chốt 3 công nghệ: Next.js (TypeScript), ASP.NET Core .NET 10, FastAPI (Python). Mục tiêu dự án là học fullstack + DevOps + AI, làm như dự án thật.
- Tải rất nhỏ (< 1 request/giây lúc cao điểm, xem C4 mục 1), một người làm ~10 giờ/tuần, ngân sách 0.
- Tách service vì tải thì chưa có lý do. Lý do thật là công nghệ khác nhau: hệ sinh thái AI (SDK LLM, eval, RAG sau này) mạnh nhất ở Python; BFF cần chạy cùng Next.js.

## Phương án
1. **Monolith .NET** (Razor/Blazor + gọi LLM bằng C#): ít thứ phải deploy nhất. Nhưng không học được Next.js, Python AI, và trái ràng buộc công nghệ đã chốt.
2. **3 service: Next.js BFF + API .NET (modular monolith) + AI service FastAPI** (chọn).
3. **Microservice theo nghiệp vụ** (auth, lộ trình, ghi chú... mỗi cái một service): quá tay cho tải này, thêm giao dịch phân tán, gấp nhiều lần việc vận hành.

## Quyết định
Chọn phương án 2:
- **Next.js** = giao diện + BFF. Không có nghiệp vụ, không truy cập dữ liệu nghiệp vụ; chỉ đọc/ghi schema `bff` (token của BFF) bằng user DB riêng (ADR-0003, sửa đổi vòng 13).
- **API .NET** = modular monolith: một project, chia module theo nghiệp vụ (Tài khoản, Lộ trình, Nhật ký lỗi, Ghi chú, AI, Hệ thống). Module gọi nhau qua interface trong cùng tiến trình. Chỉ API truy cập schema `public` (dữ liệu nghiệp vụ) và kho file.
- **AI service FastAPI** = không trạng thái, không truy cập DB. Nhận nội dung + tham số, trả câu hỏi đúng schema. Có interface `LlmProvider` để đổi nhà cung cấp.
- **Job nền** = lệnh console dùng chung code với API, chạy bằng GitHub Actions mỗi giờ (vòng 15 đổi từ Container Apps Job 15 phút/lần khi chọn Render, xem ADR-0006) (dọn quá hạn, xóa tài khoản quá hạn, đánh dấu email hết hạn, gửi email cảnh báo cho Lộc). Không chạy trong API vì API ngủ khi không có request. Email người dùng do worker trong tiến trình API gửi ngay sau commit và thử lại theo lịch ghi trong outbox; job chỉ gửi email thông báo không chứa link hay mã đã đến hạn (kể cả email bị dời sang ngày mới khi API ngủ), không gửi email có token (ADR-0006).
- Giao tiếp: HTTPS + JSON, mang correlation ID (NFR-07). API ↔ AI service xác thực bằng khóa nội bộ trong secret.

## Hệ quả
- Tốt: học đủ 3 ngôn ngữ đúng chỗ mạnh của từng cái; AI service đổi model/prompt mà không deploy lại API; nghiệp vụ và dữ liệu nằm một chỗ nên dễ đảm bảo chống IDOR.
- Xấu: 3 thứ phải build, deploy, giám sát; mỗi request đi qua 2 lần gọi mạng (BFF → API); thêm một ranh giới phải bảo vệ (API ↔ AI); log phải xuyên 3 tầng mới debug được; mỗi service có thể ngủ riêng nên request đầu chậm cộng dồn.
- Đợt 1 chưa có AI service: chỉ deploy 2 service.

## Khi nào xem lại
- Cần chạy từ 2 bản API (đợt 1 cấu hình tối đa 1 bản vì bộ đếm giới hạn tần suất nằm trong RAM, BR-47): chuyển bộ đếm sang Postgres trước khi tăng số bản.
- Một module của API cần scale khác hẳn phần còn lại (đo được), hoặc có người thứ hai làm riêng module đó → cân nhắc tách module.
- Thời gian khởi động lạnh cộng dồn của 3 service vượt 90 giây (NFR-01, Render ngủ sau 15 phút; AI service thêm ở đợt 2) → gộp hoặc giữ một service luôn chạy.
