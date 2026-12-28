# DELETE /api/homeworks/{id} – Xóa bài tập

[TOC]

---
## Overview

Cho bài tập vào thùng rác 30 ngày; các tuần sau hết bị bài này chặn. Hoàn tác trong 10 giây bằng `batchId`. Liên quan: FR-13, FR-17, BR-50, TC-219, TC-223.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| DELETE | /api/homeworks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "batchId": "6d5c4b3a-2f1e-4d0c-9b8a-7f6e5d4c3b2a",
  "undoExpiresAt": "2026-12-28T10:00:10Z"
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| batchId | Mã lô để hoàn tác | string |  |
| undoExpiresAt | Hạn của nút Hoàn tác trên giao diện | string | `2026-12-28T10:00:10Z` |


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
  s([Bắt đầu]) --> l["Transaction: khóa lộ trình,<br/>đọc bài tập"] --> c{"Còn?"}
  c -- Không --> f["Trả 404"] --> k([Kết thúc])
  c -- Có --> o["Đặt deleted_at, mã lô,<br/>ghi nhật ký, trả 200"] --> k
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
  N->>B: Bấm Xóa bài tập
  B->>F: DELETE /homeworks/{id}
  F->>A: DELETE /api/homeworks/{id}
  A->>D: BEGIN, khóa lộ trình FOR NO KEY UPDATE, đọc bài tập (của mình, chưa xóa)
  alt Không còn hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Còn
    A->>D: Đặt deleted_at + deleted_batch_id, đổi roadmaps.updated_at, ghi nhật ký, COMMIT
    A-->>F: 200
    F-->>B: Hiện thông báo kèm nút Hoàn tác
  end
```
