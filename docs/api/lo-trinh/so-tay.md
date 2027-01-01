# GET /api/roadmaps/{id}/notebook – Sổ tay app tự ghi

[TOC]

---
## Overview

Sổ tay của một khóa do app tự ghi, người học không phải gõ: ý chính của từng bài đã xong và các câu từng làm sai. Tính lúc đọc từ bài học, lượt chơi và lịch ôn đã có, không lưu thêm gì. Lỗi người học tự ghi nằm ở API nhật ký lỗi, không có trong kết quả này. Liên quan: FR-04, FR-05, FR-20, BR-64.

## API Specification

| API        | URL           |
| ---------- | ------------- |
| GET        | /api/roadmaps/{id}/notebook |
| Permission | Chủ lộ trình (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "lessons": [
    {
      "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
      "title": "Viết API CRUD đầu tiên",
      "weekPosition": 2,
      "completedAt": "2026-12-30T10:00:00Z",
      "intro": "CRUD gồm bốn thao tác cơ bản mà gần như mọi backend đều xoay quanh.",
      "pitfalls": [
        { "lead": "Trả 200 OK cho mọi kết quả", "detail": "Cách sửa: dùng đúng Results.Created, Results.NotFound." }
      ],
      "notes": [{ "id": "9a8b7c6d-5e4f-4a3b-8c1d-0e9f8a7b6c5d", "displayTitle": "Mã trạng thái hay quên" }]
    }
  ],
  "mistakes": [
    {
      "sourceType": "play_mistake",
      "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
      "contextTitle": "Bốn thanh và thanh nhẹ",
      "prompt": "Thanh 2 đi lên hay đi xuống?",
      "answer": "Thanh 2 đi từ giữa lên cao.",
      "isRemembered": false,
      "lastWrongAt": "2026-12-31T02:00:00Z"
    }
  ]
}
```

| Field           | Description                   | Data Type | Examples |
| --------------- | ----------------------------- | --------- | -------- |
| lessons[] | Bài đã xong, bài xong gần nhất đứng trước | object[] | |
| lessons[].intro | Đoạn mở đầu của bài, chữ thường; rỗng nếu bài không mở đầu bằng câu chữ | string | |
| lessons[].pitfalls[] | Mục "Những chỗ hay sai" của bài | object[] | |
| lessons[].notes[] | Ghi chú người học đã gắn vào bài, tối đa 20 | object[] | |
| mistakes[] | Câu từng sai, câu chưa nhớ đứng trước | object[] | |
| mistakes[].sourceType | Chơi sai, hoặc câu thử nhanh từng chấm Quên khi ôn (cùng tên nguồn với API #69) | string | `play_mistake` |
| mistakes[].isRemembered | Lần ôn gần nhất đã nhớ lại được | bool | `false` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Lộ trình không có, đã vào thùng rác hoặc của người khác</td>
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
  c0{"Lộ trình của mình và còn sống?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> q0
  q0["Đọc bài đã xong, rút ý chính,<br/>ghép ghi chú của từng bài"] --> q1
  q1["Gom câu chơi sai và câu từng chấm Quên"] --> ok
  ok["Trả 200"] --> k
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
  N->>B: Mở Sổ tay, chọn khóa
  B->>F: GET /roadmaps/{id}/notebook
  F->>A: GET /api/roadmaps/{id}/notebook
  A->>D: Đọc lộ trình của người dùng
  alt Không có
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: Đọc bài đã xong, ghi chú, lượt chơi, lịch ôn
    A-->>F: 200 + bài và câu từng sai
    F-->>B: Hiện Sổ tay
  end
```
