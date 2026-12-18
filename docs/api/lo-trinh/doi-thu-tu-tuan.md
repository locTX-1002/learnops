# POST /api/weeks/{id}/move – Đổi thứ tự tuần

[TOC]

---
## Overview

Chuyển tuần lên/xuống (nút lên/xuống dùng được bằng bàn phím và điện thoại; kéo thả để đợt 3). Thay đổi cấu trúc nên kiểm `structureVersion` và đánh số lại. Liên quan: FR-14, TC-16, TC-17.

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
| weeks | Thứ tự mới của mọi tuần trong lộ trình | array     |          |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Vị trí nhỏ hơn 1 hoặc lớn hơn số tuần</td>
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
  s([Bắt đầu]) --> c0
  c0{"Vị trí hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Tuần của mình?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"structureVersion khớp?"}
  c2 -- Không --> f2["Trả 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Đổi vị trí, đánh số lại"] --> ok1
  ok1["Tăng structureVersion, ghi nhật ký"] --> ok2
  ok2["Trả 200"] --> k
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
  alt Vị trí sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else Không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Cấu trúc đã đổi
    A->>D: UPDATE roadmaps ... WHERE structure_version = 5: 0 dòng
    A-->>F: 409
    F-->>B: Báo vừa thay đổi, nút Tải lại
  else Hợp lệ
    A->>D: Đổi position, tăng structure_version
    A-->>F: 200 + thứ tự mới
    F-->>B: Hiện thứ tự mới
  end
```
