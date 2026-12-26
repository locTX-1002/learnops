# POST /api/weeks/{id}/move – Đổi thứ tự tuần

[TOC]

---
## Overview

Chuyển tuần lên/xuống (nút lên/xuống dùng được bằng bàn phím và điện thoại; kéo thả để đợt 3). Thay đổi cấu trúc nên kiểm `structureVersion`, đổi `updated_at` của lộ trình (BR-21) và đánh số lại. Đánh số lại chỉ đổi `position`, không tăng `version` của tuần nào, nên nơi khác đang đổi tên tuần không bị 409. Tuần đang đứng đúng vị trí yêu cầu thì trả 200 với `structureVersion` hiện tại, không ghi DB, kể cả khi `structureVersion` gửi lên đã cũ (BR-23). Liên quan: FR-14, TC-16, TC-17, TC-180, TC-190.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| POST       | /api/weeks/{id}/move |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "position": 1,
  "structureVersion": 5
}
```

| Field            | Description                                  | Data Type | Examples |
| ---------------- | -------------------------------------------- | --------- | -------- |
| position         | Vị trí mới (1 = đầu)                         | int       | `1`      |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`      |

## Response sample

200 OK

```json
{
  "structureVersion": 6,
  "weeks": [
    {
      "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
      "position": 1
    },
    {
      "id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "position": 2
    }
  ]
}
```

| Field | Description                            | Data Type | Examples |
| ----- | -------------------------------------- | --------- | -------- |
| structureVersion | Phiên bản cấu trúc mới | int | `6` |
| weeks | Mọi tuần chưa xóa của lộ trình, theo `position` tăng dần | array     |          |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu <code>position</code>, nhỏ hơn 1 hoặc lớn hơn số tuần; thiếu <code>structureVersion</code> hoặc số âm</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "position": [
      "Vị trí ngoài khoảng."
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
  s([Bắt đầu]) --> c0{"position ≥ 1,<br/>structureVersion ≥ 0?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> u["Transaction: khóa lộ trình của tuần FOR NO KEY UPDATE,<br/>đọc lại tuần"] --> c1{"Tuần, lộ trình của mình,<br/>chưa xóa?"}
  c1 -- Không --> f404["Hủy transaction, trả 404"] --> k
  c1 -- Có --> c2{"Đang đúng vị trí yêu cầu?"}
  c2 -- Có --> ok2["Hủy transaction, trả 200,<br/>thứ tự và phiên bản hiện tại"] --> k
  c2 -- Không --> c4{"structureVersion khớp?"}
  c4 -- Không --> f409["Hủy transaction, trả 409"] --> k
  c4 -- Có --> c3{"position ≤ số tuần?"}
  c3 -- Không --> f3["Hủy transaction, trả 400"] --> k
  c3 -- Có --> ok0["Đổi vị trí, đánh số lại, tăng structureVersion,<br/>đổi updated_at lộ trình, ghi nhật ký"] --> ok1["Trả 200"] --> k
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
  N->>B: Bấm Lên ở menu tuần
  B->>F: POST /weeks/{id}/move
  F->>A: POST /api/weeks/{id}/move
  alt Vị trí hoặc phiên bản sai dạng
    A-->>F: 400
    F-->>B: Báo lỗi
  else Đúng dạng
    A->>D: BEGIN, SELECT roadmaps (lộ trình của tuần) theo user_id, chưa xóa FOR NO KEY UPDATE, đọc lại tuần
    alt Tuần hoặc lộ trình không có, đã xóa hoặc của người khác
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Đang đúng vị trí yêu cầu
      A->>D: ROLLBACK
      A-->>F: 200 + thứ tự, phiên bản hiện tại
      F-->>B: Hiện thứ tự
    else Cấu trúc đã đổi
      A->>D: ROLLBACK
      A-->>F: 409
      F-->>B: Báo vừa thay đổi, nút Tải lại
    else Vị trí quá số tuần
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo lỗi
    else Hợp lệ
      A->>D: Đổi position, đánh số lại, structure_version + 1, updated_at, ghi nhật ký, COMMIT
      A-->>F: 200 + thứ tự mới
      F-->>B: Hiện thứ tự mới
    end
  end
```
