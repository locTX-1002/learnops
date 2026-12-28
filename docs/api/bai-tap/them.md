# POST /api/weeks/{id}/homework – Thêm bài tập cho tuần

[TOC]

---
## Overview

Thêm bài tập cho tuần chưa có bài tập. Từ lúc này các tuần đứng sau đóng lại cho tới khi nộp (BR-50); mục đã xong ở đó vẫn giữ. Tính là sửa lộ trình (BR-21). Liên quan: FR-17, BR-50, BR-53, TC-219, TC-223.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| POST | /api/weeks/{id}/homework |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "briefMd": "Thêm bảng đơn hàng vào API và đẩy lên GitHub.",
  "hintStartMd": "Vẽ hai bảng ra giấy trước.",
  "criteria": [
    { "title": "Chạy migration trên máy trống không lỗi", "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c" }
  ]
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| briefMd | Đề bài markdown, 1 đến 10.000 ký tự | string |  |
| hintStartMd, hintPitfallMd, sampleMd | Ba nấc gợi ý, mỗi nấc ≤ 10.000 ký tự; trống thì lưu `null` | string? |  |
| criteria | 1 đến 10 tiêu chí, theo thứ tự hiển thị | array |  |
| criteria[].title | 1 đến 300 ký tự | string |  |
| criteria[].itemId | Mục học nên xem lại, phải cùng lộ trình | string? |  |


## Response sample

201 Created, header `Location: /api/homeworks/{id}`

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
            <td>400</td>
            <td>Đề trống hoặc quá dài, có ký tự NUL, sai số lượng hoặc độ dài tiêu chí, mục không thuộc lộ trình</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "briefMd": [
      "Đề bài không được để trống."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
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
            <td>409</td>
            <td>Tuần đã có bài tập</td>
<td>

```json
{
  "title": "Tuần này đã có bài tập",
  "status": 409,
  "code": "homework_exists",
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
  s([Bắt đầu]) --> c0{"Nội dung hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> l["Transaction: khóa lộ trình của tuần"] --> c1{"Lộ trình, tuần còn?"}
  c1 -- Không --> f1["Trả 404"] --> k
  c1 -- Có --> c2{"Tuần đã có bài tập?"}
  c2 -- Có --> f2["Trả 409"] --> k
  c2 -- Không --> c3{"Mục đính kèm cùng lộ trình?"}
  c3 -- Không --> f0
  c3 -- Có --> o["Thêm bài tập, tiêu chí,<br/>ghi nhật ký, trả 201"] --> k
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
  N->>B: Soạn đề và tiêu chí
  B->>F: POST /weeks/{id}/homework
  F->>A: POST /api/weeks/{id}/homework
  alt Nội dung sai
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: BEGIN, khóa lộ trình FOR NO KEY UPDATE, đọc tuần và bài tập hiện có
    alt Tuần hoặc lộ trình không còn, của người khác
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Tuần đã có bài tập
      A-->>F: 409 homework_exists
      F-->>B: Báo tuần đã có bài tập, nút mở bài đó
    else Thêm được
      A->>D: Thêm bài tập + tiêu chí, đổi roadmaps.updated_at, ghi nhật ký, COMMIT
      A-->>F: 201
      F-->>B: Hiện bài tập
    end
  end
```
