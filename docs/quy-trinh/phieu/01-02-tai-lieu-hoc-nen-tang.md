# Phiếu 01–02 – Tài liệu học phần nền tảng

Nhánh: `docs/foundation-learner` · Worktree: `F:/learnops/.worktrees/docs-foundation-learner` · Người làm: agy · Người review: Claude · Trạng thái: Chờ làm

## 1. Mục tiêu
Bản đồ học (`docs/ky-thuat/README.md`, dòng 1) còn thiếu tài liệu cho phần nền tảng mà mọi API đều dựa vào. Phiếu này viết hai tài liệu học theo `docs/ky-thuat/_mau.md`, mỗi cụm một tài liệu, để người đọc hiểu nền tảng trước khi đọc 04a–04e. Phiếu chỉ viết tài liệu, không sửa code.

## 2. Nguồn bắt buộc đọc
- Mẫu và văn phong: `docs/ky-thuat/_mau.md`, `docs/ky-thuat/04d-dat-lai-mat-khau.md` (bản đã viết lại theo skill `viet-tai-lieu`, dùng làm chuẩn), skill `~/.claude/skills/viet-tai-lieu/SKILL.md`.
- SRS: BR-40 (giới hạn ghi), NFR log, mục lỗi chung. API: mục "Lỗi chung của mọi API" trong `docs/api/README.md`.
- ADR: 0001 (tách module), 0002 (PostgreSQL), 0004 (IP thật), 0008 (giữ nội dung email khi gửi lại). STRIDE: `docs/bao-mat/stride-dang-nhap.md` (I5 log lộ token).
- ERD: bảng `email_outbox` trong `docs/erd.dbml` (hạn mức email đếm trên chính bảng này, không có bảng riêng: kiểm trong `EmailQuota.cs`).

## 3. Phạm vi
**Tài liệu 1 – `docs/ky-thuat/01-nen-tang-http-va-db.md`:**
- Khuôn lỗi: `Common/Errors/` (ApiError, ApiProblemWriter, ErrorTexts vi/en).
- Lớp HTTP: `Common/Http/` (ClientIp, InternalKeyMiddleware, RequestLogMiddleware, WriteRateLimit), `Common/Logging/SafeJsonFormatter.cs`.
- Cơ sở dữ liệu: `Data/` (DbContext, cấu hình, migration `InitialSchema`), `db/roles.sql` (user DB quyền hạn chế), ranh giới module (`ModuleBoundaryTests`).
- Test đọc kèm: `ErrorResponseTests`, `ClientIpTests`, `InternalKeyTests`, `RequestLogTests`, `WriteRateLimitTests`, `DatabaseSchemaTests`, `DatabaseRoleTests`, `ModuleBoundaryTests`, `EnvFileTests`, `HealthEndpointTests`.

**Tài liệu 2 – `docs/ky-thuat/02-gui-email-qua-outbox.md`:**
- `Modules/Platform/Email/` (outbox, worker, dispatcher, sealer, quota, renderer, hai sender), `Modules/Platform/Contracts/`, migration `EmailOutboxContentSealed`.
- Kèm hai dịch vụ ngoài dùng chung: `Passwords/HibpPasswordChecker.cs`, `Turnstile/TurnstileVerifier.cs` (fail open/fail closed và vì sao).
- Test đọc kèm: `EmailDispatcherTests`, `EmailEndToEndTests`, `EmailContentSealerTests`, `EmailSenderTests`, `HibpPasswordCheckerTests`, `TurnstileVerifierTests`.

**Không làm:** sửa code hoặc test; sửa SRS/ERD/ADR. Thấy code mâu thuẫn tài liệu thì ghi vào mục 9, không tự sửa.

## 4. Quyết định đã chốt
1. Hai tài liệu, không gộp một: hai cụm độc lập, gộp lại vượt xa độ dài đọc được một lần.
2. Mỗi tài liệu có **một ví dụ xuyên suốt có giờ và số**, nhất quán từ đầu đến cuối. Tài liệu 1: một request `POST` đi qua IP → khóa nội bộ → giới hạn ghi → lỗi → log. Tài liệu 2: một email đặt lại mật khẩu đi qua Queued → Sending → lỗi mạng → Deferred → Sent, kể cả lần gửi lại dùng nội dung đã niêm phong.
3. Mục 6 (lỗi đã sửa): lấy từ `python scripts/nhat-ky-sua-loi.py` (nếu PR #9 đã merge) hoặc bảng nhật ký trong `AGENTS.md`, cùng lịch sử git của các file trên (`git log --oneline -- <file>`). Ghi rõ mỗi lỗi có nguồn là commit nào; không bịa lỗi.
4. Mọi trích dẫn code dạng `Tên.cs:dòng` phải đúng với code hiện tại; `kiem-trich-dan.py` 0 lỗi.
5. Cập nhật bảng chức năng `docs/ky-thuat/README.md`: tách dòng 1 thành hai dòng trỏ tới hai tài liệu, cột PR giữ "#12, #13, #14 (repo cũ)" theo đúng phần mỗi PR làm (#12 lỗi, khóa nội bộ, giới hạn ghi; #13 DB, migration, user quyền hạn chế; #14 outbox email). Kiểm lại bằng tiêu đề commit trong `git log`.

## 5. File được sửa / tạo
- Tạo `docs/ky-thuat/01-nen-tang-http-va-db.md`, `docs/ky-thuat/02-gui-email-qua-outbox.md`.
- Sửa `docs/ky-thuat/README.md` (bảng chức năng, thứ tự đọc nếu cần).
- Sửa phiếu này: mục 9, mục 10.

## 6. Kiểm nội dung phải có
| Tài liệu | Phải trả lời được |
|---|---|
| 1 | Vì sao mọi lỗi cùng một khuôn `title/status/code/traceId`, tiêu đề lấy ở đâu, đổi ngôn ngữ thế nào |
| 1 | IP thật lấy từ đâu khi có Render và BFF đứng trước, vì sao chuẩn hóa IPv4-mapped (ADR-0004) |
| 1 | Khóa nội bộ chặn gì, so sánh khóa thế nào để không lộ qua thời gian phản hồi |
| 1 | Giới hạn ghi 60 lần/phút đếm theo gì, vì sao để trong RAM được (một bản API) |
| 1 | Log ghi gì, giấu gì (token trong đường dẫn, email, IP đầy đủ), vì sao (STRIDE I5) |
| 1 | Ba user DB runtime khác nhau ở quyền nào, test nào chứng minh |
| 2 | Vì sao gửi email qua outbox thay vì gửi thẳng trong request |
| 2 | Sáu trạng thái và ai chuyển trạng thái nào; giữ việc (claim) và mất quyền giữ việc |
| 2 | Niêm phong nội dung (ADR-0008): giải quyết lỗi gửi lại nào |
| 2 | Hạn mức email theo ngày chia phần đăng ký và đặt lại thế nào |
| 2 | HIBP fail open, Turnstile fail closed hay open, vì sao khác nhau |

## 7. Lệnh kiểm (tất cả phải qua)
```bash
PYTHONIOENCODING=utf-8 python scripts/kiem-tai-lieu.py
PYTHONIOENCODING=utf-8 python scripts/doi-chieu-kien-truc.py
PYTHONIOENCODING=utf-8 python scripts/kiem-trich-dan.py docs/ky-thuat/01-nen-tang-http-va-db.md docs/ky-thuat/02-gui-email-qua-outbox.md
PYTHONIOENCODING=utf-8 python scripts/kiem-trich-dan.py           # toàn bộ, 0 lỗi
python ~/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/01-nen-tang-http-va-db.md docs/ky-thuat/02-gui-email-qua-outbox.md
```

## 8. Tiêu chí xong
- Hai tài liệu đủ mục 0–9 của mẫu; mỗi câu ở bảng mục 6 có câu trả lời kèm trích dẫn code.
- Ví dụ xuyên suốt không mâu thuẫn (giờ, trạng thái, số lần khớp nhau ở mọi mục).
- `kiem-van-ban.py` 0 lỗi; cảnh báo còn lại có lý do.
- Lệnh mục 7 qua; không sửa file ngoài mục 5.

## 9. Câu hỏi
(agy ghi khi code và tài liệu nguồn mâu thuẫn)

## 10. Kết quả review
Claude ghi sau khi agy làm xong: mỗi phát hiện kèm mức độ, chỗ sai, đã sửa hay chưa, và kết quả chạy lại các lệnh kiểm ở mục 7.
