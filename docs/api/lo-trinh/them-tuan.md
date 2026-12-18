# POST /api/roadmaps/{id}/weeks – Thêm tuần

[TOC]

---
## Overview

Thêm tuần vào cuối hoặc chèn vào giữa; các tuần sau tự đánh số lại, tên riêng của tuần không đổi. Là thay đổi cấu trúc nên kiểm `structureVersion` của lộ trình (BR-23) và tăng nó lên 1. Liên quan: FR-14, TC-16, TC-20.

## API Specification

| API        | URL                      |
| ---------- | ------------------------ |
| POST       | /api/roadmaps/{id}/weeks |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "name": "Docker",
  "position": 3,
  "structureVersion": 5
}
```

| Field            | Description                                  | Data Type | Examples |
| ---------------- | -------------------------------------------- | --------- | -------- |
| name             | Tên riêng của tuần, tùy chọn, ≤ 100 ký tự    | string?   | `Docker` |
| position         | Vị trí chèn (1 = đầu); bỏ trống là thêm cuối | int?      | `3`      |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`      |

## Response sample

201 Created

```json
{
  "id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 3,
  "name": "Docker",
  "version": 0,
  "structureVersion": 6
}
```

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên quá 100 ký tự hoặc vị trí ngoài khoảng</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "name": [
      "Tên tuần tối đa 100 ký tự."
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
  c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Lộ trình của mình?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"structureVersion khớp?"}
  c2 -- Không --> f2["Trả 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Chèn tuần, đánh số lại tuần sau"] --> ok1
  ok1["Tăng structureVersion, ghi nhật ký"] --> ok2
  ok2["Trả 201"] --> k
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
  N->>B: Bấm Thêm tuần
  B->>F: POST /roadmaps/{id}/weeks
  F->>A: POST /api/roadmaps/{id}/weeks
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else Không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Cấu trúc đã đổi ở nơi khác
    A->>D: UPDATE roadmaps ... WHERE structure_version = 5: 0 dòng
    A-->>F: 409 version_conflict
    F-->>B: Báo lộ trình vừa thay đổi, nút Tải lại, giữ phần đang nhập
  else Hợp lệ
    A->>D: Chèn tuần, đánh số lại, tăng structure_version
    A-->>F: 201
    F-->>B: Hiện tuần mới
  end
```
