# GET /api/homeworks/{id} – Xem bài tập

[TOC]

---
## Overview

Đề bài, ba nấc gợi ý, tiêu chí và bài đã nộp. Bài tập, tuần hoặc lộ trình đã vào thùng rác thì trả 404. Liên quan: FR-17, BR-50, TC-219, TC-221.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| GET | /api/homeworks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "0f9e8d7c-6b5a-4c4d-8e3f-2a1b0c9d8e7f",
  "weekId": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
  "weekPosition": 2,
  "weekName": "EF Core",
  "roadmapId": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "briefMd": "Thêm bảng đơn hàng vào API và đẩy lên GitHub.",
  "hintStartMd": "Vẽ hai bảng ra giấy trước.",
  "hintPitfallMd": null,
  "sampleMd": null,
  "submissionUrl": null,
  "submittedAt": null,
  "version": 0,
  "criteria": [
    {
      "id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "title": "Chạy migration trên máy trống không lỗi",
      "isMet": false,
      "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
      "itemTitle": "Quan hệ một-nhiều"
    }
  ]
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| weekPosition | Số thứ tự tuần, để ghi "Tuần 2" | int | `2` |
| hintStartMd, hintPitfallMd, sampleMd | Ba nấc gợi ý; `null` là không có nấc đó | string? |  |
| submittedAt | Lần nộp đầu tiên; `null` là chưa nộp | string? | `2026-12-28T10:00:00Z` |
| version | Gửi lại khi sửa hoặc nộp (BR-23) | int | `5` |
| criteria[].itemId, itemTitle | Bài nên học lại khi chưa đạt; `null` nếu không gắn hoặc bài đã vào thùng rác | string? |  |


## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Không có, đã ở thùng rác, hoặc của người khác</td>
<td>

```json
{
  "title": "Không tìm thấy",
  "status": 404,
  "code": "not_found",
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
  s([Bắt đầu]) --> d["Đọc bài tập theo id + user_id,<br/>tuần và lộ trình chưa xóa"] --> c{"Có?"}
  c -- Không --> f["Trả 404"] --> k([Kết thúc])
  c -- Có --> o["Đọc tiêu chí theo thứ tự, trả 200"] --> k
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
  N->>B: Mở bài tập của tuần
  B->>F: GET /homeworks/{id}
  F->>A: GET /api/homeworks/{id}
  A->>D: Đọc bài tập + tuần + tiêu chí theo user_id
  alt Không có, đã xóa hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A-->>F: 200
    F-->>B: Hiện đề, tiêu chí, gợi ý đóng sẵn
  end
```
