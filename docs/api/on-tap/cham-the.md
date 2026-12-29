# API #70 – `POST /api/review/grade` (`GradeReviewCard`)

## Overview

Ghi nhận đánh giá của người dùng cho 1 thẻ (`1 = Quên`, `2 = Khó`, `3 = Nhớ`, `4 = Dễ`), tính lại lịch ôn bằng **FSRS-5** trên máy chủ (19 trọng số mặc định chuẩn), lưu `review_cards` + `review_logs` và ghi `activity_logs` (action `"review_completed"`) để cộng vào mục tiêu ngày.

## API Specification

| Thuộc tính | Giá trị |
|---|---|
| Method | `POST` |
| Path | `/api/review/grade` |
| Auth | Bắt buộc (`Authorization: Bearer` + `X-LearnOps-Internal-Key` + `X-LearnOps-Client-IP`) |
| Rate limit | 60 lần/phút mỗi người dùng (NFR-02) |
| Trạng thái | Đã duyệt (Lộc, 29/12/2026), chưa code (FR-20) |

Query `tz` (không bắt buộc): múi giờ IANA của trình duyệt, để biết ngày học mới bắt đầu lúc 4:00 sáng ở đâu (BR-71). Bỏ trống thì dùng `Asia/Ho_Chi_Minh`; sai thì trả 400 `validation_failed`.

## Request sample

```http
POST /api/review/grade?tz=Asia%2FHo_Chi_Minh HTTP/1.1
Host: api.learnops.local
Authorization: Bearer <access-token>
X-LearnOps-Internal-Key: <internal-key>
X-LearnOps-Client-IP: 203.0.113.10
Content-Type: application/json

{
  "sourceType": "play_mistake",
  "sourceId": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  "sourceKey": "tone-track:ma1",
  "rating": 3,
  "version": null
}
```

| Field | Bắt buộc | Description | Data Type | Examples |
|---|---|---|---|---|
| `sourceType` | Có | `"error_log"`, `"ai_question"`, `"play_mistake"` hoặc `"lesson_check"` | string | `play_mistake` |
| `sourceId` | Có | UUID của bản ghi nguồn (`error_logs.id`, `ai_questions.id`, hoặc `items.id`) | uuid | `a1b2c3d4-...` |
| `sourceKey` | Có | `""` cho lỗi/AI; `"play_key:question_key"` cho câu sai màn chơi; `"check_key"` cho câu thử nhanh (tối đa 80 ký tự) | string | `tone-track:ma1` |
| `rating` | Có | Mức nhớ: `1` (Quên), `2` (Khó), `3` (Nhớ), `4` (Dễ) | int | `3` |
| `version` | Có | `review_cards.version` hiện tại; gửi `null` nếu đây là lần chấm đầu tiên của thẻ mới | int? | `null` |

## Response sample

200 OK

```json
{
  "card": {
    "sourceType": "play_mistake",
    "sourceId": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "sourceKey": "tone-track:ma1",
    "version": 1,
    "state": "review",
    "nextReviewAt": "2027-01-01T09:10:00Z",
    "interval": {
      "value": 3,
      "unit": "day"
    }
  },
  "dueCount": 3,
  "newCount": 17,
  "newRemainingToday": 6,
  "incompleteErrorLogCount": 2,
  "reviewedTodayCount": 4
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| `card.version` | Phiên bản mới của `review_cards` sau khi lưu | int | `1` |
| `card.state` | Trạng thái FSRS-5 mới: `"learning"`, `"review"`, `"relearning"` | string | `review` |
| `card.nextReviewAt` | Mốc đến hạn kế tiếp ISO 8601 UTC | string | `2027-01-01T09:10:00Z` |
| `card.interval` | Khoảng cách từ lúc chấm tới lần ôn kế tiếp (`unit`: `"minute"` hoặc `"day"`) | object | `{ "value": 3, "unit": "day" }` |
| `dueCount` | Tổng số thẻ đến hạn còn lại sau khi chấm | int | `3` |
| `newCount` | Tổng số thẻ mới hợp lệ còn lại | int | `17` |
| `newRemainingToday` | Số thẻ mới còn lại trong hạn mức của ngày học hiện tại | int | `6` |
| `incompleteErrorLogCount` | Số lỗi còn sống thiếu cả `root_cause_md` lẫn `fix_md` | int | `2` |
| `reviewedTodayCount` | Số lượt ôn trong ngày học hiện tại sau khi cộng lượt này | int | `4` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>`sourceType` sai, `sourceId` sai UUID, `sourceKey` quá 80 ký tự (hoặc rỗng với nguồn cần khóa phụ), `rating` ngoài `1..4`, hoặc `version` là số âm</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "rating": [
      "rating phải nằm trong khoảng 1–4."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Bản ghi nguồn không tồn tại, không thuộc người dùng đang đăng nhập, đang trong Thùng rác, hoặc lỗi chưa có mặt sau (`root_cause_md` và `fix_md` đều rỗng)</td>
<td>

```json
{
  "title": "Không tìm thấy",
  "status": 404,
  "code": "not_found",
  "detail": "Thẻ ôn không tồn tại, đã chuyển vào thùng rác hoặc chưa đủ nội dung mặt sau.",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>409</td>
            <td>Thẻ vừa được chấm ở tab hoặc thiết bị khác (`version` lệch với DB)</td>
<td>

```json
{
  "title": "Dữ liệu vừa thay đổi ở nơi khác",
  "status": 409,
  "code": "version_conflict",
  "detail": "Thẻ này đã được chấm ở nơi khác. Hãy tải lại hàng đợi.",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0{"Body hợp lệ?"}
  c0 -- Không --> f0["Trả 400 validation_failed"] --> k([Kết thúc])
  c0 -- Có --> c1{"Nguồn hợp lệ, còn sống, đủ mặt sau và thuộc user?"}
  c1 -- Không --> f1["Trả 404 not_found"] --> k
  c1 -- Có --> tx["Mở transaction, đọc/khóa review_cards theo (user_id, source_type, source_id, source_key)"]
  tx --> c2{"Khớp version?"}
  c2 -- Không --> f2["Rollback, trả 409 version_conflict"] --> k
  c2 -- Có --> g0["Tính lịch mới bằng FSRS-5 (bất biến 1 < 2 < 3 < 4)"]
  g0 --> g1["Upsert review_cards, thêm review_logs, thêm activity_logs (review_completed)"]
  g1 --> ok["Commit, trả 200 kèm số liệu mới"] --> k
```

## Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  actor N as Người dùng
  participant B as Trình duyệt
  participant F as BFF
  participant A as API
  participant D as PostgreSQL
  N->>B: Bấm 1 trong 4 nút (Quên / Khó / Nhớ / Dễ)
  B->>F: POST /review/grade
  F->>A: POST /api/review/grade
  A->>D: Kiểm quyền sở hữu, deleted_at IS NULL và đủ nội dung mặt sau
  alt Không hợp lệ hoặc thuộc người khác
    A-->>F: 404 not_found
    F-->>B: Báo lỗi và tải lại hàng đợi
  else Hợp lệ
    A->>D: Bắt đầu giao dịch, kiểm version của review_cards theo khóa ghép
    alt Lệch version
      A-->>F: 409 version_conflict
      F-->>B: Tải lại thẻ mới nhất
    else Khớp version
      A->>A: Tính state, stability, difficulty, nextReviewAt (FSRS-5)
      A->>D: Upsert review_cards + Insert review_logs + Insert activity_logs rồi commit
      A-->>F: 200 kèm lịch mới và số liệu cập nhật
      F-->>B: Hiện ngày hẹn và chuyển sang thẻ tiếp theo
    end
  end
```
