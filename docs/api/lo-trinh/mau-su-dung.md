# POST /api/roadmaps/from-template – Tạo lộ trình từ mẫu

[TOC]

---
## Overview

Người dùng bấm "Dùng mẫu này". Trong một transaction: tạo lộ trình, các tuần và mục theo mẫu, kèm link và mô tả của từng mục nếu mẫu có, mọi mục ở trạng thái `todo`, ghi nhật ký. Nội dung lấy theo `uiLanguage` của tài khoản. Lộ trình mới là của riêng người dùng, không còn liên kết với mẫu. Gọi hai lần thì có hai lộ trình; trình duyệt khóa nút trong lúc chờ. Liên quan: FR-16, UC-11, BR-48, TC-155, TC-156, TC-157.

## API Specification

| API        | URL                         |
| ---------- | --------------------------- |
| POST       | /api/roadmaps/from-template |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "templateId": "devops"
}
```

| Field      | Description                             | Data Type | Examples |
| ---------- | --------------------------------------- | --------- | -------- |
| templateId | Mã mẫu lấy từ GET /api/roadmap-templates | string   | `devops` |

## Response sample

201 Created (header `Location: /api/roadmaps/{id}`)

```json
{
  "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "title": "DevOps",
  "structureVersion": 0,
  "createdAt": "2026-12-20T10:00:00Z"
}
```

| Field            | Description                                        | Data Type | Examples |
| ---------------- | -------------------------------------------------- | --------- | -------- |
| id               | Lộ trình mới; trình duyệt mở trang chi tiết của nó | uuid      | `5e2d1c0b-...` |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23)       | int       | `0`      |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu <code>templateId</code>, hoặc rỗng sau khi bỏ NUL và khoảng trắng hai đầu</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "templateId": [
      "Chưa chọn mẫu."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Không có mẫu này (bản mới đã bỏ)</td>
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
  c0{"Có templateId?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Mẫu tồn tại?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> ok0
  ok0["Một transaction: tạo lộ trình,<br/>tuần, mục, ghi nhật ký"] --> ok1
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
  N->>B: Bấm Dùng mẫu này
  B->>B: Khóa nút
  B->>F: POST /roadmaps/from-template
  F->>A: POST /api/roadmaps/from-template
  alt Thiếu templateId
    A-->>F: 400 validation_failed
    F-->>B: Báo chưa chọn mẫu, mở lại nút
  else Không có mẫu này
    A-->>F: 404 not_found
    F-->>B: Báo mẫu không còn, tải lại danh sách
  else Hợp lệ
    A->>D: Transaction: tạo roadmaps, weeks, items, ghi nhật ký
    A-->>F: 201 + id
    F-->>B: Mở lộ trình mới
  end
```
