# GET /api/trash – Danh sách thùng rác

[TOC]

---
## Overview

Những gì người dùng đã xóa trong 30 ngày, mới xóa lên trước, gom theo lô: xóa lộ trình hiện một dòng (kèm số mục cùng lô), không hiện từng tuần, mục con xóa cùng lô. Tuần hoặc mục đã bị xóa riêng trước đó là lô khác nên vẫn có dòng riêng. Mỗi dòng có ngày sẽ bị xóa hẳn. `purgeWeekCount`, `purgeItemCount` để hộp hỏi lại trước khi xóa vĩnh viễn nêu đúng phần sẽ mất. Liên quan: FR-13, TC-62, TC-65, TC-186, TC-194.

## API Specification

| API        | URL        |
| ---------- | ---------- |
| GET        | /api/trash |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body; `GET /api/trash?type=note&limit=20&cursor=...`.

| Field  | Description                                      | Data Type | Examples                                       |
| ------ | ------------------------------------------------ | --------- | ---------------------------------------------- |
| type   | Lọc theo loại; bỏ trống là tất cả                | string?   | `roadmap`, `week`, `item`, `note`, `error-log`, `homework` |
| limit  | Số dòng mỗi trang, 1–50, mặc định 20             | int?      | `20`                                           |
| cursor | Con trỏ trang sau, lấy từ `nextCursor` lần trước | string?   | `eyJ1IjoiMjAyNi0x...`                          |

## Response sample

200 OK

```json
{
  "items": [
    {
      "type": "roadmap",
      "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
      "title": "Fullstack .NET + Next.js",
      "childCount": 24,
      "purgeWeekCount": 4,
      "purgeItemCount": 26,
      "deletedAt": "2026-12-18T10:00:00Z",
      "purgeAt": "2027-01-17T10:00:00Z"
    }
  ],
  "nextCursor": null
}
```

| Field              | Description                             | Data Type | Examples                                       |
| ------------------ | --------------------------------------- | --------- | ---------------------------------------------- |
| items[].type       | Loại dữ liệu                            | string    | `roadmap`, `week`, `item`, `note`, `error-log`, `homework` |
| items[].title | Tên lộ trình, tuần, mục; tuần không có tên riêng thì `null`. Ghi chú: tiêu đề, không có thì dòng đầu có chữ như [Tìm ghi chú](../ghi-chu/danh-sach.md). Lỗi: hiện tượng, tối đa 200 ký tự | string? | `Docker` |
| items[].childCount | Số mục học xóa cùng lô (lộ trình, tuần); loại khác là `null` | int?      | `24`                                           |
| items[].purgeWeekCount | Số tuần mất theo nếu xóa vĩnh viễn, kể cả tuần đã vào thùng rác từ trước; chỉ với lộ trình, loại khác là `null` | int? | `4` |
| items[].purgeItemCount | Số mục học mất theo nếu xóa vĩnh viễn, kể cả mục đã vào thùng rác từ trước (lộ trình, tuần); loại khác là `null` | int? | `26` |
| items[].purgeAt    | Ngày job xóa hẳn (30 ngày sau khi xóa)  | datetime  | `2027-01-17T10:00:00Z`                         |
| nextCursor         | Có thì còn trang sau; `null` là hết. Sắp theo `(deleted_at DESC, id DESC)`, con trỏ là Base64url của cả hai, giữ thời điểm tới micro giây | string?   | `eyJ1IjoiMjAyNi0x...`                          |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>type ngoài danh sách, limit ngoài khoảng, cursor hỏng</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "type": [
      "Loại không hợp lệ."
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
  c0{"Tham số hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc dòng gốc của mỗi lô (bỏ query filter có chủ đích)"] --> ok1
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
  N->>B: Mở Thùng rác
  B->>F: GET /trash
  F->>A: GET /api/trash
  alt Tham số sai
    A-->>F: 400
    F-->>B: Bỏ bộ lọc sai
  else Hợp lệ
    A->>D: Đọc các dòng deleted_at khác null của user, gom theo lô
    A-->>F: 200 + danh sách
    F-->>B: Hiện danh sách, ngày sẽ xóa hẳn
  end
```
