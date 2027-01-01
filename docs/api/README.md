# API design – LearnOps đợt 1

Bản 0.13 · 29/12/2026 · Dựa trên SRS v1.30, ERD 0.21, ADR-0003, ADR-0004 · Trạng thái: 12 API xác thực Lộc đã duyệt từ bản 0.4 (20/12/2026, qua bản tóm tắt), vòng 20 không đổi nội dung nhóm này; 6 API tài khoản và lộ trình cơ bản (#13, 14, 16–19) Lộc duyệt 25/12/2026; 10 API tuần, mục học và ghi chú (#21, 22, 25–27, 36–40) Lộc duyệt 25/12/2026, đã sửa theo vòng 24; 18 API còn lại là **nháp**, đã soát vòng 20 (hai lượt review: khóa dòng, thứ tự 404/409, tự lưu gửi lại, tag, hoàn tác gắn lại liên kết) và đã sửa theo 12 câu Lộc chốt ở vòng 25 (26/12/2026), chờ Lộc review nội dung. Vòng 27 thêm `displayName` vào 5 API đã duyệt (hoàn tất đăng ký, đăng nhập, đặt lại mật khẩu, thông tin tài khoản, đổi cài đặt), Lộc duyệt 26/12/2026. Vòng 32 thêm 6 API bài tập về nhà (#47–52), chờ Lộc review.

Mỗi API là một file, theo đúng template của Lộc: Overview · API Specification · Request sample · Response sample · Validation · Activity Diagram · Sequence Diagram.

## Quy ước chung

- **Ai gọi API:** chỉ BFF (Next.js). Trình duyệt không gọi thẳng API (ADR-0003). Mọi request mang header `X-LearnOps-Internal-Key` và `X-LearnOps-Client-IP` (ADR-0004); request đã đăng nhập mang thêm `Authorization: Bearer <access token>`.
- **Đường dẫn gốc:** `/api`. JSON, tên trường `camelCase`, thời gian ISO 8601 UTC (BR-44), id là UUID.
- **Thành công:** trả thẳng dữ liệu, không bọc thêm lớp `result/isSuccess`.
- **Lỗi:** Problem Details (RFC 9457), `Content-Type: application/problem+json`:

```json
{
  "title": "Sai email hoặc mật khẩu",
  "status": 401,
  "code": "invalid_credentials",
  "detail": "Email hoặc mật khẩu không đúng.",
  "traceId": "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
}
```

- **Danh sách dài** (ghi chú, bản ghi lỗi, thùng rác): phân trang theo con trỏ, `?limit=20&cursor=...`, trả `nextCursor` (`null` là hết). Không dùng số trang vì thêm/xóa trong lúc cuộn sẽ làm trùng hoặc sót dòng.
- **Chống ghi đè:** bản ghi sửa được trả `version`; request sửa gửi lại `version` đang giữ, lệch thì 409 (BR-23, BR-42). Thao tác đổi cấu trúc lộ trình gửi `structureVersion`.

- **Thiếu `version` hoặc `structureVersion`, hay gửi số âm:** 400 `validation_failed`, không ngầm hiểu là 0.
- **Chữ gửi lên:** tên, tiêu đề, link và từ khóa được cắt khoảng trắng hai đầu và bỏ ký tự NUL (`\u0000`) trước khi kiểm độ dài; trường tùy chọn còn rỗng thì lưu `null`. Nội dung markdown giữ nguyên, có ký tự NUL thì trả 400 vì PostgreSQL không lưu được.
- **Lưu mà không đổi gì** (tuần, mục, ghi chú, bản ghi lỗi; chuyển mục hoặc tuần về đúng chỗ đang đứng): giá trị gửi lên sau chuẩn hóa giống hệt bản đang lưu thì trả 200 với `version` hiện tại, kể cả khi `version` (hoặc `structureVersion`) gửi lên đã cũ. Không ghi DB, không ghi nhật ký, không đổi `updated_at` (BR-23).
- **Nhật ký xóa, khôi phục:** `activity_logs.after` của mọi loại dữ liệu theo một mẫu, không chứa nội dung:
  - xóa: `action = deleted`, `{ "batchId": "..." }`; xóa tuần thêm `"structureVersion": 6` (số sau khi xóa);
  - hoàn tác: `action = restored`, `{ "batchId": "...", "via": "undo" }`;
  - khôi phục từ Thùng rác: `action = restored`, `{ "batchId": "...", "via": "trash" }`;
  - job xóa cứng vì quá 30 ngày: `action = purged`, `{ "via": "job" }`; người dùng bấm "Xóa vĩnh viễn" thì `after` trống.
- **Sửa bên trong lộ trình** (thêm tuần, đổi tên tuần, thêm mục, sửa mục): mỗi lần sửa là một transaction gồm dữ liệu, `roadmaps.updated_at` (BR-21) và nhật ký. Khóa dòng lộ trình trước (`FOR NO KEY UPDATE`, hoặc bằng chính câu UPDATE lộ trình), rồi mới tới tuần và mục (BR-23). Không khóa `FOR SHARE` rồi nâng khóa vì hai request cùng lúc sẽ kẹt chéo. Chỉ thêm tuần mới tăng `structureVersion`.

`code` là mã cố định cho BFF xử lý; `title`/`detail` theo ngôn ngữ của người dùng. Lỗi theo trường thêm `errors: { "email": ["..."] }`.

## Bảng mã phản hồi

| Mã | `code` | Khi nào |
|---|---|---|
| 200 | | Đọc, sửa thành công, có dữ liệu trả về |
| 201 | | Tạo mới (kèm header `Location`) |
| 202 | | Yêu cầu gửi email (đăng ký, quên mật khẩu): luôn trả như nhau, không lộ email có tồn tại |
| 204 | | Thành công, không có dữ liệu (đăng xuất, đổi cài đặt) |
| 400 | `validation_failed` | Thiếu trường, sai dạng, quá dài, link không phải http/https |
| 400 | `password_pwned` | Mật khẩu nằm trong danh sách đã lộ (BR-03) |
| 400 | `invalid_code` | Mã 6 số sai, kèm số lần còn lại |
| 401 | `unauthenticated` | Thiếu/hết hạn access token, phiên đã thu hồi |
| 401 | `invalid_credentials` | Sai email hoặc mật khẩu |
| 401 | `internal_key_invalid` | Thiếu hoặc sai khóa nội bộ (request không đến từ BFF) |
| 403 | `turnstile_required` | Cần hoặc sai token chống bot (BR-46) |
| 403 | `reauth_required` | Thao tác nhạy cảm, lần xác thực gần nhất quá 10 phút |
| 403 | `signup_closed` | Đủ số tài khoản tối đa (BR-37), cùng một câu cho mọi email |
| 403 | `ai_consent_required` | Chưa đồng ý thông báo xử lý dữ liệu AI (FR-08) |
| 403 | `ai_disabled` | Đã tắt tính năng AI trong Cài đặt (FR-08) |
| 403 | `ai_region_blocked` | Khu vực EU, Thụy Sĩ hoặc Anh chưa hỗ trợ AI (BR-32) |
| 403 | `account_pending_deletion` | Tài khoản đang chờ xóa 7 ngày (FR-09) |
| 404 | `not_found` | Không có, đã ở thùng rác, hoặc **của người khác** (không lộ tồn tại) |
| 409 | `version_conflict` | Phiên bản gửi lên đã cũ (BR-23), kèm `currentVersion`; riêng tự lưu ghi chú kèm cả bản trên máy chủ (`server`) |
| 409 | `parent_in_trash` | Khôi phục tuần hoặc mục khi lộ trình chứa nó còn trong thùng rác |
| 409 | `week_required` | Khôi phục mục khi lộ trình không còn tuần nào |
| 409 | `week_locked` | Chuyển mục sang xong ở tuần chưa mở: tuần đứng trước còn bài tập chưa nộp (BR-51) |
| 409 | `homework_exists` | Thêm hoặc khôi phục bài tập khi tuần đã có bài tập khác |
| 409 | `undo_conflict` | Không hoàn tác được vì lộ trình hoặc tuần đã đổi sau khi xóa; dữ liệu vẫn ở thùng rác |
| 409 | `already_registered` | Link đăng ký khác của cùng email khi tài khoản đã được tạo (cả lúc kiểm link và lúc đặt mật khẩu) |
| 409 | `ai_generation_in_progress` | Ghi chú đang có một lần sinh câu hỏi AI chưa xong (FR-08) |
| 410 | `link_expired` | Link/mã hết hạn hoặc đã dùng |
| 410 | `undo_expired` | Hoàn tác quá 10 giây |
| 413 | `payload_too_large` | Nội dung ghi chú hoặc bản ghi lỗi vượt 200 KB (UTF-8) |
| 423 | `locked` | Đang khóa kiểm mật khẩu (đăng nhập, xác thực lại, đổi mật khẩu) hoặc khóa nhập mã, kèm `retryAfterSeconds` |
| 429 | `rate_limited` | Vượt giới hạn tần suất, kèm header `Retry-After` |
| 424 | `ai_unavailable` | Dịch vụ AI chưa cấu hình, lỗi hoặc quá thời gian (không trừ hạn mức, tránh nhầm với 502/503 API ngủ) |
| 429 | `email_quota_exhausted` | Hết hạn mức email toàn hệ thống (BR-29), kèm `Retry-After` |
| 429 | `ai_quota_exceeded` | Vượt hạn mức token AI trong ngày (BR-11) |
| 429 | `ai_paused` | AI tạm ngưng toàn hệ thống do nhà cung cấp trả 429 (FR-08), kèm `Retry-After` |
| 500 | `internal_error` | Lỗi không lường trước; chỉ trả `traceId`, không lộ chi tiết |

**Ở BFF (trình duyệt nhận):** 403 `origin_rejected` khi header `Origin` sai; 502/503 khi API đang được Render đánh thức hoặc quá giờ: trình duyệt coi như mất mạng, giữ nháp và thử lại (BR-43).

## Lỗi chung của mọi API

Mỗi file API chỉ liệt kê lỗi riêng của nó. Các lỗi dưới đây áp dụng cho mọi API, không lặp lại:

- 401 `internal_key_invalid` · 401 `unauthenticated` (API cần đăng nhập) · 429 `rate_limited` (60 lần/phút mỗi người dùng, NFR-02) · 500 `internal_error`.

```mermaid
sequenceDiagram
  autonumber
  participant B as Trình duyệt
  participant F as BFF
  participant A as API
  B->>F: Request
  F->>A: Gọi API + khóa nội bộ + access token
  alt Khóa nội bộ sai
    A-->>F: 401 internal_key_invalid
    F-->>B: 500, ghi log cảnh báo
  else Access token hết hạn
    A-->>F: 401 unauthenticated
    F->>F: Làm mới token (ADR-0003) rồi gọi lại 1 lần
    F-->>B: Kết quả lần gọi lại, hoặc về trang đăng nhập
  else Vượt 60 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: 429, báo thử lại sau N giây
  else API đang ngủ hoặc quá giờ
    F-->>B: 503, trình duyệt giữ nháp và thử lại
  else Lỗi máy chủ
    A-->>F: 500 + traceId
    F-->>B: 500, báo lỗi kèm mã tra cứu
  end
```

## Danh sách API đợt 1

Trạng thái: **Mẫu, đã duyệt** = Lộc duyệt định dạng 18/12; **Đã duyệt** = Lộc duyệt nội dung (#1–12 ngày 20/12, #13, 14, 16–19, 21, 22, 25–27, 36–40 ngày 25/12); **Đã viết** = viết theo đúng định dạng mẫu, chờ Lộc review nội dung.

Bảng chia theo chức năng, trùng với nhóm khai báo trong code (`ApiGroup.cs`). Số thứ tự giữ nguyên từ bản đầu để các tài liệu khác trích dẫn không bị lệch.

### Đăng nhập và phiên

Vào, giữ và kết thúc phiên.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 5 | `POST /api/auth/login` | `Login` | [Đăng nhập](xac-thuc/dang-nhap.md) | Mẫu, đã duyệt |
| 6 | `POST /api/auth/refresh` | `RefreshSession` | [Làm mới token, xoay vòng refresh token](xac-thuc/lam-moi-token.md) | Đã duyệt |
| 7 | `POST /api/auth/logout` | `Logout` | [Thu hồi phiên hiện tại](xac-thuc/dang-xuat.md) | Đã duyệt |
| 12 | `POST /api/auth/reauthenticate` | `Reauthenticate` | [Xác thực lại trước thao tác nhạy cảm](xac-thuc/xac-thuc-lai.md) | Đã duyệt |

### Đăng ký

Tạo tài khoản mới bằng link hoặc mã 6 số.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 1 | `POST /api/auth/signup` | `RequestSignup` | [Nhập email đăng ký, gửi link + mã (kể cả gửi lại)](xac-thuc/dang-ky.md) | Đã duyệt |
| 2 | `GET /api/auth/signup/links/{token}` | `CheckSignupLink` | [Kiểm link còn hạn, không tiêu thụ](xac-thuc/kiem-link-dang-ky.md) | Đã duyệt |
| 3 | `POST /api/auth/signup/verify-code` | `VerifySignupCode` | [Kiểm mã 6 số, trả vé đặt mật khẩu](xac-thuc/nhap-ma-dang-ky.md) | Đã duyệt |
| 4 | `POST /api/auth/signup/complete` | `CompleteSignup` | [Đặt mật khẩu, tạo tài khoản, đăng nhập](xac-thuc/hoan-tat-dang-ky.md) | Đã duyệt |

### Mật khẩu

`password-reset` dành cho người quên mật khẩu và chưa đăng nhập. `password/change` dành cho người đang đăng nhập và còn nhớ mật khẩu cũ.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 8 | `POST /api/auth/password-reset` | `RequestPasswordReset` | [Yêu cầu link đặt lại mật khẩu](xac-thuc/quen-mat-khau.md) | Đã duyệt |
| 9 | `GET /api/auth/password-reset/links/{token}` | `CheckPasswordResetLink` | [Kiểm link đặt lại còn hạn](xac-thuc/kiem-link-dat-lai.md) | Đã duyệt |
| 10 | `POST /api/auth/password-reset/complete` | `CompletePasswordReset` | [Đặt mật khẩu mới, thu hồi mọi phiên](xac-thuc/dat-lai-mat-khau.md) | Đã duyệt |
| 11 | `POST /api/auth/password/change` | `ChangePassword` | [Đổi mật khẩu khi đang đăng nhập](xac-thuc/doi-mat-khau.md) | Đã duyệt |

### Tài khoản của tôi

Thông tin và cài đặt của chính người đang đăng nhập.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 13 | `GET /api/me` | `GetMyAccount` | [Thông tin tài khoản, ngôn ngữ, giao diện](tai-khoan/thong-tin.md) | Đã duyệt |
| 14 | `PATCH /api/me/preferences` | `UpdateMyPreferences` | [Đổi ngôn ngữ, sáng/tối](tai-khoan/doi-cai-dat.md) | Đã duyệt |
| 57 | `GET /api/me/sessions` | `ListMySessions` | Danh sách phiên đang đăng nhập | Đã viết |
| 58 | `DELETE /api/me/sessions/{id}` | `RevokeMySession` | Đăng xuất từ xa một phiên | Đã viết |
| 59 | `POST /api/me/sessions/revoke-others` | `RevokeOtherSessions` | Đăng xuất mọi thiết bị khác | Đã viết |
| 60 | `GET /api/me/export` | `ExportMyData` | Tải toàn bộ dữ liệu (.zip) | Đã viết |
| 61 | `POST /api/me/delete` | `RequestAccountDeletion` | Yêu cầu xóa tài khoản (chờ 7 ngày) | Đã viết |
| 62 | `POST /api/me/delete/cancel` | `CancelAccountDeletion` | Hủy yêu cầu xóa tài khoản | Đã viết |

### Tổng quan

Dữ liệu gộp cho trang đầu tiên sau khi đăng nhập.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 15 | `GET /api/dashboard` | `GetDashboard` | [Mục tuần hiện tại, % từng lộ trình, số lỗi 7 ngày](tong-quan/tong-quan.md) | Đã viết |
| 71 | `GET /api/today` | `GetToday` | [Ba việc hôm nay và tiến độ mục tiêu ngày theo múi giờ người học](tong-quan/hom-nay.md) | Đã viết |
| 76 | `GET /api/dashboard/activity` | `GetDashboardActivity` | Bản đồ hoạt động học tập và chuỗi ngày liên tiếp (`days` 7–180, mặc định 90; `tz` IANA, mặc định `Asia/Ho_Chi_Minh`) | Đã viết |

### Lộ trình

Tạo, xem, đổi tên, tạm dừng, xóa lộ trình; lên tàu, xem thử và bắt đầu lại khóa mẫu.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 16 | `GET /api/roadmaps` | `ListRoadmaps` | [Danh sách lộ trình kèm %](lo-trinh/danh-sach.md) | Đã duyệt |
| 17 | `POST /api/roadmaps` | `CreateRoadmap` | [Tạo lộ trình](lo-trinh/tao.md) | Đã duyệt |
| 18 | `GET /api/roadmaps/{id}` | `GetRoadmap` | [Lộ trình kèm tuần, mục học, %](lo-trinh/chi-tiet.md) | Đã duyệt |
| 76 | `GET /api/roadmaps/{id}/notebook` | `GetRoadmapNotebook` | [Sổ tay app tự ghi: ý chính bài đã xong, câu từng sai](lo-trinh/so-tay.md) | Đã viết |
| 19 | `PATCH /api/roadmaps/{id}` | `RenameRoadmap` | [Đổi tên lộ trình](lo-trinh/doi-ten.md) | Đã duyệt |
| 20 | `DELETE /api/roadmaps/{id}` | `TrashRoadmap` | [Cho lộ trình vào thùng rác](lo-trinh/xoa.md) | Đã viết |
| 45 | `GET /api/roadmap-templates` | `ListRoadmapTemplates` | [Danh sách lộ trình mẫu, xem trước](lo-trinh/mau-danh-sach.md) | Đã viết |
| 46 | `POST /api/roadmaps/from-template` | `CreateRoadmapFromTemplate` | [Lên tàu một khóa mẫu](lo-trinh/mau-su-dung.md) | Đã viết |
| 53 | `GET /api/roadmap-templates/{templateId}/items/{number}` | `GetRoadmapTemplateItem` | [Xem thử một bài của khóa mẫu](lo-trinh/mau-xem-thu.md) | Đã viết |
| 54 | `POST /api/roadmaps/{id}/pause` | `PauseRoadmap` | [Tạm dừng khóa](lo-trinh/tam-dung.md) | Đã viết |
| 55 | `POST /api/roadmaps/{id}/resume` | `ResumeRoadmap` | [Học tiếp khóa đang tạm dừng](lo-trinh/hoc-tiep.md) | Đã viết |
| 56 | `POST /api/roadmaps/{id}/restart` | `RestartRoadmap` | [Bắt đầu lại khóa](lo-trinh/bat-dau-lai.md) | Đã viết |
| 72 | `POST /api/roadmaps/from-draft` | `CreateRoadmapFromDraft` | Lưu bản nháp lộ trình đã duyệt trong một giao dịch | Đã viết |
| 75 | `POST /api/roadmaps/{id}/sync-content` | `SyncRoadmapContent` | Cập nhật nội dung bài giảng, link và mã màn chơi từ khóa mẫu mới nhất, giữ nguyên tiến độ | Đã viết |

### Tuần

Tuần thuộc một lộ trình. Thêm tuần thì gọi qua lộ trình; các thao tác khác gọi thẳng bằng id của tuần.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 21 | `POST /api/roadmaps/{id}/weeks` | `AddWeek` | [Thêm/chèn tuần](lo-trinh/them-tuan.md) | Đã duyệt |
| 22 | `PATCH /api/weeks/{id}` | `RenameWeek` | [Đổi tên tuần](lo-trinh/doi-ten-tuan.md) | Đã duyệt |
| 23 | `POST /api/weeks/{id}/move` | `MoveWeek` | [Đổi thứ tự tuần](lo-trinh/doi-thu-tu-tuan.md) | Đã viết |
| 24 | `DELETE /api/weeks/{id}` | `TrashWeek` | [Xóa tuần, chuyển mục hoặc cho vào thùng rác](lo-trinh/xoa-tuan.md) | Đã viết |

### Mục học

Mục học thuộc một tuần. Thêm mục thì gọi qua tuần; các thao tác khác gọi thẳng bằng id của mục.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 25 | `POST /api/weeks/{id}/items` | `AddItem` | [Thêm mục học](lo-trinh/them-muc.md) | Đã duyệt |
| 26 | `GET /api/items/{id}` | `GetItem` | [Mục học kèm ghi chú, lỗi gắn vào](lo-trinh/chi-tiet-muc.md) | Đã duyệt |
| 27 | `PATCH /api/items/{id}` | `UpdateItem` | [Sửa tên, mô tả, link, trạng thái](lo-trinh/sua-muc.md) | Đã duyệt |
| 28 | `POST /api/items/{id}/move` | `MoveItem` | [Chuyển tuần, đổi thứ tự](lo-trinh/chuyen-muc.md) | Đã viết |
| 29 | `DELETE /api/items/{id}` | `TrashItem` | [Cho mục học vào thùng rác](lo-trinh/xoa-muc.md) | Đã viết |
| 68 | `PUT /api/items/{id}/plays/{playId}` | `SavePlay` | [Lưu lượt chơi của bài](lo-trinh/luu-luot-choi.md) | Đã viết |

### Bài tập về nhà

Mỗi tuần có tối đa một bài tập. Chưa nộp thì các tuần sau chưa tích xong mục được (BR-50, BR-51).

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 47 | `GET /api/homeworks/{id}` | `GetHomework` | [Đề bài, gợi ý, tiêu chí, bài đã nộp](bai-tap/chi-tiet.md) | Đã viết |
| 48 | `POST /api/weeks/{id}/homework` | `AddHomework` | [Thêm bài tập cho tuần](bai-tap/them.md) | Đã viết |
| 49 | `PATCH /api/homeworks/{id}` | `UpdateHomework` | [Sửa đề, tiêu chí, lưu dở link](bai-tap/sua.md) | Đã viết |
| 50 | `PATCH /api/homeworks/{id}/criteria/{criterionId}` | `TickHomeworkCriterion` | [Tích một tiêu chí](bai-tap/tich-tieu-chi.md) | Đã viết |
| 51 | `POST /api/homeworks/{id}/submit` | `SubmitHomework` | [Nộp bài](bai-tap/nop.md) | Đã viết |
| 52 | `DELETE /api/homeworks/{id}` | `TrashHomework` | [Cho bài tập vào thùng rác](bai-tap/xoa.md) | Đã viết |

### Ghi chú

Ghi chú markdown, có thể gắn vào mục học.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 36 | `GET /api/notes` | `ListNotes` | [Tìm, lọc ghi chú](ghi-chu/danh-sach.md) | Đã duyệt |
| 37 | `POST /api/notes` | `CreateNote` | [Tạo ghi chú](ghi-chu/tao.md) | Đã duyệt |
| 38 | `GET /api/notes/{id}` | `GetNote` | [Xem ghi chú](ghi-chu/chi-tiet.md) | Đã duyệt |
| 39 | `PUT /api/notes/{id}` | `SaveNote` | [Tự lưu ghi chú](ghi-chu/tu-luu.md) | Mẫu, đã duyệt |
| 40 | `DELETE /api/notes/{id}` | `TrashNote` | [Cho ghi chú vào thùng rác](ghi-chu/xoa.md) | Đã duyệt |

### Nhật ký lỗi

Lỗi đã gặp, nguyên nhân và cách sửa, kèm tag.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 30 | `GET /api/error-logs` | `ListErrorLogs` | [Tìm, lọc bản ghi lỗi](nhat-ky-loi/danh-sach.md) | Đã viết |
| 31 | `POST /api/error-logs` | `CreateErrorLog` | [Tạo bản ghi lỗi](nhat-ky-loi/tao.md) | Đã viết |
| 32 | `GET /api/error-logs/{id}` | `GetErrorLog` | [Xem bản ghi lỗi](nhat-ky-loi/chi-tiet.md) | Đã viết |
| 33 | `PUT /api/error-logs/{id}` | `SaveErrorLog` | [Sửa/tự lưu bản ghi lỗi](nhat-ky-loi/tu-luu.md) | Đã viết |
| 34 | `DELETE /api/error-logs/{id}` | `TrashErrorLog` | [Cho bản ghi lỗi vào thùng rác](nhat-ky-loi/xoa.md) | Đã viết |
| 35 | `GET /api/tags` | `SuggestErrorLogTags` | [Gợi ý tag đã dùng](nhat-ky-loi/goi-y-tag.md) | Đã viết |

### Thùng rác

Hoàn tác, khôi phục và xóa vĩnh viễn, dùng chung cho mọi loại dữ liệu.

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 42 | `GET /api/trash` | `ListTrash` | [Danh sách thùng rác](thung-rac/danh-sach.md) | Đã viết |
| 41 | `POST /api/trash/batches/{batchId}/undo` | `UndoTrash` | [Hoàn tác trong 10 giây](thung-rac/hoan-tac.md) | Đã viết |
| 43 | `POST /api/trash/{type}/{id}/restore` | `RestoreFromTrash` | [Khôi phục](thung-rac/khoi-phuc.md) | Đã viết |
| 44 | `DELETE /api/trash/{type}/{id}` | `PurgeFromTrash` | [Xóa vĩnh viễn](thung-rac/xoa-vinh-vien.md) | Đã viết |

### Trợ lý AI

Sinh câu hỏi ôn tập từ ghi chú và trò chuyện học tập dạng stream qua dịch vụ AI stateless (FR-08).

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 63 | `GET /api/ai/status` | `GetAiStatus` | Trạng thái đồng ý, bật/tắt, khu vực và hạn mức AI hôm nay | Đã viết |
| 64 | `PATCH /api/ai/settings` | `UpdateAiSettings` | Lưu đồng ý dữ liệu AI hoặc bật/tắt tính năng AI | Đã viết |
| 65 | `GET /api/notes/{id}/ai-questions` | `ListNoteAiQuestions` | Lấy các bộ câu hỏi ôn tập AI đã sinh cho ghi chú | Đã viết |
| 66 | `POST /api/notes/{id}/ai-questions` | `GenerateNoteAiQuestions` | Sinh bộ câu hỏi ôn tập kèm đáp án và căn cứ từ ghi chú | Đã viết |
| 67 | `POST /api/ai/chat/stream` | `StreamAiChat` | Trò chuyện học tập dạng SSE stream qua dịch vụ AI stateless | Đã viết |
| 73 | `POST /api/ai/roadmap/from-text` | `GenerateRoadmapFromText` | Tạo bản nháp lộ trình học từ văn bản giáo trình (không tự lưu DB) | Đã viết |
| 74 | `POST /api/ai/roadmap/from-pdf` | `GenerateRoadmapFromPdf` | Tạo bản nháp lộ trình học từ file PDF ≤ 15 MB (không lưu file gốc, không tự ghi DB) | Đã viết |

### Ôn thẻ

Hàng đợi ôn tập ngắt quãng FSRS-5 lưu ở máy chủ (xem [tổng quan Ôn thẻ](on-tap/README.md) và SRS FR-20).

| # | API | Tên | Mô tả | Trạng thái |
|---|---|---|---|---|
| 69 | `GET /api/review/due` | `ListDueReviewCards` | [Hàng đợi thẻ đến hạn và thẻ mới](on-tap/hang-doi.md) | Đã duyệt, chưa code |
| 70 | `POST /api/review/grade` | `GradeReviewCard` | [Chấm 1 thẻ và cập nhật lịch FSRS-5](on-tap/cham-the.md) | Đã duyệt, chưa code |

`GET /health` (đã có) không cần khóa nội bộ, Render dùng để kiểm sống.

## Quyết định đã chốt

Lộc đồng ý ngày 18/12/2026:

1. **Định dạng lỗi:** Problem Details (RFC 9457, có sẵn trong ASP.NET Core) thay cho kiểu bọc `result/isSuccess/statusCode/message` của template mẫu Smart Parking; 7 mục của template giữ nguyên.
2. **Giới hạn nội dung 200 KB** (413): PostgreSQL giới hạn mỗi `tsvector` dưới 1 MB, cột `search_vector` sinh từ nội dung nên giới hạn phải thấp hơn nhiều.
3. **Không dùng 503 cho lỗi nghiệp vụ:** BFF và trình duyệt coi 502/503 là API đang ngủ và tự thử lại (BR-43). Đủ chỗ dùng 403 `signup_closed`, hết hạn mức email dùng 429 `email_quota_exhausted`.
4. **Phân trang theo con trỏ**, mặc định 20, tối đa 50 dòng.
5. **Hoàn tác:** máy chủ cho thêm 5 giây bù độ trễ mạng sau 10 giây trên giao diện; quá hạn trả 410 `undo_expired`, dữ liệu vẫn ở thùng rác.
6. **Bản ghi lỗi không có nút "Giữ bản của tôi"** khi xung đột (SRS FR-04 chỉ ghi "Tải lại"), khác ghi chú.

Lộc đồng ý ngày 20/12/2026 (nhóm xác thực):

7. **Không lộ email qua bước nhập mã:** email đã có tài khoản vẫn có một yêu cầu đăng ký với mã không gửi cho ai, nên gõ mã nhận phản hồi như email mới.
8. **Vé đặt mật khẩu** sống 15 phút từ lúc gõ đúng mã, lưu hash trong `signup_requests`.
9. **Đổi mật khẩu** tính chung bộ đếm khóa với đăng nhập và xác thực lại.
10. **Link đăng ký cũ** vẫn dùng được sau khi gửi lại; chỉ mã 6 số cũ mất hiệu lực.
11. **30 lần/phút mỗi IP** tính chung 5 API: 2 API kiểm link, nhập mã, 2 API đặt mật khẩu bằng link/vé.
12. **Mật khẩu tối đa 128 ký tự.**
13. **Mất phản hồi khi làm mới token** thì phải đăng nhập lại: giữ thiết kế, không thêm thời gian ân hạn (ADR-0003).

Lộc đồng ý ngày 29/12/2026:

14. **Giới hạn theo IP bổ sung (BR-40):** `POST /api/auth/refresh` tối đa 60 lần/phút mỗi IP (bị 429 không thu hồi phiên); `POST /api/auth/password-reset` tối đa 10 lần/phút mỗi IP (áp trước BR-24).
