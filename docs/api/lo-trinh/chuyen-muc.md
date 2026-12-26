# POST /api/items/{id}/move – Chuyển mục sang tuần khác, đổi thứ tự

[TOC]

---
## Overview

Menu "Chuyển sang tuần…" và nút lên/xuống trong menu "⋯" của mục (dùng được bằng bàn phím, trình đọc màn hình, điện thoại; kéo thả đợt 3). Tuần đích phải cùng lộ trình. Kiểm phiên bản của mục, khóa dòng tuần đích để không chuyển vào tuần đang bị xóa (BR-23, TC-162).

- Thứ tự khóa: lộ trình `FOR NO KEY UPDATE`, đọc lại tuần hiện tại của mục, rồi tuần nguồn và tuần đích `FOR UPDATE` theo id tăng dần, rồi mục `FOR UPDATE`. Không khóa lộ trình `FOR SHARE` vì sau đó phải đổi `updated_at` của nó (BR-21), hai request cùng lúc sẽ kẹt chéo.
- Lộ trình, tuần nguồn hoặc mục không còn thì 404; mục đang đứng đúng tuần và vị trí yêu cầu thì trả 200, không ghi DB, kể cả khi phiên bản đã cũ (TC-190); phiên bản mục lệch thì 409; tuần đích hoặc vị trí sai thì 400.
- Vị trí hợp lệ: 1 đến số mục của tuần khi giữ nguyên tuần, 1 đến số mục của tuần đích + 1 khi sang tuần khác.
- Đánh số lại hai tuần không tăng `version` và không đổi `updated_at` của các mục khác.

 Liên quan: FR-14, UC-07 A1, TC-17.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| POST       | /api/items/{id}/move |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "targetWeekId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 1,
  "version": 3
}
```

| Field        | Description                                              | Data Type | Examples      |
| ------------ | -------------------------------------------------------- | --------- | ------------- |
| targetWeekId | Tuần đích (cùng lộ trình); bỏ trống là giữ tuần hiện tại | uuid?     | `1a2b3c4d...` |
| position     | Vị trí trong tuần đích (1 = đầu)                         | int       | `1`           |
| version      | Phiên bản mục                                            | int       | `3`           |

## Response sample

200 OK

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "weekId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 1,
  "version": 4,
  "sourceWeekPercent": 0,
  "targetWeekPercent": 50
}
```

| Field             | Description                                                      | Data Type | Examples |
| ----------------- | ---------------------------------------------------------------- | --------- | -------- |
| sourceWeekPercent | Phần trăm tuần nguồn sau khi chuyển; `null` khi tuần không còn mục (BR-21); bằng `targetWeekPercent` khi chuyển trong cùng tuần | int?      | `0`      |
| targetWeekPercent | Phần trăm tuần đích                                              | int       | `50`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu <code>position</code> hoặc vị trí ngoài khoảng; thiếu <code>version</code> hoặc số âm; <code>targetWeekId</code> không phải UUID, không có, khác lộ trình, ở thùng rác hoặc của người khác (cùng một câu báo, không lộ tồn tại)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "targetWeekId": [
      "Tuần đích phải cùng lộ trình."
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
            <td>Phiên bản gửi lên đã cũ (nơi khác vừa sửa)</td>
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
  s([Bắt đầu]) --> c0{"position ≥ 1, version ≥ 0,<br/>targetWeekId đúng dạng?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> rd["Đọc mục: của mình, chưa xóa"] --> c1{"Có?"}
  c1 -- Không --> f1["Trả 404"] --> k
  c1 -- Có --> lk["Transaction: khóa lộ trình FOR NO KEY UPDATE, đọc lại tuần của mục,<br/>khóa tuần nguồn và đích theo id tăng dần, rồi mục"] --> c4{"Lộ trình, tuần nguồn,<br/>mục còn?"}
  c4 -- Không --> f404["Hủy transaction, trả 404"] --> k
  c4 -- Có --> c5{"Đang đúng tuần<br/>và vị trí yêu cầu?"}
  c5 -- Có --> ok3["Hủy transaction, trả 200,<br/>phiên bản hiện tại"] --> k
  c5 -- Không --> c3{"version khớp?"}
  c3 -- Không --> f409["Hủy transaction, trả 409"] --> k
  c3 -- Có --> c2{"Tuần đích cùng lộ trình, chưa xóa,<br/>position trong khoảng?"}
  c2 -- Không --> f2["Hủy transaction, trả 400"] --> k
  c2 -- Có --> ok0["Chuyển mục (version + 1), đánh số lại hai tuần,<br/>xóa trắng moved_batch_id, prev_week_id, prev_position;<br/>đổi updated_at lộ trình, ghi nhật ký"] --> ok1["Trả 200 + % hai tuần"] --> k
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
  N->>B: Chọn Chuyển sang tuần 3
  B->>F: POST /items/{id}/move
  F->>A: POST /api/items/{id}/move
  alt Vị trí, phiên bản hoặc targetWeekId sai dạng
    A-->>F: 400
    F-->>B: Báo lỗi
  else Không có mục (hoặc của người khác, đã xóa)
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Có mục
    A->>D: BEGIN, khóa roadmaps FOR NO KEY UPDATE, đọc lại tuần của mục
    A->>D: Khóa weeks (nguồn, đích) theo id tăng dần FOR UPDATE, rồi khóa mục
    alt Lộ trình, tuần nguồn hoặc mục không còn
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Đang đúng tuần và vị trí yêu cầu
      A->>D: ROLLBACK
      A-->>F: 200, phiên bản hiện tại
      F-->>B: Giữ nguyên thứ tự
    else Phiên bản mục đã đổi
      A->>D: ROLLBACK
      A-->>F: 409
      F-->>B: Báo vừa thay đổi, nút Tải lại
    else Tuần đích không hợp lệ hoặc vị trí ngoài khoảng
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo lỗi
    else Hợp lệ
      A->>D: Chuyển mục (row_version + 1), đánh số lại hai tuần, xóa trắng dữ liệu chờ hoàn tác, đổi roadmaps.updated_at, ghi nhật ký, COMMIT
      A-->>F: 200 + % hai tuần
      F-->>B: Hiện mục ở tuần mới
    end
  end
```
