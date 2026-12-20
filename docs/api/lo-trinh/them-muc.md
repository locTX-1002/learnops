# POST /api/weeks/{id}/items – Thêm mục học

[TOC]

---
## Overview

Thêm mục học vào cuối tuần, lưu ngay khi Enter hoặc rời ô. Link tài liệu chỉ nhận `http`/`https` (`javascript:`, `data:` bị từ chối). Trả phần trăm mới vì thêm mục làm giảm phần trăm. Liên quan: FR-03, BR-30, TC-11b, TC-109.

## API Specification

| API        | URL                   |
| ---------- | --------------------- |
| POST       | /api/weeks/{id}/items |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "title": "Migration đầu tiên",
  "descriptionMd": "Đọc docs EF Core",
  "resourceUrl": "https://learn.microsoft.com/ef/core/"
}
```

| Field         | Description                                        | Data Type | Examples                          |
| ------------- | -------------------------------------------------- | --------- | --------------------------------- |
| title         | Tên, bắt buộc, ≤ 200 ký tự                         | string    | `Migration đầu tiên`              |
| descriptionMd | Mô tả markdown ngắn, tùy chọn                      | string?   | `Đọc docs EF Core`                |
| resourceUrl   | Link tài liệu, tùy chọn, http/https, ≤ 2.000 ký tự | string?   | `https://learn.microsoft.com/...` |

## Response sample

201 Created

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "position": 1,
  "title": "Migration đầu tiên",
  "status": "todo",
  "version": 0,
  "noteCount": 0,
  "errorLogCount": 0,
  "weekPercent": 50,
  "roadmapPercent": 42
}
```

| Field          | Description                                                | Data Type | Examples |
| -------------- | ---------------------------------------------------------- | --------- | -------- |
| weekPercent    | Phần trăm tuần sau thay đổi; `null` nếu tuần không còn mục | int?      | `50`     |
| roadmapPercent | Phần trăm lộ trình (BR-21)                                 | int       | `42`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên rỗng/quá 200 ký tự, link sai dạng hoặc không phải http/https</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "resourceUrl": [
      "Link chỉ nhận http hoặc https."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Tuần không có, ở thùng rác, hoặc của người khác</td>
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
  c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Tuần của mình?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> ok0
  ok0["Thêm mục vào cuối tuần, ghi nhật ký"] --> ok1
  ok1["Tính lại %"] --> ok2
  ok2["Trả 201"] --> k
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
  N->>B: Gõ tên mục, Enter
  B->>F: POST /weeks/{id}/items
  F->>A: POST /api/weeks/{id}/items
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Chỉ đúng trường sai
  else Tuần không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Hợp lệ
    A->>D: Thêm items, ghi nhật ký
    A-->>F: 201 + % mới
    F-->>B: Hiện mục, cập nhật %
  end
```
