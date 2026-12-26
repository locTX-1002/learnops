# GET /api/tags – Gợi ý tag

[TOC]

---
## Overview

Gợi ý tag đã dùng của chính người dùng khi gõ ô tag (BR-31), khớp theo tiền tố không phân biệt hoa thường, dùng nhiều lên trước, bằng nhau thì theo tên tăng dần. Tag của người khác không bao giờ xuất hiện. Tag chỉ còn trên lỗi trong thùng rác vẫn được gợi ý (dùng lại được, TC-65c) với `usageCount` 0, xếp sau cùng. Tag không còn trên bản ghi lỗi nào (đang chờ job dọn, BR-36) thì không gợi ý. Khớp tiền tố bằng `LIKE` thì thoát ký tự `%`, `_`, `\`. Liên quan: FR-04, BR-31, TC-65c.

## API Specification

| API        | URL        |
| ---------- | ---------- |
| GET        | /api/tags  |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body; `GET /api/tags?prefix=ef&limit=10`.

| Field  | Description                                           | Data Type | Examples |
| ------ | ----------------------------------------------------- | --------- | -------- |
| prefix | Phần đầu tag đang gõ; bỏ NUL, khoảng trắng hai đầu, chuyển chữ thường rồi mới kiểm ≤ 30 ký tự; bỏ trống là tag dùng nhiều nhất | string?   | `ef`     |
| limit  | 1–20, mặc định 10                                     | int?      | `10`     |

## Response sample

200 OK

```json
{
  "items": [
    {
      "name": "ef-core",
      "usageCount": 12
    },
    {
      "name": "efcore-perf",
      "usageCount": 2
    }
  ]
}
```

| Field              | Description                             | Data Type | Examples |
| ------------------ | --------------------------------------- | --------- | -------- |
| items[].usageCount | Số bản ghi lỗi (chưa xóa) đang dùng tag; `0` khi tag chỉ còn trên lỗi trong thùng rác | int       | `12`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>prefix quá 30 ký tự hoặc limit ngoài khoảng</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "prefix": [
      "Tối đa 30 ký tự."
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
  ok0["Tìm tags của user theo tiền tố,<br/>còn được lỗi nào đó dùng"] --> ok1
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
  N->>B: Gõ "ef" ở ô tag
  B->>F: GET /tags?prefix=ef
  F->>A: GET /api/tags?prefix=ef
  alt Tham số sai
    A-->>F: 400
    F-->>B: Không hiện gợi ý
  else Hợp lệ
    A->>D: Tìm tags theo user_id + tiền tố
    A-->>F: 200 + danh sách
    F-->>B: Hiện gợi ý, chọn bằng phím mũi tên
  end
```
