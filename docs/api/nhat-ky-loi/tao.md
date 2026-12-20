# POST /api/error-logs – Tạo bản ghi lỗi

[TOC]

---
## Overview

Tạo bản ghi lỗi khi đã có hiện tượng (trước đó trình duyệt chỉ giữ nháp). Bấm "Ghi lỗi" từ một mục học thì `itemId` có sẵn (TC-121). Tag mới tạo trong cùng transaction; tag đã có (kể cả đang được lỗi trong thùng rác dùng) thì dùng lại (BR-20). Markdown lưu nguyên, lọc script lúc hiển thị (TC-91). Liên quan: FR-04, BR-06, BR-31, BR-35, TC-21, TC-21b.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| POST       | /api/error-logs |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "symptom": "FK lỗi khi migrate",
  "rootCauseMd": "Thiếu `HasForeignKey`...",
  "fixMd": "```csharp\nb.HasOne(...)\n```",
  "tags": [
    "ef-core",
    "migration"
  ],
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c"
}
```

| Field       | Description                                                            | Data Type | Examples                 |
| ----------- | ---------------------------------------------------------------------- | --------- | ------------------------ |
| symptom     | Hiện tượng, bắt buộc, chữ thường (BR-35)                               | string    | `FK lỗi khi migrate`     |
| rootCauseMd | Nguyên nhân gốc, markdown, tùy chọn                                    | string?   | `Thiếu HasForeignKey...` |
| fixMd       | Cách sửa, markdown, tùy chọn                                           | string?   | `b.HasOne(...)`          |
| tags        | Tối đa 10, mỗi tag ≤ 30 ký tự, tự chuyển chữ thường, gộp trùng (BR-31) | string[]  | `["ef-core"]`            |
| itemId      | Gắn tùy chọn 1 mục học (BR-06)                                         | uuid?     | `3b1f8c2a...`            |

## Response sample

201 Created (header `Location: /api/error-logs/{id}`)

```json
{
  "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
  "version": 0,
  "createdAt": "2026-12-18T10:00:00Z"
}
```

| Field   | Description                 | Data Type | Examples |
| ------- | --------------------------- | --------- | -------- |
| version | Phiên bản để tự lưu lần sau | int       | `0`      |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu hiện tượng (bản mới chưa có hiện tượng được giữ nháp ở trình duyệt, không gọi API)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "symptom": [
      "Cần nhập hiện tượng."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Quá 10 tag hoặc tag quá 30 ký tự (BR-31). Trùng hoa thường thì gộp, không lỗi</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "tags": [
      "Tối đa 10 tag, mỗi tag tối đa 30 ký tự."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>itemId không phải mục học của mình hoặc đang ở thùng rác (cùng một lỗi, không lộ id của người khác)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "itemId": [
      "Mục học không tồn tại."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>413</td>
            <td>Tổng nội dung vượt 200 KB (UTF-8)</td>
<td>

```json
{
  "title": "Nội dung quá lớn",
  "status": 413,
  "code": "payload_too_large",
  "limitBytes": 204800,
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
  c0{"Có hiện tượng?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Tag hợp lệ (BR-31)?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"itemId là mục của mình?"}
  c2 -- Không --> f2["Trả 400"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Nội dung ≤ 200 KB?"}
  c3 -- Không --> f3["Trả 413"] --> k([Kết thúc])
  c3 -- Có --> ok0
  ok0["Transaction: tạo lỗi, tạo/dùng lại tag"] --> ok1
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
  N->>B: Nhập hiện tượng, ngừng gõ 2 giây
  B->>F: POST /error-logs
  F->>A: POST /api/error-logs
  alt Thiếu hiện tượng, tag sai hoặc mục học sai
    A-->>F: 400
    F-->>B: Chỉ đúng ô sai, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo nội dung quá dài, giữ nháp
  else Hợp lệ
    A->>D: Tạo error_logs, tags, error_log_tags
    A-->>F: 201 + id, version 0
    F-->>B: Đổi địa chỉ sang bản ghi mới, xóa nháp
  end
```
