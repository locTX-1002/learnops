# GET /api/today – Thẻ Hôm nay và mục tiêu ngày

[TOC]

---
## Overview

Đọc gọn ba việc cho thẻ "Hôm nay" trên trang Tổng quan và tiến độ mục tiêu ngày trong một lần gọi, không N+1: (1) ôn thẻ đến hạn, (2) học tiếp bài học hoặc bài tập đang dở, (3) gặp lại một lỗi cũ. Ngày học mới bắt đầu lúc 4:00 sáng theo múi giờ IANA do trình duyệt gửi (`tz`), kể cả khi đổi giờ mùa hè. Mọi truy vấn lọc theo `user_id` của người đang đăng nhập. Không đạt mục tiêu ngày thì không trừ điểm, không nhắc trách, không có chuỗi ngày. Liên quan: FR-21, BR-69, BR-70, BR-71, NFR-02, TC-243, TC-244, TC-245, TC-246, TC-247, TC-248.

## API Specification

| API | URL |
| --- | --- |
| GET | /api/today?tz={ianaTimezone} |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

Query parameters:

| Field | Description | Data Type | Examples |
| ----- | ----------- | --------- | -------- |
| tz | Bắt buộc. Mã múi giờ IANA chuẩn (tối đa 64 ký tự); từ chối mã Windows và chuỗi tự chế | string | `Asia/Ho_Chi_Minh`, `America/New_York` |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "studyDate": "2026-12-29",
  "timezone": "Asia/Ho_Chi_Minh",
  "dayStartUtc": "2026-12-28T21:00:00Z",
  "dayEndUtc": "2026-12-29T21:00:00Z",
  "dailyGoal": 2,
  "progress": {
    "completedCount": 1,
    "itemsDone": 1,
    "homeworksSubmitted": 0,
    "reviewsCompleted": 0,
    "goalReached": false
  },
  "tasks": {
    "review": {
      "dueCount": 4,
      "firstCardTitle": "FK lỗi khi migrate",
      "doneToday": false
    },
    "continueLearning": {
      "type": "item",
      "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
      "title": "Quan hệ một-nhiều",
      "roadmapId": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
      "roadmapTitle": "Fullstack .NET + Next.js",
      "weekPosition": 2,
      "doneToday": true
    },
    "oldError": {
      "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
      "symptom": "CORS bị chặn khi gọi API cục bộ",
      "createdAt": "2026-12-20T08:15:00Z",
      "doneToday": false
    }
  }
}
```

| Field | Description | Data Type | Examples |
| ----- | ----------- | --------- | -------- |
| studyDate | Ngày học hiện tại theo mốc 4:00 sáng của múi giờ `tz` (`yyyy-MM-dd`) | string | `2026-12-29` |
| timezone | Mã múi giờ IANA đã kiểm hợp lệ | string | `Asia/Ho_Chi_Minh` |
| dayStartUtc | Mốc bắt đầu ngày học (4:00 sáng địa phương) dạng UTC | string | `2026-12-28T21:00:00Z` |
| dayEndUtc | Mốc kết thúc ngày học (4:00 sáng hôm sau) dạng UTC | string | `2026-12-29T21:00:00Z` |
| dailyGoal | Mục tiêu ngày của người dùng lưu trong `users.daily_goal` (`1`, `2` hoặc `3`) | int | `2` |
| progress.completedCount | Tổng `itemsDone + homeworksSubmitted + reviewsCompleted` trong khoảng `[dayStartUtc, dayEndUtc)` | int | `1` |
| progress.itemsDone | Số mục học có `completed_at` trong ngày học (bỏ tích xóa `completed_at` nên tích lại không cộng hai lần) | int | `1` |
| progress.homeworksSubmitted | Số bài tập có `submitted_at` trong ngày học | int | `0` |
| progress.reviewsCompleted | Số lượt ôn (`review_logs`) có `reviewed_at` trong ngày học | int | `0` |
| progress.goalReached | `true` khi `completedCount >= dailyGoal` | bool | `false` |
| tasks.review | Việc ôn thẻ đến hạn; `null` khi không có thẻ đến hạn | object? | |
| tasks.continueLearning | Mục học hoặc bài tập nên làm tiếp (BR-57); `null` khi không còn gì đang dở | object? | |
| tasks.oldError | Một lỗi cũ tạo trước `dayStartUtc` (ưu tiên `updated_at` cũ nhất); `null` khi chưa có lỗi cũ | object? | |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu `tz`, quá 64 ký tự, không phải mã IANA hợp lệ (ví dụ `UTC+7` hoặc tên múi giờ Windows)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "tz": [
      "Múi giờ IANA không hợp lệ."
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
  s([Bắt đầu]) --> c0{"Múi giờ IANA hợp lệ?"}
  c0 -- Không --> f0["Trả 400 validation_failed"] --> k([Kết thúc])
  c0 -- Có --> q0["Tính khung ngày học 4h sáng (UTC)"]
  q0 --> q1["Đọc daily_goal, đếm items, homeworks, review_logs"]
  q1 --> q2["Tìm thẻ đến hạn, bài học tiếp, lỗi cũ (lọc user_id)"]
  q2 --> ok["Trả 200"] --> k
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
  N->>B: Mở Tổng quan
  B->>F: GET /today?tz=Asia/Ho_Chi_Minh
  F->>A: GET /api/today?tz=Asia/Ho_Chi_Minh
  alt Múi giờ sai
    A-->>F: 400 validation_failed
    F-->>B: Hiện thông báo nhẹ kèm nút Thử lại
  else Hợp lệ
    A->>D: Đọc users.daily_goal và dữ liệu hôm nay theo user_id
    A-->>F: 200 gồm 3 việc và tiến độ mục tiêu ngày
    F-->>B: Vẽ đoàn tàu ba toa trên thẻ Hôm nay
  end
```
