# GET /api/error-logs/{id} – Xem bản ghi lỗi

[TOC]

---
## Overview

Bản ghi lỗi đầy đủ, kèm `version` để tự lưu. Markdown trả nguyên; trình duyệt hiển thị qua bộ lọc HTML/script như ghi chú (BR-35). Liên quan: FR-04, TC-91.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| GET        | /api/error-logs/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
  "symptom": "FK lỗi khi migrate",
  "rootCauseMd": "Thiếu `HasForeignKey`...",
  "fixMd": "```csharp\nb.HasOne(...)\n```",
  "tags": [
    "ef-core",
    "migration"
  ],
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "version": 3,
  "createdAt": "2026-12-18T10:00:00Z",
  "updatedAt": "2026-12-18T10:00:00Z",
  "itemTitle": "Quan hệ một-nhiều"
}
```

| Field     | Description                                | Data Type | Examples            |
| --------- | ------------------------------------------ | --------- | ------------------- |
| version   | Phiên bản hiện tại                         | int       | `3`                 |
| rootCauseMd, fixMd | Markdown gốc; `null` nếu trống | string? | `Thiếu HasForeignKey...` |
| tags | Xếp theo tên tăng dần; `[]` nếu không có | string[] | `["ef-core"]` |
| itemTitle | Tên mục học đang gắn; `null` nếu không gắn | string?   | `Quan hệ một-nhiều` |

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
  ok0["Đọc lỗi + tag"] --> ok1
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
  N->>B: Mở một bản ghi lỗi
  B->>F: GET /error-logs/{id}
  F->>A: GET /api/error-logs/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: Đọc error_logs + tags
    A-->>F: 200
    F-->>B: Hiện bản ghi, markdown đã lọc script
  end
```
