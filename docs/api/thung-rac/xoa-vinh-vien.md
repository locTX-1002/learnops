# DELETE /api/trash/{type}/{id} – Xóa vĩnh viễn

[TOC]

---
## Overview

Xóa cứng một dòng đang ở thùng rác ngay lập tức. Giao diện hỏi lại trước vì không quay lại được: hộp hỏi nêu tên và số tuần, số mục sẽ mất (`purgeWeekCount`, `purgeItemCount` ở [Danh sách thùng rác](danh-sach.md)), không bắt gõ lại tên. Lộ trình: xóa cứng cả tuần, mục và lịch sử của nó (BR-22). Chỉ nhận dòng đang hiện trong Thùng rác, tức dòng gốc của lô xóa: không xóa cứng nhầm dữ liệu đang dùng, và không xóa riêng được tuần, mục đi cùng lô của lộ trình hoặc tuần (404). Đợt 1 chưa có file đính kèm. Liên quan: FR-13, TC-63b, TC-187, TC-194.

- Chạy trong một transaction, khóa theo thứ tự chung (BR-23) để không đua với hoàn tác, khôi phục.
- Lộ trình: xóa lịch sử của nó trước, rồi ghi một dòng nhật ký `purged` có `roadmap_id` trống, nên dòng này không bị xóa theo.
- Tuần: xóa cứng cả mục còn thuộc tuần; mục đã chuyển sang tuần khác được giữ.
- Mục học: ghi chú, bản ghi lỗi được giữ, chỉ mất liên kết.

## API Specification

| API        | URL                    |
| ---------- | ---------------------- |
| DELETE     | /api/trash/{type}/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body. `type` trên URL: `roadmap`, `week`, `item`, `note`, `error-log`, `homework`.

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td><code>type</code> ngoài danh sách</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "type": [
      "Loại không hợp lệ."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Không có trong thùng rác (kể cả dữ liệu đang dùng), không phải dòng gốc của lô xóa, hoặc của người khác</td>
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
  s([Bắt đầu]) --> t{"type hợp lệ?"}
  t -- Không --> f400["Trả 400"] --> k([Kết thúc])
  t -- Có --> lk["Transaction: khóa theo thứ tự chung"] --> c0{"Đang hiện trong Thùng rác<br/>(dòng gốc của lô), của mình?"}
  c0 -- Không --> f0["Hủy transaction, trả 404"] --> k
  c0 -- Có --> ok0["Lộ trình: xóa lịch sử của nó trước.<br/>Xóa cứng dòng và các con"] --> ok1["Ghi nhật ký purged (loại, id, thời điểm;<br/>roadmap_id trống nếu là lộ trình), COMMIT, trả 204"] --> k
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
  alt type sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else type đúng
    A->>D: BEGIN, khóa theo thứ tự chung, đọc lại dòng
    alt Không có trong Thùng rác hoặc không phải dòng gốc của lô
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Hợp lệ
      A->>D: Xóa lịch sử (nếu là lộ trình), DELETE ... WHERE deleted_at IS NOT NULL, ghi nhật ký purged, COMMIT
      A-->>F: 204
      F-->>B: Bỏ dòng khỏi danh sách
    end
  end
```
