# DELETE /api/trash/{type}/{id} – Xóa vĩnh viễn

[TOC]

---
## Overview

Xóa cứng một dòng đang ở thùng rác ngay lập tức (giao diện hỏi lại trước vì không quay lại được). Lộ trình: xóa cứng cả tuần, mục và lịch sử của nó (BR-22). Chỉ nhận dòng đang trong thùng rác, nên không thể xóa cứng nhầm dữ liệu đang dùng. Đợt 1 chưa có file đính kèm. Liên quan: FR-13, TC-63b.

## API Specification

| API        | URL                    |
| ---------- | ---------------------- |
| DELETE     | /api/trash/{type}/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body. `type` trên URL: `roadmap`, `week`, `item`, `note`, `error-log`.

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
            <td>Không có trong thùng rác (kể cả dữ liệu đang dùng) hoặc của người khác</td>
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
  c0{"Có trong thùng rác, của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Xóa cứng (kèm con và lịch sử nếu là lộ trình)"] --> ok1
  ok1["Ghi nhật ký (loại, id, thời điểm), trả 204"] --> k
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
  N->>B: Bấm Xóa vĩnh viễn, xác nhận
  B->>F: DELETE /trash/{type}/{id}
  F->>A: DELETE /api/trash/{type}/{id}
  alt Không có trong thùng rác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có
    A->>D: DELETE ... WHERE deleted_at IS NOT NULL, ghi nhật ký
    A-->>F: 204
    F-->>B: Bỏ dòng khỏi danh sách
  end
```
