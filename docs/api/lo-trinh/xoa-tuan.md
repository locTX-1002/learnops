# DELETE /api/weeks/{id} – Xóa tuần

[TOC]

---
## Overview

Xóa một tuần. Tuần còn mục thì giao diện hỏi trước: chuyển các mục sang tuần khác (mặc định tuần trước) hay cho vào thùng rác cùng tuần. Trong một transaction (BR-23, TC-162): khóa dòng lộ trình trước bằng câu UPDATE tăng `structure_version` (hai lần xóa tuần trong cùng lộ trình, kể cả chuyển mục ngược chiều nhau, chạy lần lượt nên không kẹt chéo), rồi khóa tuần bị xóa và tuần đích `FOR UPDATE` theo id tăng dần (thêm, chuyển, khôi phục mục vào các tuần này phải chờ), xóa mềm tuần, chuyển hoặc xóa mềm mục (cùng một lô, nhớ tuần và vị trí cũ để hoàn tác), đánh số lại tuần sau, ghi nhật ký. Liên quan: FR-14, UC-04, TC-18a, TC-18b, TC-111. Mục bị xóa mềm theo tuần cũng gỡ liên kết ghi chú/lỗi như xóa mục: lưu `prev_item_id`, `unlinked_batch_id` để Hoàn tác gắn lại (TC-163).

## API Specification

| API        | URL             |
| ---------- | --------------- |
| DELETE     | /api/weeks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body; tham số trên query: `DELETE /api/weeks/{id}?itemsAction=move&targetWeekId=...&structureVersion=5`.

| Field            | Description                                  | Data Type | Examples        |
| ---------------- | -------------------------------------------- | --------- | --------------- |
| itemsAction      | Cách xử lý mục; bắt buộc khi tuần còn mục    | string?   | `move`, `trash` |
| targetWeekId     | Tuần nhận mục khi `move`                     | uuid?     | `1a2b3c4d...`   |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`             |

## Response sample

200 OK

```json
{
  "batchId": "b47a2c1d-0e9f-4a8b-7c6d-5e4f3a2b1c0d",
  "undoExpiresAt": "2026-12-18T10:00:10Z",
  "unlinkedNotes": 2,
  "unlinkedErrorLogs": 1,
  "structureVersion": 6,
  "roadmapPercent": 45
}
```

| Field          | Description                                        | Data Type | Examples               |
| -------------- | -------------------------------------------------- | --------- | ---------------------- |
| batchId        | Lô xóa, dùng để hoàn tác                           | uuid      | `b47a2c1d...`          |
| undoExpiresAt  | Hạn hoàn tác: 10 giây sau khi xóa, máy chủ tự kiểm | datetime  | `2026-12-18T10:00:10Z` |
| roadmapPercent | Phần trăm lộ trình sau khi xóa                     | int?      | `45`                   |
| unlinkedNotes     | Số ghi chú đã gỡ liên kết khi mục bị bỏ vào thùng rác (hiện trong thông báo Hoàn tác) | int | `2` |
| unlinkedErrorLogs | Số bản ghi lỗi đã gỡ liên kết                                | int | `1` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td><code>itemsAction</code> khác <code>move</code>/<code>trash</code>; tuần còn mục mà thiếu <code>itemsAction</code>; <code>move</code> mà thiếu <code>targetWeekId</code>, <code>targetWeekId</code> trùng tuần đang xóa, hoặc tuần đích không thuộc cùng lộ trình, đã ở thùng rác hay của người khác (cùng một câu báo, không lộ tồn tại)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "itemsAction": [
      "Tuần còn mục: chọn chuyển hoặc cho vào thùng rác."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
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
            <td>409</td>
            <td>Cấu trúc lộ trình vừa đổi ở nơi khác (BR-23): báo "lộ trình vừa thay đổi ở nơi khác" kèm nút Tải lại</td>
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
  s([Bắt đầu]) --> c0{"Tham số đúng dạng?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> u["Transaction: UPDATE roadmaps của tuần, tăng structureVersion<br/>nếu của mình, chưa xóa, phiên bản khớp (giữ khóa dòng)"] --> c1{"Cập nhật 1 dòng?"}
  c1 -- Không --> r["Hủy transaction, đọc lại tuần, lộ trình"] --> c2{"Còn, chưa xóa?"}
  c2 -- Không --> f404["Trả 404"] --> k
  c2 -- Có --> f409["Trả 409"] --> k
  c1 -- Có --> lk["Khóa FOR UPDATE tuần bị xóa và tuần đích<br/>theo id tăng dần"] --> c3{"Còn mục thì có itemsAction;<br/>tuần đích cùng lộ trình, chưa xóa?"}
  c3 -- Không --> f3["Hủy transaction, trả 400"] --> k
  c3 -- Có --> ok0["Xóa mềm tuần; chuyển mục (row_version + 1, lưu tuần và vị trí cũ)<br/>hoặc xóa mềm mục rồi gỡ liên kết ghi chú/lỗi, cùng lô"] --> ok1["Đánh số lại, tính lại %, ghi nhật ký"] --> ok2["Trả 200 + lô"] --> k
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
  N->>B: Xóa tuần, chọn chuyển mục sang tuần trước
  B->>F: DELETE /weeks/{id}?itemsAction=move...
  F->>A: DELETE /api/weeks/{id}
  alt Tham số sai dạng
    A-->>F: 400
    F-->>B: Mở lại hộp thoại chọn
  else Đúng dạng
    A->>D: BEGIN, UPDATE roadmaps SET structure_version + 1 (lộ trình của tuần) WHERE user_id, chưa xóa, structure_version = 5
    alt 0 dòng
      A->>D: ROLLBACK, đọc lại tuần, lộ trình
      alt Không có, đã xóa hoặc của người khác
        A-->>F: 404
        F-->>B: Báo không tìm thấy
      else Cấu trúc đã đổi
        A-->>F: 409
        F-->>B: Báo vừa thay đổi, nút Tải lại
      end
    else 1 dòng
      A->>D: SELECT weeks WHERE id IN (bị xóa, đích) AND user_id AND roadmap_id AND deleted_at IS NULL ORDER BY id FOR UPDATE
      alt Thiếu cách xử lý mục hoặc tuần đích không hợp lệ
        A->>D: ROLLBACK
        A-->>F: 400
        F-->>B: Mở lại hộp thoại chọn
      else Hợp lệ
        A->>D: Xóa mềm tuần, chuyển mục hoặc xóa mềm mục rồi gỡ liên kết ghi chú/lỗi, cùng lô, đánh số lại, ghi nhật ký, COMMIT
        A-->>F: 200 + batchId
        F-->>B: Tính lại %, thông báo Hoàn tác 10 giây
      end
    end
  end
```
