# GET /api/notes/{id} – Xem ghi chú

[TOC]

---
## Overview

Ghi chú đầy đủ (markdown gốc) kèm `version` để tự lưu. Trình duyệt so `updatedAt` với nháp trong IndexedDB để hỏi dùng bản nào khi mở lại. Liên quan: FR-05, TC-25, TC-84.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| GET        | /api/notes/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "9a2c4e6f-0b1d-4c3e-8f5a-7b9d1e3f5a7c",
  "title": null,
  "contentMd": "# Docker\nLệnh hay dùng...",
  "itemId": null,
  "version": 7,
  "createdAt": "2026-12-18T10:00:00Z",
  "updatedAt": "2026-12-18T10:00:00Z",
  "itemTitle": null
}
```

| Field     | Description                                        | Data Type | Examples   |
| --------- | -------------------------------------------------- | --------- | ---------- |
| contentMd | Markdown gốc, trình duyệt lọc script khi xem trước | string    | `# Docker` |
| itemTitle | Tên mục học đang gắn; `null` nếu không gắn          | string?   | `Quan hệ một-nhiều` |
| version   | Phiên bản hiện tại                                 | int       | `7`        |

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
  c0{"Của mình, chưa ở thùng rác?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc notes"] --> ok1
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
  N->>B: Mở ghi chú
  B->>F: GET /notes/{id}
  F->>A: GET /api/notes/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: Đọc notes
    A-->>F: 200
    F-->>B: Hiện trình soạn, có nháp cũ hơn thì hỏi dùng bản nào
  end
```
