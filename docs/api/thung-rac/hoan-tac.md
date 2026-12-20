# POST /api/trash/batches/{batchId}/undo – Hoàn tác xóa

[TOC]

---
## Overview

Nút Hoàn tác trên thông báo sau khi xóa. Khôi phục **cả lô** (lộ trình kèm tuần và mục; xóa tuần thì đưa mục đã chuyển về tuần cũ, vị trí cũ) và gắn lại liên kết ghi chú/lỗi đã gỡ. Máy chủ tự kiểm hạn 10 giây, cộng 5 giây bù độ trễ mạng; thông báo dừng đếm khi rê chuột chỉ là ở trình duyệt. Gọi lại khi lô đã hoàn tác trả 204 (idempotent). Liên quan: FR-13, UC-04 A2, UC-06, TC-61, TC-117.

## API Specification

| API        | URL                               |
| ---------- | --------------------------------- |
| POST       | /api/trash/batches/{batchId}/undo |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Lô không có hoặc của người khác</td>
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
            <td>410</td>
            <td>Quá hạn hoàn tác: dữ liệu vẫn ở thùng rác, khôi phục được từ trang Thùng rác</td>
<td>

```json
{
  "title": "Đã quá thời gian hoàn tác",
  "status": 410,
  "code": "undo_expired",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>409</td>
            <td>Cấu trúc lộ trình đã đổi sau khi xóa tuần (vd. tuần cũ bị xóa tiếp): không hoàn tác được, khôi phục từ Thùng rác</td>
<td>

```json
{
  "title": "Dữ liệu vừa thay đổi ở nơi khác",
  "status": 409,
  "code": "version_conflict",
  "currentVersion": 6,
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
  c0{"Lô của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Đã hoàn tác rồi?"}
  c1 -- Có --> f1["Trả 204"] --> k([Kết thúc])
  c1 -- Không --> c2
  c2{"Còn trong hạn?"}
  c2 -- Không --> f2["Trả 410"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Khôi phục được nguyên trạng?"}
  c3 -- Không --> f3["Trả 409"] --> k([Kết thúc])
  c3 -- Có --> ok0
  ok0["Transaction: bỏ deleted_at cả lô, trả mục về tuần cũ, gắn lại liên kết"] --> ok1
  ok1["Ghi nhật ký, trả 204"] --> k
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
  N->>B: Bấm Hoàn tác
  B->>F: POST /trash/batches/{batchId}/undo
  F->>A: POST /api/trash/batches/{batchId}/undo
  alt Lô không có
    A-->>F: 404
    F-->>B: Ẩn thông báo, báo lỗi
  else Quá hạn
    A-->>F: 410 undo_expired
    F-->>B: Báo vào Thùng rác để khôi phục
  else Không khôi phục nguyên trạng được
    A-->>F: 409
    F-->>B: Báo vào Thùng rác để khôi phục
  else Hợp lệ
    A->>D: Khôi phục cả lô, gắn lại liên kết, ghi nhật ký
    A-->>F: 204
    F-->>B: Tải lại phần vừa xóa
  end
```
