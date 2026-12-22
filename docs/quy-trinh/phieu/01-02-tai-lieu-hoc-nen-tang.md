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
(agy ghi khi code và tài liệu nguồn mâu thuẫn; không tự sửa code hay tài liệu đã duyệt)

1. **Mâu thuẫn ví dụ ở mục 4 ý 2 của phiếu với BR-29 và code thật (`EmailPolicy.cs:38-40`, `EmailDispatcher.cs:248-281`).** Phiếu gợi ý email đặt lại mật khẩu đi qua `Queued → Sending → lỗi mạng → Deferred → Sent`. Theo BR-29 (`docs/srs.md:79`) và code thật, `ResetPassword` không nằm trong `DeferrableKinds` nên không bao giờ sang `Deferred`: lỗi mạng đưa về `Queued` thử lại sau 1 và 5 phút; chỉ `NewDevice`, `TokenReuseAlert`, `DeletionScheduled` mới sang `Deferred` khi hết hạn mức ngày/tháng. Tài liệu 2 giữ đúng hành vi thật của code (`ResetPassword`: `Queued → Sending → lỗi mạng → Queued → Sending → Sent`) và thêm email `NewDevice` (`E3`) trong cùng mốc ngày để minh họa nhánh `Deferred → Sent`.
2. **Mâu thuẫn mô tả AAD của `email_outbox.content_sealed` giữa `docs/erd.dbml:453` với `docs/adr/0008-giu-noi-dung-email-khi-gui-lai.md:20` và `EmailContentSealer.cs:10,97-104`.** Dòng 453 của `docs/erd.dbml` còn ghi `AAD = id dòng`, trong khi `ADR-0008:20` và code (từ commit `3bfaa55`) dùng 17 byte gồm `byte phiên bản (0x01) + id dòng` (theo thứ tự byte của .NET `Guid.TryWriteBytes`). Cần đồng bộ chú thích dòng 453 trong `docs/erd.dbml` ở PR riêng.
3. **Chênh lệch schema ERD 0.11 với migration hiện tại (`docs/erd.dbml:292-295,342-345` với `InitialSchema.cs:370-427`, `Note.cs`, `ErrorLog.cs`).** ERD 0.11 (21/12/2026) đã thêm 4 cột hoàn tác/xóa lô (`deleted_batch_id`, `unlinked_batch_id`, `prev_item_id`, `unlinked_at`) cho `error_logs` và `notes`, còn `InitialSchema.cs` tạo ngày 20/12/2026 chưa có 4 cột này (chờ migration khi làm module Notes/ErrorLogs).
4. **Chênh lệch câu chữ biên hạn mức tháng giữa `docs/srs.md:79` với `ADR-0007:31`, `EmailPolicy.cs:18` và `EmailQuota.cs:42`.** `docs/srs.md:79` viết "còn dưới 100 email của tháng" (`< 100`, tức đã gửi ≥ 2.901), còn `ADR-0007:31` ("chừa 100 email cuối tháng"), `EmailPolicy.cs:18` và `EmailQuota.cs:42` (`sentMonth + sending >= 2900`) chặn từ lúc còn ≤ 100 email. Cần thống nhất câu chữ giữa SRS và code (và xem xét bổ sung test biên đúng `2.899`/`2.900`).

## 10. Kết quả review
Claude ghi sau khi agy làm xong: mỗi phát hiện kèm mức độ, chỗ sai, đã sửa hay chưa, và kết quả chạy lại các lệnh kiểm ở mục 7.

### Báo cáo của agy
- **File đã tạo / sửa (đúng 4 file trong mục 5):**
  - Tạo `docs/ky-thuat/01-nen-tang-http-va-db.md` (mục 0–9 theo mẫu `_mau.md`, ví dụ xuyên suốt lúc `09:00:00`–`09:00:46` cho `POST /api/notes` của `user-loc`).
  - Tạo `docs/ky-thuat/02-gui-email-qua-outbox.md` (mục 0–9 theo mẫu `_mau.md`, ví dụ xuyên suốt ngày `20/12/2026` lúc `10:00:00`–`10:06:00` UTC cho `ResetPassword` `E1`, cảnh báo `E2` và thông báo `E3`).
  - Sửa `docs/ky-thuat/README.md` (tách dòng 1 bảng chức năng thành dòng 1 và 2, đánh lại thứ tự 0–7, giữ `#12, #13 (repo cũ)` và `#14 (repo cũ)` khớp tiêu đề commit `2ad4a63`, `c7d1d20`, `d460f2a`).
  - Sửa `docs/quy-trinh/phieu/01-02-tai-lieu-hoc-nen-tang.md` (bổ sung mục 9 và báo cáo này ở mục 10).
- **Không làm:** không commit, không push, không đổi nhánh, không sửa code/test/SRS/ERD/ADR hay file ngoài mục 5.
- **Kết quả chạy thật các lệnh kiểm mục 7** (`PYTHONIOENCODING=utf-8`, chạy sau lần sửa cuối):
  - `python scripts/kiem-tai-lieu.py` → `Kết quả kiểm tài liệu: 0 lỗi` (exit 0)
  - `python scripts/doi-chieu-kien-truc.py` → `Kết quả đối chiếu: 0 lỗi` (exit 0)
  - `python scripts/kiem-trich-dan.py docs/ky-thuat/01-nen-tang-http-va-db.md docs/ky-thuat/02-gui-email-qua-outbox.md` → `Kết quả kiểm trích dẫn: 79 trích dẫn, 0 lỗi` (exit 0)
  - `python scripts/kiem-trich-dan.py` → `Kết quả kiểm trích dẫn: 331 trích dẫn, 0 lỗi` (exit 0; chạy trước lần sửa câu chữ ở mục 4/8 không đổi số dòng hay trích dẫn)
  - `python ~/.claude/skills/viet-tai-lieu/kiem-van-ban.py docs/ky-thuat/01-nen-tang-http-va-db.md docs/ky-thuat/02-gui-email-qua-outbox.md` →
    - `docs/ky-thuat/01-nen-tang-http-va-db.md: 0 lỗi, 2 cảnh báo` (`dòng 155`: `ASP` và `NET` trong tên riêng `ASP.NET Core`, là tên nền tảng phổ thông nên giữ nguyên).
    - `docs/ky-thuat/02-gui-email-qua-outbox.md: 0 lỗi, 1 cảnh báo` (`dòng 182`: `NET` trong tên riêng `.NET`, là tên nền tảng phổ thông nên giữ nguyên).
- **Chưa chạy lại riêng:** `kiem-trich-dan.py` không tham số sau lần sửa 2 dòng cuối ở mục 8/bảng (các sửa đó chỉ đổi câu chữ, không đổi trích dẫn). Nên chạy lại khi review nếu cần log mới nhất.

### Claude review (22/12/2026)
Đã kiểm: 4 mâu thuẫn ở mục 9 đối chiếu với code và tài liệu nguồn, cả 4 đúng; ví dụ xuyên suốt của hai tài liệu khớp hằng số trong code (giữ việc 2 phút, gửi lại sau 1 phút, hạn link 30 phút, 70/100 email mỗi ngày, 60 request/phút cửa sổ cố định).

| # | Mức | Phát hiện | Xử lý |
|---|---|---|---|
| 1 | Phiếu sai | Mục 4 ý 2 của phiếu cho email đặt lại đi qua `Deferred`; BR-29 và `EmailPolicy.DeferrableKinds` chỉ cho 3 loại email không có link. Lỗi của người viết phiếu (Claude), agy làm đúng theo code. | Giữ tài liệu như agy viết |
| 2 | P3 | Tài liệu 01 dùng `POST /api/notes` chưa có trong code. | Claude thêm một câu nói rõ |
| 3 | Hỏi Lộc | Mục 9 câu 2–4: ERD ghi AAD chưa chính xác; 3 cột hoàn tác gỡ liên kết có trong ERD mà migration chưa có; SRS "dưới 100" lệch code "100 trở xuống". Cả ba là sửa SRS/ERD hoặc schema, Lộc quyết. | Chờ Lộc |
