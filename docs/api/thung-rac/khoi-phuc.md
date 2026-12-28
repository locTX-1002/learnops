# POST /api/trash/{type}/{id}/restore – Khôi phục

[TOC]

---
## Overview

Khôi phục một dòng đang hiện trong Thùng rác (dòng gốc của lô xóa). Tuần, mục đi cùng lô của lộ trình hoặc tuần không khôi phục riêng được (404), giống [Xóa vĩnh viễn](xoa-vinh-vien.md). Lộ trình: khôi phục cả tuần và mục cùng lô; liên kết ghi chú/lỗi đã gỡ **không** tự gắn lại. Mục học mà tuần cũng trong thùng rác: đưa về cuối tuần liền trước gần nhất còn tồn tại (không có thì tuần liền sau gần nhất); lộ trình không còn tuần nào thì từ chối (409 `week_required`), không tự tạo tuần; lộ trình cũng trong thùng rác thì báo "khôi phục lộ trình trước". Khóa dòng tuần nhận mục để không đưa mục vào tuần đang bị xóa (BR-23, TC-162). Liên quan: FR-13, FR-14, TC-18b, TC-62, TC-88, TC-193, TC-195.

- Thứ tự khóa (BR-23, tính cả dòng đã xóa mềm): lộ trình → tuần → mục. Chỉ bỏ `deleted_at`, `deleted_batch_id` của các dòng cùng lô với dòng được khôi phục.
- Tuần: khôi phục cả các mục vào thùng rác cùng nó (TC-18b), tăng `structure_version`; mục đã chuyển sang tuần khác lúc xóa thì ở lại tuần mới.
- Chọn tuần nhận mục sau khi khóa lộ trình: tuần chưa xóa có `position` lớn nhất trong số **nhỏ hơn** `position` của tuần đã xóa; không có thì tuần chưa xóa có `position` nhỏ nhất. Không dùng `<=` vì xóa tuần xong các tuần sau dồn lên, tuần liền sau mang đúng số của tuần đã xóa.
- Vị trí: tuần đứng cuối lộ trình, mục đứng cuối tuần nhận nó (vòng 25). Chỉ Hoàn tác trong hạn mới trả về vị trí cũ. Mục khôi phục cùng tuần giữ thứ tự với nhau.
- Bài tập xóa riêng: về đúng tuần của nó; tuần đã có bài tập khác thì 409 `homework_exists` (TC-223). Tuần hoặc lộ trình đang ở thùng rác thì bài tập không hiện và trả 404.
- Khôi phục tuần, mục hoặc bài tập đổi `updated_at` của lộ trình (BR-21).
- Ghi chú, bản ghi lỗi còn gắn mục học thì khóa dòng mục trước (`FOR SHARE OF items`; mục, tuần và lộ trình chứa nó đều của mình, chưa xóa); không khóa được thì bỏ liên kết (TC-165).

## API Specification

| API        | URL                            |
| ---------- | ------------------------------ |
| POST       | /api/trash/{type}/{id}/restore |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body. `type` trên URL: `roadmap`, `week`, `item`, `note`, `error-log`, `homework`.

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
            <td>Không có trong thùng rác (đã khôi phục, đã xóa hẳn), không phải dòng gốc của lô xóa, hoặc của người khác</td>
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
            <td>409</td>
            <td>Khôi phục mục khi lộ trình không còn tuần nào: thêm hoặc khôi phục một tuần trước</td>
<td>

```json
{
  "title": "Lộ trình chưa có tuần nào để nhận mục này",
  "status": 409,
  "code": "week_required",
  "traceId": "00-4bf9...-01"
}
```

</td>
        </tr>
        <tr>
            <td>409</td>
            <td>Tuần đã có bài tập khác</td>
<td>

```json
{
  "title": "Tuần này đã có bài tập",
  "status": 409,
  "code": "homework_exists",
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
  t -- Có --> lk["Transaction: khóa lộ trình → tuần → mục;<br/>ghi chú, lỗi: khóa mục đang gắn rồi khóa dòng"] --> c0{"Đang hiện trong Thùng rác<br/>(dòng gốc của lô), của mình?"}
  c0 -- Không --> f0["Hủy transaction, trả 404"] --> k
  c0 -- Có --> n{"Là ghi chú, lỗi?"}
  n -- Có --> n1["Bỏ deleted_at;<br/>mục không dùng được thì bỏ liên kết"] --> ok1
  n -- Không --> c1{"Lộ trình cha còn trong thùng rác?"}
  c1 -- Có --> f1["Hủy transaction, trả 409 parent_in_trash"] --> k
  c1 -- Không --> c2{"Là mục mà lộ trình<br/>không còn tuần nào?"}
  c2 -- Có --> f2["Hủy transaction, trả 409 week_required"] --> k
  c2 -- Không --> c3{"Là bài tập mà tuần<br/>đã có bài khác?"}
  c3 -- Có --> f3["Hủy transaction, trả 409 homework_exists"] --> k
  c3 -- Không --> ok0["Bỏ deleted_at cùng lô, đặt tuần hoặc mục về cuối,<br/>đổi updated_at lộ trình nếu là tuần, mục"] --> ok1["Ghi nhật ký, COMMIT, trả 200"] --> k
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
  alt type sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else type đúng
    A->>D: BEGIN, khóa theo thứ tự chung (ghi chú, lỗi: khóa mục đang gắn FOR SHARE trước), đọc lại dòng
    alt Không có trong Thùng rác hoặc không phải dòng gốc của lô
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo không tìm thấy, tải lại danh sách
    else Lộ trình cha còn trong thùng rác
      A->>D: ROLLBACK
      A-->>F: 409 parent_in_trash
      F-->>B: Báo khôi phục lộ trình trước, chỉ tới dòng đó
    else Là mục mà lộ trình không còn tuần nào
      A->>D: ROLLBACK
      A-->>F: 409 week_required
      F-->>B: Báo thêm hoặc khôi phục một tuần trước
    else Là bài tập mà tuần đã có bài khác
      A->>D: ROLLBACK
      A-->>F: 409 homework_exists
      F-->>B: Báo tuần đã có bài tập
    else Hợp lệ
      A->>D: Bỏ deleted_at cùng lô, đặt tuần hoặc mục về cuối, bỏ liên kết nếu mục đã xóa, ghi nhật ký, COMMIT
      A-->>F: 200
      F-->>B: Bỏ dòng khỏi thùng rác, báo đã khôi phục
    end
  end
```
