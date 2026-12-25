# DELETE /api/notes/{id} – Xóa ghi chú

[TOC]

---
## Overview

Xóa không hỏi lại: ghi chú vào thùng rác (xóa mềm, một lô) và hiện thông báo Hoàn tác 10 giây. Nhật ký hoạt động không ghi nội dung ghi chú. Xóa không đổi `updated_at` và `version`, nên hoàn tác xong ghi chú về đúng chỗ cũ trong danh sách. Liên quan: FR-13, TC-61. Xóa cũng xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at` (nếu có), để Hoàn tác xóa mục không đụng tới bản ghi đã ở thùng rác.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| DELETE     | /api/notes/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "batchId": "b47a2c1d-0e9f-4a8b-7c6d-5e4f3a2b1c0d",
  "undoExpiresAt": "2026-12-18T10:00:10Z"
}
```

| Field         | Description                                        | Data Type | Examples               |
| ------------- | -------------------------------------------------- | --------- | ---------------------- |
| batchId       | Lô xóa, dùng để hoàn tác                           | uuid      | `b47a2c1d...`          |
| undoExpiresAt | Hạn hoàn tác: 10 giây sau khi xóa, máy chủ tự kiểm | datetime  | `2026-12-18T10:00:10Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Không có, đã ở thùng rác, hoặc của người khác</td>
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
  c0{"Của mình, chưa ở thùng rác?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Transaction: xóa mềm, xóa trắng dấu vết<br/>gỡ liên kết, ghi nhật ký (không nội dung)"] --> ok1
  ok1["Trả 200 + lô"] --> k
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
  N->>B: Bấm Xóa
  B->>F: DELETE /notes/{id}
  F->>A: DELETE /api/notes/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: BEGIN, đặt deleted_at, deleted_batch_id, xóa trắng 3 cột gỡ liên kết, ghi nhật ký, COMMIT
    A-->>F: 200 + batchId
    F-->>B: Về danh sách, thông báo Hoàn tác 10 giây
  end
```
