# AGENTS.md — LearnOps

Mọi AI coding agent (Antigravity, Codex, Claude hoặc agent khác) làm việc trên repo `LearnOps` đều đọc và tuân thủ **[`CLAUDE.md`](CLAUDE.md)** làm nguồn quy tắc duy nhất của dự án.

- Mặc định ở chế độ **`ANALYZE_ONLY`**; không sửa file khi chưa có **`IMPLEMENT_APPROVED`** (hoặc sau cổng **G-PLAN**), và không chạy lệnh Git ghi/push khi chưa có **`GIT_APPROVED`** (cổng **G-SHIP**).
- Mọi nhận định phải ghi nhãn bằng chứng (`FACT`, `INFERENCE`, `PROPOSAL`, `NOT VERIFIED`, `NOT RUN`), kiểm đúng `file:line` trước khi báo cáo, và giữ nguyên bất biến kiến trúc/nghiệp vụ trong [`CLAUDE.md`](CLAUDE.md).

## Tài liệu học cho mỗi chức năng (bắt buộc)

Lộc đang học qua dự án này. Mỗi phiếu việc phải kèm `docs/ky-thuat/<NN>-<ten>.md` viết theo [mẫu](docs/ky-thuat/_mau.md): nghiệp vụ trước (có ví dụ cụ thể), luồng đi từng bước, code đã viết gì, kỹ thuật kèm bảng "cách khác và vì sao không chọn" và "có tối ưu hơn được không", lỗi đã gặp và đã sửa. Toàn cảnh dự án và từ điển thuật ngữ: [docs/ky-thuat/README.md](docs/ky-thuat/README.md) (cập nhật bảng chức năng khi xong phiếu). Thiếu tài liệu là phiếu chưa xong.

## Nhật ký sửa lỗi (đọc trước khi code, thêm dòng sau mỗi lần sửa)

Mọi lỗi thật tìm thấy khi review, thử ngược, chạy CI hoặc do môi trường: thêm một dòng vào bảng dưới **và** vào mục 6 của tài liệu kỹ thuật của phiếu. Cột "Cách phòng" là quy tắc mọi agent phải áp dụng từ đó về sau.

| Ngày | Phiếu | Lỗi | Nguyên nhân | Cách sửa | Cách phòng |
|---|---|---|---|---|---|
| 21/12/2026 | 4a | Restore báo lỗ hổng mức cao sau khi thêm JwtBearer | Gói gián tiếp `Microsoft.Bcl.Cryptography` 10.0.2 dính GHSA-jhxf-6qff-p2jg | Ghim bản vá 10.0.16 qua `CentralPackageTransitivePinningEnabled` | Sau khi thêm gói luôn chạy `dotnet list package --vulnerable --include-transitive` |
| 21/12/2026 | 4a | Làm mới token và đăng xuất chạy cùng lúc để sót refresh token mới còn dùng được | Nhánh làm mới không khóa `sessions` khi chưa tới mốc ghi `last_seen_at` | Khóa `sessions` bằng `FOR NO KEY UPDATE` ngay đầu transaction | Mọi nhánh ghi cùng cặp bảng phải khóa cùng thứ tự; test tranh chấp dựng tất định (interceptor + `pg_stat_activity`), không dùng sleep |
| 21/12/2026 | 4b | Đăng nhập bằng mật khẩu cũ lúc đang đổi mật khẩu có thể ghi đè hash mới | Rehash `UPDATE` chỉ lọc theo id | Thêm điều kiện hash trong DB vẫn là hash vừa đọc (CAS) | Mọi `UPDATE` dựa trên giá trị đã đọc phải có điều kiện giá trị đó chưa đổi |
| 21/12/2026 | 4b | Mất kết nối giữa lúc đọc phản hồi Turnstile làm API trả 500 (chặn người dùng) thay vì cho qua | .NET 8+ ném `HttpIOException` (con của `IOException`), không phải `HttpRequestException` | Bắt thêm `IOException` | Gọi dịch vụ ngoài kiểu fail open: bắt cả `IOException`, timeout, JSON hỏng; có test cho từng loại |
| 21/12/2026 | 4b | Cloudflare trả `success: false` kèm `internal-error` bị coi là bot | Chỉ đọc `success`, bỏ qua `error-codes` | Phân loại `error-codes`: lỗi phía Cloudflare hoặc secret sai thì cho qua (secret sai ghi log Error) | Đọc tài liệu mã lỗi của dịch vụ ngoài, không suy từ một cờ |
| 21/12/2026 | 4b | IPv6 có `%scope` từ BFF có thể làm lỗi ghi cột `inet` | `IPAddress.TryParse` giữ `ScopeId` | Bỏ `ScopeId` trong `InternalKeyMiddleware` | Chuẩn hóa dữ liệu đầu vào ở biên (middleware), không ở từng chỗ dùng |
| 21/12/2026 | 4b | Test vẫn xanh dù đổi thời gian khóa 15 phút thành 1 phút | Test kiểm `retryAfterSeconds` trong khoảng 1..900 thay vì đúng 900; thiếu mốc 14 phút 59 giây | Kiểm đúng 900 và mốc ngay trước khi hết khóa | Con số nghiệp vụ phải kiểm bằng giá trị chính xác và hai mốc biên; thử ngược bằng cách đổi con số |
| 21/12/2026 | 4b | Test của class dùng chung host đỏ khi đổi thứ tự chạy | Trạng thái giả (Turnstile, đồng hồ, hasher) dùng chung giữa các test không được đặt lại | Đặt lại trạng thái ở đầu mỗi test | Fixture dùng chung phải đặt lại trạng thái trong constructor của test |
| 21/12/2026 | 4b | Chạy đủ bộ test thì 2/3 lần đỏ `53300` (hết kết nối Postgres) | Mỗi test email tạo DB riêng, pool kết nối của DB đó không được đóng | `DatabaseFixture.ReleasePool` sau mỗi test dùng DB riêng | Tạo DB hoặc pool riêng trong test thì phải đóng khi xong; chạy `dotnet test` đủ 2–3 lần liền trước khi báo xanh |
| 21/12/2026 | 4b | Trích dẫn `file:dòng` trong tài liệu kỹ thuật lệch 1 dòng | Viết tài liệu trước rồi sửa code làm dời dòng | Kiểm lại toàn bộ trích dẫn bằng script sau lần sửa cuối | Chạy kiểm trích dẫn sau khi code đã chốt |
| 21/12/2026 | 4b | Tiêu đề lỗi trong code lệch spec ở 4 mã | `ErrorTexts.resx` viết từ phiếu nền tảng, không đối chiếu spec | Một mã một tiêu đề, code theo spec; `kiem-api.py` kiểm trong CI | Thêm mã lỗi mới thì lấy đúng `title` trong spec; CI sẽ đỏ nếu lệch |
| 21/12/2026 | 4b | User-Agent chứa byte `\0` làm đăng nhập trả 500 | PostgreSQL từ chối ký tự NUL trong cột chữ (lỗi 22021) | `SessionService.NormalizeUserAgent` bỏ `\0` trước khi cắt độ dài | Chuỗi từ client ghi vào DB phải lọc `\0`; thêm test với ký tự điều khiển |
| 21/12/2026 | 4b | Tạo phiên lỗi nhưng bộ đếm sai đã bị xóa (kẻ dò mật khẩu được thêm lượt) | Xóa bộ đếm chạy trước và ngoài transaction tạo phiên | Bọc tạo phiên + xóa bộ đếm trong cùng transaction, xóa sau khi tạo phiên | Các bước phải cùng thành công hoặc cùng hủy thì để chung transaction; test bằng interceptor cố ý làm lỗi bước sau |
| 21/12/2026 | 4b | `kiem-api.py` im lặng bỏ qua khi thiếu `ErrorTexts.resx`, không so khóa vi/en, không so `code`/`status` với bảng mã | Script kiểm viết chỉ cho trường hợp vui | Báo lỗi khi thiếu file; so khóa vi/en; đối chiếu `ApiError.cs` và mẫu JSON với `docs/api/README.md` | Script kiểm phải đỏ khi đầu vào thiếu, không được im lặng xanh; thử ngược cả script |
| 21/12/2026 | 4b | Đúng giây hết khóa (`locked_until == now`) chưa có test; đổi `>` thành `>=` vẫn xanh dù file có 100% dòng và nhánh | Test chỉ kiểm 14:59 và 15:01, bỏ mốc 15:00 | Stryker (mutant còn sống ở `LoginLockoutService.cs`) | Thêm test `Dung_giay_het_khoa_15_phut_thi_mo_khoa` | Mốc thời gian luôn kiểm t−1s, t, t+1s; chạy Stryker trên file nghiệp vụ chính của phiếu |
| 21/12/2026 | Quy trình | Có thay đổi code chưa commit trong worktree mà Claude không biết nguồn | Lộc chạy agy review trực tiếp trong worktree, agy vừa review vừa sửa | Claude soát diff, chạy test và thử ngược rồi mới giữ, commit riêng | Trước khi giao việc hoặc commit, chạy `git status` và đối chiếu với lượt giao gần nhất; một worktree chỉ một agent |
| 21/12/2026 | Môi trường | Docker Desktop không khởi động ("missing shared directory") | Xóa worktree đang nằm trong danh sách chia sẻ của Docker | Bỏ đường dẫn khỏi `%APPDATA%\Docker\settings-store.json` | Trước khi xóa thư mục, kiểm danh sách `FilesharingDirectories` |
| 21/12/2026 | Môi trường | Test 122/122 đỏ dù code đúng | Docker Desktop đã tắt khi agy chạy test | Bật Docker rồi chạy lại | Kiểm `docker version` trước khi chạy test; đỏ toàn bộ thì nghi môi trường trước |
| 21/12/2026 | Môi trường | Script Python kiểm tài liệu chết khi in tiếng Việt | Console Windows dùng cp1252 | Chạy với `PYTHONIOENCODING=utf-8` | Luôn đặt biến này khi chạy script Python của repo trên Windows |
