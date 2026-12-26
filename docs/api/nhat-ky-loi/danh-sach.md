# GET /api/error-logs – Tìm, lọc bản ghi lỗi

[TOC]

---
## Overview

Danh sách bản ghi lỗi của người dùng, mới sửa lên trước, tìm theo từ khóa (hiện tượng, nguyên nhân, cách sửa) không phân biệt dấu, lọc theo tag và mục học; không gồm thùng rác (BR-19). Mọi từ trong `q` phải có trong bản ghi: từ dài từ 2 ký tự khớp theo phần đầu, từ 1 ký tự phải khớp nguyên (tìm `C#` không ra mọi từ bắt đầu bằng "c"); `q` chỉ có ký hiệu thì trả danh sách rỗng. Cách tách từ và thoát ký tự đặc biệt giống [Tìm ghi chú](../ghi-chu/danh-sach.md). Từ khóa và bộ lọc nằm trên địa chỉ trang để Quay lại vẫn giữ (TC-126). Liên quan: FR-04, BR-25, TC-22, TC-82, TC-191.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| GET        | /api/error-logs |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body; tham số trên query: `GET /api/error-logs?q=migrate&tag=ef-core&itemId=...&limit=20`.

| Field  | Description                                                               | Data Type | Examples              |
| ------ | ------------------------------------------------------------------------- | --------- | --------------------- |
| q      | Từ khóa, không phân biệt dấu và hoa thường (BR-25); bỏ NUL và khoảng trắng hai đầu rồi mới kiểm ≤ 200 ký tự; bỏ trống là không lọc | string?   | `ghi chu`             |
| limit  | Số dòng mỗi trang, 1–50, mặc định 20                                      | int?      | `20`                  |
| cursor | Con trỏ trang sau, lấy từ `nextCursor` lần trước                          | string?   | `eyJ1IjoiMjAyNi0x...` |
| tag    | Lọc theo một tag; bỏ NUL, khoảng trắng hai đầu, chuyển chữ thường rồi mới kiểm ≤ 30 ký tự (BR-31); bỏ trống là không lọc; tag không có hoặc của người khác thì trả danh sách rỗng | string?   | `ef-core`             |
| itemId | Lọc theo mục học; mục không phải của mình hoặc đã xóa thì trả danh sách rỗng (không lộ tồn tại) | uuid?     | `3b1f8c2a...`         |

## Response sample

200 OK

```json
{
  "items": [
    {
      "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
      "symptom": "FK lỗi khi migrate",
      "tags": [
        "ef-core",
        "migration"
      ],
      "itemTitle": "Quan hệ một-nhiều",
      "updatedAt": "2026-12-18T10:00:00Z"
    }
  ],
  "nextCursor": null
}
```

| Field           | Description                           | Data Type | Examples              |
| --------------- | ------------------------------------- | --------- | --------------------- |
| items[].symptom | Hiện tượng (dòng chính của danh sách), tối đa 200 ký tự đầu; bản đầy đủ xem ở chi tiết | string    | `FK lỗi khi migrate`  |
| items[].tags | Tag của bản ghi, xếp theo tên tăng dần; `[]` nếu không có | string[] | `["ef-core"]` |
| items[].itemTitle | Tên mục học đang gắn; `null` nếu không gắn | string? | `Quan hệ một-nhiều` |
| nextCursor      | Có thì còn trang sau; `null` là hết. Sắp theo `(updated_at DESC, id DESC)`, con trỏ là Base64url của cả hai, giữ thời điểm tới micro giây như trong DB, để không lặp hay sót dòng trùng thời điểm   | string?   | `eyJ1IjoiMjAyNi0x...` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>limit ngoài khoảng, cursor hỏng, itemId sai dạng, q quá 200 ký tự, hoặc tag quá 30 ký tự</td>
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
  ok1["Trả 200 + trang kết quả"] --> k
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
  B->>F: GET /error-logs?q=...
  F->>A: GET /api/error-logs?q=...&limit=20
  alt Tham số sai
    A-->>F: 400 validation_failed
    F-->>B: Bỏ bộ lọc sai, báo lỗi
  else Hợp lệ
    A->>D: Tìm error_logs của user, bỏ thùng rác, search_vector khớp đầu từ
    A-->>F: 200 + items + nextCursor
    F-->>B: Hiện kết quả, giữ từ khóa trên địa chỉ trang
  end
```
