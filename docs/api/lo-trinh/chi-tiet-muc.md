# GET /api/items/{id} – Chi tiết mục học

[TOC]

---
## Overview

Mục học kèm danh sách ghi chú và bản ghi lỗi gắn vào (không gồm thùng rác), không phân trang. Ghi chú xếp theo lần sửa mới nhất, lỗi xếp theo ngày tạo mới nhất, trùng thì theo id giảm dần. Từ đây người dùng bấm "Ghi lỗi" / "Thêm ghi chú" để tạo bản ghi tự gắn mục. Liên quan: FR-03, FR-04, TC-121, TC-170.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| GET        | /api/items/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "weekId": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
  "roadmapId": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "title": "Quan hệ một-nhiều",
  "descriptionMd": null,
  "resourceUrl": null,
  "status": "in_progress",
  "version": 3,
  "blockingHomeworkId": null,
  "notes": [
    {
      "id": "9a2c4e6f-0b1d-4c3e-8f5a-7b9d1e3f5a7c",
      "displayTitle": "Ghi chú Docker"
    }
  ],
  "errorLogs": [
    {
      "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
      "symptom": "FK lỗi khi migrate"
    }
  ],
  "place": {
    "weekPosition": 2,
    "itemIndex": 3,
    "weekItemCount": 3,
    "nextItemId": "7d6c5b4a-3f2e-4d1c-8b9a-0f1e2d3c4b5a",
    "nextItemTitle": "Kiểm thử",
    "weekHomeworkId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
  },
  "playKey": "erd-stations",
  "lastPlay": null
}
```

| Field                 | Description                                                         | Data Type | Examples         |
| --------------------- | ------------------------------------------------------------------- | --------- | ---------------- |
| blockingHomeworkId | Bài tập chưa nộp gần đầu lộ trình nhất đang chặn tuần này (BR-50); `null` là tuần đang mở | string? | |
| notes, errorLogs      | Tối đa 20 ghi chú sửa gần nhất và 20 lỗi mới nhất; đủ 20 thì xem hết ở danh sách lọc theo `itemId` | array | |
| notes[].displayTitle  | Tiêu đề, hoặc dòng đầu nội dung nếu trống, như danh sách ghi chú (BR-34); ≤ 200 ký tự | string    | `Ghi chú Docker` |
| errorLogs[].symptom   | Hiện tượng, cắt còn tối đa 200 ký tự                                | string    | `FK lỗi khi migrate` |
| place.weekPosition    | Thứ tự của tuần trong lộ trình                                      | int       | `2`              |
| place.itemIndex, place.weekItemCount | Bài thứ mấy, đếm từ 1, trên tổng số bài của tuần     | int       | `3`, `3`         |
| place.nextItemId, place.nextItemTitle | Bài đứng ngay sau, có thể sang tuần khác; `null` là bài cuối lộ trình | string? | `Kiểm thử` |
| place.weekHomeworkId  | Bài tập chưa nộp của tuần, chỉ có khi đây là bài cuối tuần          | string?   |                  |
| playKey | Mã màn chơi của bài (BR-60); `null` là bài không có màn chơi | string? | `tone-track` |
| lastPlay | Lượt chơi mới nhất, cùng dạng với [Lưu lượt chơi](luu-luot-choi.md); `null` là chưa chơi | object? | |
| descriptionMd         | Mô tả markdown gốc; `null` nếu chưa có                              | string?   | `Đọc docs EF Core` |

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
  s([Bắt đầu]) --> c0
  c0{"Mục của mình,<br/>chưa ở thùng rác?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc mục, vị trí trong lộ trình, ghi chú, lỗi gắn vào"] --> ok1
  ok1["Trả 200"] --> k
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
  N->>B: Mở một mục học
  B->>F: GET /items/{id}
  F->>A: GET /api/items/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: Đọc items + notes + error_logs
    A-->>F: 200
    F-->>B: Hiện mục và các liên kết
  end
```
