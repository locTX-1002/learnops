# DELETE /api/items/{id} – Xóa mục học

[TOC]

---
## Overview

Xóa không hỏi lại: mục vào thùng rác (một lô riêng), ghi chú và lỗi gắn vào được giữ, chỉ gỡ liên kết; thông báo Hoàn tác ghi số liên kết đã gỡ. Gỡ liên kết ghi chú/lỗi thì lưu mục cũ và lô vào `prev_item_id`, `unlinked_batch_id`, `unlinked_at` để Hoàn tác gắn lại (FR-13, TC-163); job xóa trắng ba cột này khi quá hạn hoàn tác. Liên quan: FR-03, FR-13, TC-14, TC-61. Thứ tự trong transaction (BR-23): khóa lộ trình (`FOR NO KEY UPDATE`), đọc lại tuần của mục, khóa tuần rồi mục (`FOR UPDATE`); cái nào không còn thì 404. Xóa mềm mục, xóa trắng `moved_batch_id`, `prev_week_id`, `prev_position`; đánh số lại các mục đứng sau (không tăng `version` của chúng); đổi `updated_at` của lộ trình (BR-21). Sau đó mới gỡ liên kết bằng `UPDATE notes, error_logs SET prev_item_id = item_id, item_id = NULL, unlinked_batch_id = lô, unlinked_at = now() WHERE user_id = ... AND item_id IN (...) AND deleted_at IS NULL` (không đổi `updated_at`, `row_version`).

## API Specification

| API        | URL             |
| ---------- | --------------- |
| DELETE     | /api/items/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "batchId": "b47a2c1d-0e9f-4a8b-7c6d-5e4f3a2b1c0d",
  "undoExpiresAt": "2026-12-18T10:00:10Z",
  "unlinkedNotes": 2,
  "unlinkedErrorLogs": 1,
  "weekPercent": 50,
  "roadmapPercent": 42
}
```

| Field             | Description                                                | Data Type | Examples               |
| ----------------- | ---------------------------------------------------------- | --------- | ---------------------- |
| batchId           | Lô xóa, dùng để hoàn tác                                   | uuid      | `b47a2c1d...`          |
| undoExpiresAt     | Hạn hoàn tác: 10 giây sau khi xóa, máy chủ tự kiểm         | datetime  | `2026-12-18T10:00:10Z` |
| unlinkedNotes     | Số ghi chú đã gỡ liên kết (hiện trong thông báo Hoàn tác)  | int       | `2`                    |
| unlinkedErrorLogs | Số bản ghi lỗi đã gỡ liên kết                              | int       | `1`                    |
| weekPercent       | Phần trăm tuần sau thay đổi; `null` nếu tuần không còn mục | int?      | `50`                   |
| roadmapPercent    | Phần trăm lộ trình (BR-21); `null` nếu lộ trình không còn mục                                  | int?      | `42`                   |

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
  c0{"Mục của mình,<br/>chưa ở thùng rác?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Transaction: khóa lộ trình → tuần → mục, xóa mềm mục,<br/>đánh số lại, gỡ liên kết, đổi updated_at lộ trình, ghi nhật ký"] --> ok1
  ok1["Tính lại %"] --> ok2
  ok2["Trả 200 + lô"] --> k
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
  N->>B: Chọn Xóa trong menu mục
  B->>F: DELETE /items/{id}
  F->>A: DELETE /api/items/{id}
  alt Không có hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: BEGIN, khóa lộ trình → tuần → mục, xóa mềm mục, đánh số lại, đổi roadmaps.updated_at, rồi gỡ liên kết ghi chú/lỗi (lưu prev_item_id, unlinked_batch_id, unlinked_at), ghi nhật ký, COMMIT
    A-->>F: 200 + batchId
    F-->>B: Cập nhật %, thông báo Hoàn tác 10 giây
  end
```
