# GET /api/notes – Tìm, lọc ghi chú

[TOC]

---
## Overview

Danh sách ghi chú của người dùng, mới sửa lên trước, tìm theo tiêu đề và nội dung không phân biệt dấu, khớp cả phần đầu của từ (gõ "dock" ra "Docker"), lọc theo mục học; không gồm thùng rác. Ghi chú không có tiêu đề thì trả dòng đầu của nội dung (BR-34). Không trả toàn bộ nội dung để danh sách nhẹ. Liên quan: FR-05, BR-25, BR-34, TC-28, TC-82, TC-90, TC-126, TC-173, TC-174.

Mọi từ trong `q` đều phải có trong ghi chú. Từ dài từ 2 ký tự khớp theo phần đầu của từ, từ 1 ký tự phải khớp nguyên (tìm `C#` không ra mọi từ bắt đầu bằng "c"). `q` chỉ có ký hiệu thì trả danh sách rỗng. Tách từ bằng `unnest(to_tsvector('simple', immutable_unaccent(q)))`, đặt mỗi từ trong nháy đơn (nhân đôi `'` và `\`), thêm `:*` nếu dài từ 2 ký tự, nối bằng `&` rồi ép sang `tsquery`. Không ghép thẳng `q` vào câu tìm vì ký tự đặc biệt sẽ gây lỗi cú pháp.

## API Specification

| API        | URL        |
| ---------- | ---------- |
| GET        | /api/notes |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body; `GET /api/notes?q=docker&itemId=...&limit=20`.

| Field  | Description                                                               | Data Type | Examples              |
| ------ | ------------------------------------------------------------------------- | --------- | --------------------- |
| q      | Từ khóa, không phân biệt dấu và hoa thường (BR-25), ≤ 200 ký tự; bỏ trống hoặc chỉ có khoảng trắng là không lọc; ký tự đặc biệt (`#`, `&`, `(`, `:`) không gây lỗi | string?   | `ghi chu`             |
| limit  | Số dòng mỗi trang, 1–50, mặc định 20                                      | int?      | `20`                  |
| cursor | Con trỏ trang sau, lấy từ `nextCursor` lần trước                          | string?   | `eyJ1IjoiMjAyNi0x...` |
| itemId | Lọc theo mục học; mục không phải của mình hoặc đã xóa thì trả danh sách rỗng (không lộ tồn tại) | uuid?     | `3b1f8c2a...`         |

## Response sample

200 OK

```json
{
  "items": [
    {
      "id": "9a2c4e6f-0b1d-4c3e-8f5a-7b9d1e3f5a7c",
      "displayTitle": "Docker",
      "hasTitle": false,
      "excerpt": "Lệnh hay dùng...",
      "itemTitle": null,
      "updatedAt": "2026-12-18T10:00:00Z"
    }
  ],
  "nextCursor": null
}
```

| Field                | Description                                             | Data Type | Examples              |
| -------------------- | ------------------------------------------------------- | --------- | --------------------- |
| items[].displayTitle | Tiêu đề; nếu trống thì dòng đầu có chữ của nội dung, bỏ dấu markdown, tối đa 200 ký tự (BR-34); ghi chú trống hẳn thì trả `""` | string    | `Docker`              |
| items[].hasTitle     | `false` thì giao diện hiện chữ nhạt để biết là dòng đầu | bool      | `false`               |
| items[].excerpt      | Tối đa 200 ký tự đầu nội dung, đã bỏ cú pháp markdown và bỏ dòng đã dùng làm `displayTitle`| string    | `Lệnh hay dùng...`    |
| items[].itemTitle    | Tên mục học đang gắn; `null` nếu không gắn              | string?   | `Quan hệ một-nhiều`   |
| nextCursor           | Có thì còn trang sau; `null` là hết. Sắp theo `(updated_at DESC, id DESC)`, con trỏ là Base64url của cả hai, giữ thời điểm tới micro giây như trong DB, để không lặp hay sót dòng trùng thời điểm | string?   | `eyJ1IjoiMjAyNi0x...` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>limit ngoài khoảng, cursor hỏng, itemId sai dạng, q quá 200 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "limit": [
      "limit trong khoảng 1–50."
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
  ok0["Tìm theo search_vector + bộ lọc, bỏ thùng rác"] --> ok1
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
  N->>B: Gõ từ khóa, chọn bộ lọc
  B->>F: GET /notes?q=...
  F->>A: GET /api/notes?q=...&limit=20
  alt Tham số sai
    A-->>F: 400 validation_failed
    F-->>B: Bỏ bộ lọc sai, báo lỗi
  else Hợp lệ
    A->>D: Tìm notes của user, bỏ thùng rác, search_vector khớp đầu từ
    A-->>F: 200 + items + nextCursor
    F-->>B: Hiện kết quả, giữ từ khóa trên địa chỉ trang
  end
```
