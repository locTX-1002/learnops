# API #69 – `GET /api/review/due` (`ListDueReviewCards`)

## Overview

Lấy danh sách thẻ đến hạn và thẻ mới từ 4 nguồn (`"error_log"` đủ mặt sau, `"ai_question"`, `"play_mistake"` từ `item_plays`, `"lesson_check"` từ bài đã xong), áp dụng giới hạn mỗi lượt và hạn mức thẻ mới mỗi ngày theo FSRS-5.

## API Specification

| Thuộc tính | Giá trị |
|---|---|
| Method | `GET` |
| Path | `/api/review/due` |
| Auth | Bắt buộc (`Authorization: Bearer` + `X-LearnOps-Internal-Key` + `X-LearnOps-Client-IP`) |
| Rate limit | 60 lần/phút mỗi người dùng (NFR-02) |
| Trạng thái | Đã duyệt (Lộc, 29/12/2026), chưa code (FR-20) |

Query parameters:

| Tham số | Bắt buộc | Mô tả | Kiểu dữ liệu | Ví dụ |
|---|---|---|---|---|
| `limit` | Không | Số thẻ trả về trong 1 lượt (`1..50`, mặc định `5`) | int | `5` |
| `sourceType` | Không | Lọc theo nguồn: `"error_log"`, `"ai_question"`, `"play_mistake"`, `"lesson_check"`; bỏ trống thì lấy cả bốn | string? | `error_log` |
| `noteId` | Không | Chỉ lấy câu hỏi nguồn AI thuộc 1 ghi chú cụ thể (nút "Luyện thẻ" ở trang ghi chú); nếu không phải của người dùng hoặc đã xóa thì trả hàng đợi rỗng | uuid? | `3b1f8c2a-...` |
| `roadmapId` | Không | Chỉ lấy thẻ thuộc một lộ trình, để mỗi khóa là một bộ ôn riêng; không phải của người dùng hoặc đã xóa thì trả hàng đợi rỗng | uuid? | `7c2d9e10-...` |
| `tz` | Không | Múi giờ IANA của trình duyệt, để biết ngày học mới bắt đầu lúc 4:00 sáng ở đâu (BR-71); bỏ trống thì dùng `Asia/Ho_Chi_Minh` | string? | `Asia/Ho_Chi_Minh` |

## Request sample

```http
GET /api/review/due?limit=5&tz=Asia%2FHo_Chi_Minh HTTP/1.1
Host: api.learnops.local
Authorization: Bearer <access-token>
X-LearnOps-Internal-Key: <internal-key>
X-LearnOps-Client-IP: 203.0.113.10
```

## Response sample

200 OK

```json
{
  "dueCount": 4,
  "newCount": 18,
  "newRemainingToday": 7,
  "incompleteErrorLogCount": 2,
  "reviewedTodayCount": 3,
  "decks": [
    { "roadmapId": "7c2d9e10-4a5b-4c6d-8e7f-9a0b1c2d3e4f", "dueCount": 3, "newCount": 12 }
  ],
  "cards": [
    {
      "sourceType": "error_log",
      "sourceId": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
      "sourceKey": "",
      "version": 2,
      "state": "review",
      "title": "FK lỗi khi migrate",
      "prompt": "FK lỗi khi migrate",
      "answer": "Nguyên nhân: cột khóa ngoại chưa tạo index.\n\nCách sửa: thêm HasIndex và chạy lại migration.",
      "contextTitle": "Quan hệ một-nhiều",
      "nextReviewAt": "2026-12-28T09:00:00Z",
      "previewIntervals": {
        "again": { "value": 10, "unit": "minute" },
        "hard": { "value": 2, "unit": "day" },
        "good": { "value": 5, "unit": "day" },
        "easy": { "value": 16, "unit": "day" }
      }
    },
    {
      "sourceType": "play_mistake",
      "sourceId": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
      "sourceKey": "tone-track:ma1",
      "version": null,
      "state": "new",
      "title": "Bốn thanh và thanh nhẹ",
      "prompt": "Thanh 1 (mā) đọc cao đều hay đi lên?",
      "answer": "Thanh 1 đọc cao và đều (mức 5-5), không đi lên như thanh 2.",
      "contextTitle": "Bốn thanh và thanh nhẹ",
      "nextReviewAt": null,
      "previewIntervals": {
        "again": { "value": 10, "unit": "minute" },
        "hard": { "value": 1, "unit": "day" },
        "good": { "value": 3, "unit": "day" },
        "easy": { "value": 16, "unit": "day" }
      }
    }
  ]
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| `dueCount` | Tổng số thẻ đã có lịch và đã đến hạn (`next_review_at <= now`) trên toàn bộ 4 nguồn hợp lệ | int | `4` |
| `newCount` | Tổng số thẻ mới hợp lệ chưa từng chấm trên toàn bộ 4 nguồn | int | `18` |
| `newRemainingToday` | Số thẻ mới còn được phép học thêm trong ngày học hiện tại theo hạn mức thẻ mới | int | `7` |
| `incompleteErrorLogCount` | Số bản ghi `error_logs` còn sống bị loại khỏi hàng đợi do để trống cả `root_cause_md` lẫn `fix_md` | int | `2` |
| `reviewedTodayCount` | Số lượt ôn (`review_logs`) của người dùng trong ngày học hiện tại (từ 4:00 sáng theo `tz`) | int | `3` |
| `decks[]` | Số thẻ đến hạn và thẻ mới của từng lộ trình, không phụ thuộc bộ lọc. Thẻ không gắn bài nào thì không có trong danh sách này | object[] | `{ "dueCount": 3, "newCount": 12 }` |
| `cards[].sourceType` | Loại nguồn: `"error_log"`, `"ai_question"`, `"play_mistake"`, `"lesson_check"` | string | `error_log` |
| `cards[].sourceId` | UUID của bản ghi nguồn (`error_logs.id`, `ai_questions.id`, hoặc `items.id`) | uuid | `6f5e4d3c-...` |
| `cards[].sourceKey` | Khóa phụ trong cùng bản ghi nguồn (`""` cho lỗi/AI; `"play_key:question_key"` cho câu sai màn chơi; `"check_key"` cho câu thử nhanh) | string | `tone-track:ma1` |
| `cards[].version` | `review_cards.version` hiện tại để chống ghi đè; `null` nếu thẻ mới | int? | `2` |
| `cards[].state` | Trạng thái FSRS-5: `"new"`, `"learning"`, `"review"`, `"relearning"` | string | `review` |
| `cards[].title` | Tiêu đề ngắn để hiện nhãn ngữ cảnh | string | `FK lỗi khi migrate` |
| `cards[].prompt` | Mặt trước của thẻ | string | `Thanh 1 (mā) đọc cao đều hay đi lên?` |
| `cards[].answer` | Mặt sau của thẻ (luôn khác rỗng) | string | `Thanh 1 đọc cao và đều...` |
| `cards[].contextTitle` | Tên mục học hoặc tên ghi chú nguồn, có thể `null` | string? | `Bốn thanh và thanh nhẹ` |
| `cards[].nextReviewAt` | Thời điểm đến hạn ISO 8601 UTC; `null` nếu thẻ mới | string? | `2026-12-28T09:00:00Z` |
| `cards[].previewIntervals` | Khoảng hẹn kế tiếp tính bằng chính engine FSRS-5 của máy chủ (`again < hard < good < easy`) | object | `{ "value": 3, "unit": "day" }` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>`limit` ngoài khoảng `1..50`, `sourceType` không hợp lệ, `noteId` hoặc `roadmapId` sai dạng UUID, `tz` không phải mã IANA, hoặc gửi `noteId` kèm `sourceType` khác nguồn câu hỏi AI</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "limit": [
      "limit trong khoảng 1–50."
    ]
  },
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
  s([Bắt đầu]) --> c0{"Tham số hợp lệ?"}
  c0 -- Không --> f0["Trả 400 validation_failed"] --> k([Kết thúc])
  c0 -- Có --> q0["Truy vấn 4 nguồn còn sống của user (loại lỗi thiếu mặt sau, đếm incompleteErrorLogCount)"]
  q0 --> q1["Ghép review_cards, đếm dueCount, newCount, newRemainingToday, reviewedTodayCount"]
  q1 --> q2["Xếp thẻ đến hạn trước, thêm thẻ mới trong giới hạn newRemainingToday, cắt theo limit"]
  q2 --> q3["Tính previewIntervals bằng FSRS-5 (bất biến 1 < 2 < 3 < 4)"]
  q3 --> ok["Trả 200"] --> k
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
  N->>B: Mở /review hoặc bấm "Luyện thẻ"
  B->>F: GET /review/due?limit=5
  F->>A: GET /api/review/due?limit=5
  alt Tham số không hợp lệ
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tải hàng đợi
  else Hợp lệ
    A->>D: Đọc 4 nguồn còn sống (loại lỗi thiếu root_cause_md và fix_md)
    A->>D: Đếm review_logs của ngày học (từ 4:00 sáng theo tz) để tính hạn mức thẻ mới
    A->>A: Tính previewIntervals bằng FSRS-5
    A-->>F: 200 kèm số liệu và danh sách cards
    F-->>B: Hiện thẻ đầu tiên kèm 4 nút hẹn ngày
  end
```
