# POST /api/trash/{type}/{id}/restore – Khôi phục

[TOC]

---
## Overview

Khôi phục một dòng từ thùng rác. Lộ trình: khôi phục cả tuần và mục cùng lô; liên kết ghi chú/lỗi đã gỡ **không** tự gắn lại. Mục học mà tuần cũng trong thùng rác: đưa về cuối tuần liền trước gần nhất còn tồn tại (không có thì tuần liền sau gần nhất); lộ trình cũng trong thùng rác thì báo "khôi phục lộ trình trước". Khóa dòng tuần nhận mục để không đưa mục vào tuần đang bị xóa (BR-23, TC-162). Liên quan: FR-13, TC-62, TC-112.

## API Specification

| API        | URL                            |
| ---------- | ------------------------------ |
| POST       | /api/trash/{type}/{id}/restore |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body. `type` trên URL: `roadmap`, `week`, `item`, `note`, `error-log`.

## Response sample

200 OK

```json
{
  "type": "item",
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "weekId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 5
}
```

| Field    | Description                                      | Data Type | Examples      |
| -------- | ------------------------------------------------ | --------- | ------------- |
| weekId   | Chỉ với `item`: tuần mục được đưa về             | uuid?     | `1a2b3c4d...` |
| position | Chỉ với `item`, `week`: vị trí sau khi khôi phục | int?      | `5`           |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Không có trong thùng rác (đã khôi phục, đã xóa hẳn) hoặc của người khác</td>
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
            <td>409</td>
            <td>Lộ trình chứa tuần/mục này còn trong thùng rác: khôi phục lộ trình trước</td>
<td>

```json
{
  "title": "Cần khôi phục lộ trình trước",
  "status": 409,
  "code": "parent_in_trash",
  "parent": {
    "type": "roadmap",
    "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b"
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
  c0{"Có trong thùng rác, của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Lộ trình cha còn trong thùng rác?"}
  c1 -- Có --> f1["Trả 409 parent_in_trash"] --> k([Kết thúc])
  c1 -- Không --> ok0
  ok0["Bỏ deleted_at (cả lô nếu là lộ trình), chọn tuần đích nếu là mục"] --> ok1
  ok1["Ghi nhật ký, trả 200"] --> k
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
  N->>B: Bấm Khôi phục
  B->>F: POST /trash/{type}/{id}/restore
  F->>A: POST /api/trash/{type}/{id}/restore
  alt Không có
    A-->>F: 404
    F-->>B: Báo không tìm thấy, tải lại danh sách
  else Lộ trình cha còn trong thùng rác
    A-->>F: 409 parent_in_trash
    F-->>B: Báo khôi phục lộ trình trước, chỉ tới dòng đó
  else Hợp lệ
    A->>D: Bỏ deleted_at, chọn tuần đích, đánh số lại, ghi nhật ký
    A-->>F: 200
    F-->>B: Bỏ dòng khỏi thùng rác, báo đã khôi phục
  end
```
