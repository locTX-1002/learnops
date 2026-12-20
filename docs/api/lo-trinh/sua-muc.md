# PATCH /api/items/{id} – Sửa mục học, đổi trạng thái

[TOC]

---
## Overview

Sửa tên, mô tả, link hoặc trạng thái (tích "xong" ở trang lộ trình hay ngay trên Tổng quan đều gọi API này). Kiểm phiên bản của **mục** (BR-23): hai nơi sửa hai mục khác nhau không xung đột. Trả phần trăm tuần và lộ trình mới để giao diện cập nhật ngay. Liên quan: FR-03, FR-14, UC-07, BR-21, TC-12, TC-15, TC-81, TC-123.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| PATCH      | /api/items/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "status": "done",
  "version": 3
}
```

| Field         | Description            | Data Type | Examples                      |
| ------------- | ---------------------- | --------- | ----------------------------- |
| title         | Tùy chọn, ≤ 200 ký tự  | string?   | `Quan hệ một-nhiều`           |
| descriptionMd | Tùy chọn               | string?   |                               |
| resourceUrl   | Tùy chọn, http/https   | string?   |                               |
| status        | Tùy chọn               | string?   | `todo`, `in_progress`, `done` |
| version       | Phiên bản mục đang giữ | int       | `3`                           |

## Response sample

200 OK

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "status": "done",
  "version": 4,
  "weekPercent": 100,
  "roadmapPercent": 46
}
```

| Field          | Description                                                | Data Type | Examples |
| -------------- | ---------------------------------------------------------- | --------- | -------- |
| weekPercent    | Phần trăm tuần sau thay đổi; `null` nếu tuần không còn mục | int?      | `50`     |
| roadmapPercent | Phần trăm lộ trình (BR-21)                                 | int       | `42`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Giá trị sai dạng, link không phải http/https, hoặc không gửi trường nào</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "status": [
      "Trạng thái không hợp lệ."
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
  s([Bắt đầu]) --> c0
  c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Mục của mình?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"version khớp?"}
  c2 -- Không --> f2["Trả 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Cập nhật, tăng version, ghi nhật ký (trước/sau)"] --> ok1
  ok1["Tính lại %"] --> ok2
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
  N->>B: Tích Xong
  B->>F: PATCH /items/{id}
  F->>A: PATCH /api/items/{id}
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Bỏ tích, báo lỗi
  else Không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Phiên bản lệch
    A->>D: UPDATE ... WHERE row_version = 3: 0 dòng
    A-->>F: 409
    F-->>B: Báo vừa thay đổi, nút Tải lại
  else Hợp lệ
    A->>D: UPDATE status, row_version + 1, ghi nhật ký
    A-->>F: 200 + % mới
    F-->>B: Cập nhật % tuần và lộ trình
  end
```
