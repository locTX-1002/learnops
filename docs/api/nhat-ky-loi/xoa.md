# DELETE /api/error-logs/{id} – Xóa bản ghi lỗi

[TOC]

---
## Overview

Xóa không hỏi lại: bản ghi vào thùng rác (xóa mềm, một lô) và hiện thông báo Hoàn tác 10 giây. Tag giữ nguyên (lỗi trong thùng rác vẫn tính là đang dùng tag, BR-36). Liên quan: FR-13, TC-61. Xóa cũng xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at` (nếu có), để Hoàn tác xóa mục không đụng tới bản ghi đã ở thùng rác.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| DELETE     | /api/error-logs/{id} |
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
  ok0["Xóa mềm, ghi nhật ký"] --> ok1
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
  B->>F: DELETE /error-logs/{id}
  F->>A: DELETE /api/error-logs/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: deleted_at, deleted_batch_id, ghi nhật ký
    A-->>F: 200 + batchId
    F-->>B: Về danh sách, thông báo Hoàn tác 10 giây
  end
```
