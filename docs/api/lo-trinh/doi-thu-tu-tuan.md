# POST /api/weeks/{id}/move – Đổi thứ tự tuần

[TOC]

---
## Overview

Chuyển tuần lên/xuống (nút lên/xuống dùng được bằng bàn phím và điện thoại; kéo thả để đợt 3). Thay đổi cấu trúc nên kiểm `structureVersion`, đổi `updated_at` của lộ trình (BR-21) và đánh số lại. Đánh số lại chỉ đổi `position`, không tăng `version` của tuần nào, nên nơi khác đang đổi tên tuần không bị 409. Liên quan: FR-14, TC-16, TC-17.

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
  c0 -- Có --> u["Transaction: UPDATE roadmaps của tuần, tăng structureVersion, đổi updated_at<br/>nếu của mình, chưa xóa, phiên bản khớp (giữ khóa dòng)"] --> c1{"Cập nhật 1 dòng?"}
  c1 -- Không --> r["Hủy transaction, đọc lại tuần, lộ trình"] --> c2{"Còn, chưa xóa?"}
  c2 -- Không --> f404["Trả 404"] --> k
  c2 -- Có --> f409["Trả 409"] --> k
  c1 -- Có --> c3{"position ≤ số tuần?"}
  c3 -- Không --> f3["Hủy transaction, trả 400"] --> k
  c3 -- Có --> ok0["Đổi vị trí, đánh số lại, ghi nhật ký"] --> ok1["Trả 200"] --> k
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
    A->>D: BEGIN, UPDATE roadmaps SET structure_version + 1, updated_at (lộ trình của tuần) WHERE user_id, chưa xóa, structure_version = 5
    alt 0 dòng
      A->>D: ROLLBACK, đọc lại tuần và lộ trình (deleted_at, structure_version) theo id + user_id
      alt Không có, đã xóa hoặc của người khác
        A-->>F: 404
        F-->>B: Báo không tìm thấy
      else Còn, phiên bản đã đổi
        A-->>F: 409
        F-->>B: Báo vừa thay đổi, nút Tải lại
      end
    else 1 dòng, vị trí quá số tuần
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo lỗi
    else 1 dòng, hợp lệ
      A->>D: Đổi position, đánh số lại, ghi nhật ký, COMMIT
      A-->>F: 200 + thứ tự mới
      F-->>B: Hiện thứ tự mới
    end
  end
```
