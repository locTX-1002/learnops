# POST /api/roadmaps – Tạo lộ trình

[TOC]

---
## Overview

Tạo lộ trình ngay khi người dùng đặt tên (không có nút "Lưu" cuối form); tuần và mục thêm sau bằng API riêng, mỗi cái lưu ngay khi Enter hoặc rời ô, nên đóng tab giữa chừng không mất. Liên quan: FR-03, UC-07, TC-11, TC-125.

## API Specification

| API        | URL           |
| ---------- | ------------- |
| POST       | /api/roadmaps |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "title": "Fullstack .NET + Next.js"
}
```

| Field | Description                                             | Data Type | Examples                   |
| ----- | ------------------------------------------------------- | --------- | -------------------------- |
| title | Tên lộ trình, bắt buộc, ≤ 200 ký tự sau khi cắt khoảng trắng hai đầu, được trùng (BR-20) | string    | `Fullstack .NET + Next.js` |

## Response sample

201 Created (header `Location: /api/roadmaps/{id}`)

```json
{
  "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "title": "Fullstack .NET + Next.js",
  "structureVersion": 0,
  "createdAt": "2026-12-18T10:00:00Z"
}
```

| Field            | Description                                  | Data Type | Examples |
| ---------------- | -------------------------------------------- | --------- | -------- |
| structureVersion | Phiên bản cấu trúc lộ trình (BR-23); lộ trình mới là `0` | int       | `0`      |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên rỗng hoặc quá 200 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "title": [
      "Tên tối đa 200 ký tự."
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
  s([Bắt đầu]) --> c0
  c0{"Tên hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Tạo roadmaps, ghi nhật ký"] --> ok1
  ok1["Trả 201"] --> k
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
  N->>B: Đặt tên lộ trình, rời ô
  B->>F: POST /roadmaps
  F->>A: POST /api/roadmaps
  alt Tên rỗng hoặc quá dài
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô tên
  else Hợp lệ
    A->>D: Tạo roadmaps
    A-->>F: 201 + id
    F-->>B: Mở trang lộ trình để thêm tuần
  end
```
