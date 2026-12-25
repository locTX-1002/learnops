# POST /api/notes – Tạo ghi chú

[TOC]

---
## Overview

Tạo ghi chú khi bấm "Thêm ghi chú" (có thể từ một mục học, tự gắn mục). Tạo được ghi chú rỗng: sau đó tự lưu bằng PUT. Markdown lưu nguyên byte (TC-25). Có `itemId` thì trong transaction khóa dòng mục (`FOR SHARE`, của mình, chưa xóa), nên không gắn được vào mục đang bị xóa (BR-23, TC-165). Kiểm kích thước trước khi đọc DB. Liên quan: FR-05, BR-06, TC-121, TC-165, TC-172, TC-177.

## API Specification

| API        | URL        |
| ---------- | ---------- |
| POST       | /api/notes |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "title": null,
  "contentMd": "",
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c"
}
```

| Field     | Description                    | Data Type | Examples      |
| --------- | ------------------------------ | --------- | ------------- |
| title     | Tùy chọn, ≤ 200 ký tự          | string?   | `Docker`      |
| contentMd | Nội dung markdown, có thể rỗng; thiếu hoặc `null` thì lưu rỗng | string?   | `# Docker`    |
| itemId    | Gắn tùy chọn 1 mục học         | uuid?     | `3b1f8c2a...` |

## Response sample

201 Created (header `Location: /api/notes/{id}`)

```json
{
  "id": "9a2c4e6f-0b1d-4c3e-8f5a-7b9d1e3f5a7c",
  "version": 0,
  "createdAt": "2026-12-18T10:00:00Z"
}
```

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tiêu đề quá 200 ký tự, hoặc nội dung có ký tự NUL</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "title": [
      "Tiêu đề tối đa 200 ký tự."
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
            <td>Tổng tiêu đề + nội dung vượt 200 KB (UTF-8)</td>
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
  s([Bắt đầu]) --> c0{"Tiêu đề, nội dung hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Tổng tiêu đề + nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k
  c1 -- Có --> c2{"Có itemId thì khóa được mục<br/>(FOR SHARE, của mình, chưa xóa)?"}
  c2 -- Không --> f2["Hủy transaction, trả 400"] --> k
  c2 -- Có --> ok0["Tạo notes"] --> ok1["Trả 201"] --> k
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
  N->>B: Bấm Thêm ghi chú
  B->>F: POST /notes
  F->>A: POST /api/notes
  alt Tiêu đề hoặc nội dung sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo quá dài, giữ nháp
  else Đúng dạng
    A->>D: BEGIN, SELECT items ... FOR SHARE (nếu có itemId)
    alt Mục không phải của mình hoặc đã xóa
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo mục học không hợp lệ
    else Hợp lệ
      A->>D: Tạo notes, COMMIT
      A-->>F: 201 + Location, version 0
      F-->>B: Mở trình soạn
    end
  end
```
