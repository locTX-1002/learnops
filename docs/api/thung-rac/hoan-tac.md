# POST /api/trash/batches/{batchId}/undo – Hoàn tác xóa

[TOC]

---
## Overview

Nút Hoàn tác trên thông báo sau khi xóa. Khôi phục **cả lô** (lộ trình kèm tuần và mục; xóa tuần thì đưa mục đã chuyển về tuần cũ, vị trí cũ) và gắn lại liên kết ghi chú/lỗi đã gỡ (`UPDATE ... SET item_id = prev_item_id` rồi xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at`, chỉ với ghi chú, lỗi có `unlinked_batch_id` bằng lô này, chưa xóa và còn `prev_item_id`; ghi chú, lỗi đã đổi mục hoặc bị xóa riêng trong lúc chờ thì đã được xóa trắng các cột này nên không bị kéo về; ghi chú, lỗi bị xóa trong lô thì có `deleted_batch_id`). Khôi phục từ Thùng rác sau khi quá hạn hoàn tác thì không gắn lại (FR-13). Máy chủ tự kiểm hạn 10 giây, cộng 5 giây bù độ trễ mạng; thông báo dừng đếm khi rê chuột chỉ là ở trình duyệt. Gọi lại khi lô đã hoàn tác trả 204 (idempotent); nhận ra bằng dòng nhật ký hoạt động ghi lúc hoàn tác, có mã lô và `via: "undo"` ([mẫu nhật ký](../README.md#quy-ước-chung)). Chỉ tìm trong 24 giờ gần nhất để dùng index `(user_id, occurred_at)`; cũ hơn, hoặc lô đã khôi phục từ Thùng rác, đã xóa vĩnh viễn thì trả 404. Khóa xong phải kiểm lại dòng này: bấm đúp thì lần sau chờ khóa, thấy lô đã hoàn tác và trả 204. Hạn hoàn tác tính theo lúc nhận request, không tính thời gian chờ khóa. Liên quan: FR-13, UC-04 A2, UC-06, TC-61, TC-117, TC-118, TC-163, TC-192, TC-198, TC-199. Khóa theo thứ tự chung (BR-23): lộ trình → tuần (id tăng dần) `FOR UPDATE` → mục → ghi chú, lỗi; tuần hoặc lộ trình chứa mục đã bị xóa ở thao tác khác thì không hoàn tác được (409 `undo_conflict`).

- **Lộ trình:** bỏ `deleted_at`, `deleted_batch_id` đúng các tuần, mục cùng lô; con đã xóa ở lô trước vẫn ở thùng rác.
- **Tuần:** chỉ hoàn tác khi `structure_version` của lộ trình vẫn bằng số ghi trong nhật ký lúc xóa tuần; khác (đã thêm, xóa hoặc đổi thứ tự tuần) thì trả 409 `undo_conflict`. Hợp lệ thì tăng `structure_version`, đổi `updated_at` của lộ trình; các tuần đứng từ vị trí cũ trở đi lùi một số. Mục đã chuyển mà chưa xóa, còn `moved_batch_id` bằng lô này thì về tuần cũ theo `prev_position`, `version` + 1, xóa trắng ba cột chờ hoàn tác; đánh số lại tuần đã nhận tạm. Khóa cả tuần bị xóa và các tuần đang giữ mục có `moved_batch_id` bằng lô này, theo id tăng dần.
  - Mục đã sửa nội dung hoặc trạng thái ở tab khác vẫn về tuần cũ và giữ bản đã sửa.
  - Mục đã được chuyển đi hoặc xóa riêng trong lúc chờ (đã xóa trắng `moved_batch_id`) thì giữ nguyên chỗ mới; các mục về tuần cũ được đánh số liền nhau theo thứ tự cũ (TC-198).
- **Mục học:** đặt lại ở vị trí cũ, nhưng không quá số mục đang có + 1. Mục khác cùng tuần có thể đã bị xóa hoặc chuyển đi trong lúc chờ, giữ nguyên số cũ sẽ để hở vị trí (TC-199). Các mục đứng từ vị trí đó trở đi lùi một số, đổi `updated_at` của lộ trình.
- **Ghi chú, bản ghi lỗi:** còn gắn mục học thì khóa dòng mục trước (`FOR SHARE OF items`; mục, tuần và lộ trình chứa nó đều của mình, chưa xóa); không khóa được thì bỏ liên kết, để không ghi chú nào đang dùng trỏ vào mục đã xóa (TC-165).
- Đánh số lại không tăng `version` của tuần, mục khác. Gắn lại liên kết chỉ áp với dòng của mình đang có `item_id` trống và `prev_item_id` thuộc các mục vừa khôi phục; không đổi `updated_at`, `version` của ghi chú, lỗi.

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
            <td>Không đưa về nguyên trạng được: cấu trúc lộ trình đã đổi sau khi xóa tuần (thêm, xóa, đổi thứ tự tuần), hoặc tuần/lộ trình chứa mục vừa xóa đã bị xóa ở thao tác khác. Khôi phục từ Thùng rác</td>
<td>

```json
{
  "title": "Không hoàn tác được vì lộ trình đã thay đổi",
  "status": 409,
  "code": "undo_conflict",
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
  s([Bắt đầu]) --> c1{"Lô đã hoàn tác<br/>trong 24 giờ qua?"}
  c1 -- Có --> f1["Trả 204"] --> k([Kết thúc])
  c1 -- Không --> c0{"Còn dòng thuộc lô này,<br/>của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k
  c0 -- Có --> c2{"Còn trong hạn (10 + 5 giây)?"}
  c2 -- Không --> f2["Trả 410"] --> k
  c2 -- Có --> l{"Lô của ghi chú, lỗi?"}
  l -- Có --> ln["Transaction: khóa mục đang gắn FOR SHARE,<br/>rồi khóa ghi chú, lỗi"] --> d1{"Lô vừa được hoàn tác<br/>ở request khác?"}
  d1 -- Có --> f4
  d1 -- Không --> n1["Bỏ deleted_at;<br/>mục không dùng được thì bỏ liên kết"] --> ok1
  l -- Không --> lk["Transaction: khóa lộ trình → tuần (id tăng dần)<br/>FOR UPDATE → mục"] --> c4{"Lô vừa được hoàn tác<br/>ở request khác?"}
  c4 -- Có --> f4["Hủy transaction, trả 204"] --> k
  c4 -- Không --> c3{"Tuần, lộ trình cha còn;<br/>cấu trúc chưa đổi?"}
  c3 -- Không --> f3["Hủy transaction, trả 409 undo_conflict"] --> k
  c3 -- Có --> ok0["Bỏ deleted_at đúng lô, trả mục về tuần cũ, đánh số lại,<br/>gắn lại liên kết (chưa xóa, còn prev_item_id)"] --> ok1["Ghi nhật ký, COMMIT, trả 204"] --> k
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
  alt Lô đã hoàn tác trong 24 giờ qua
    A-->>F: 204
    F-->>B: Tải lại phần vừa xóa
  else Lô không có
    A-->>F: 404
    F-->>B: Ẩn thông báo, báo lỗi
  else Quá hạn
    A-->>F: 410 undo_expired
    F-->>B: Báo vào Thùng rác để khôi phục
  else Trong hạn, lô của ghi chú hoặc lỗi
    A->>D: BEGIN, khóa mục đang gắn FOR SHARE, khóa ghi chú, lỗi, kiểm lại lô đã hoàn tác chưa
    A->>D: Chưa hoàn tác: bỏ deleted_at, bỏ liên kết nếu mục không dùng được, ghi nhật ký, COMMIT
    A-->>F: 204
    F-->>B: Tải lại phần vừa xóa
  else Trong hạn, lô của lộ trình, tuần hoặc mục
    A->>D: BEGIN, khóa lộ trình → tuần (id tăng dần) FOR UPDATE → mục
    A->>D: Kiểm lại lô đã hoàn tác chưa
    alt Request khác vừa hoàn tác xong
      A->>D: ROLLBACK
      A-->>F: 204
      F-->>B: Tải lại phần vừa xóa
    else Tuần/lộ trình cha đã bị xóa hoặc cấu trúc đã đổi
      A->>D: ROLLBACK
      A-->>F: 409 undo_conflict
      F-->>B: Báo vào Thùng rác để khôi phục
    else Hợp lệ
      A->>D: Khôi phục cả lô, đánh số lại, gắn lại liên kết còn hợp lệ, ghi nhật ký, COMMIT
      A-->>F: 204
      F-->>B: Tải lại phần vừa xóa
    end
  end
```
