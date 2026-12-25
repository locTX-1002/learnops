# PATCH /api/roadmaps/{id} – Đổi tên lộ trình

[TOC]

---
## Overview

Đổi tên lộ trình. Đổi tên không phải thay đổi cấu trúc nên không kiểm `structureVersion`; hai nơi cùng đổi tên thì bản lưu sau thắng. Ghi nhật ký hoạt động với tên trước và sau. Tên mới trùng tên đang lưu thì trả 200 với `updatedAt` cũ, không ghi nhật ký và không đẩy lộ trình lên đầu danh sách. Liên quan: FR-14.

## API Specification

| API        | URL                |
| ---------- | ------------------ |
| PATCH      | /api/roadmaps/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "title": "Fullstack .NET 10 + Next.js"
}
```

| Field | Description          | Data Type | Examples                      |
| ----- | -------------------- | --------- | ----------------------------- |
| title | Tên mới, ≤ 200 ký tự sau khi cắt khoảng trắng hai đầu | string    | `Fullstack .NET 10 + Next.js` |

## Response sample

200 OK

```json
{
  "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "title": "Fullstack .NET 10 + Next.js",
  "updatedAt": "2026-12-18T10:00:00Z"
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
            <td>Tên rỗng hoặc quá 200 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "title": [
      "Tên tối đa 200 ký tự."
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
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0
  c0{"Tên hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Lộ trình của mình?"}
  c1 -- Không --> f1["Trả 404"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Tên khác tên đang lưu?"}
  c2 -- Không --> ok1
  c2 -- Có --> ok0
  ok0["Cập nhật tên, ghi nhật ký"] --> ok1
  ok1["Trả 200"] --> k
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
  N->>B: Sửa tên, rời ô
  B->>F: PATCH /roadmaps/{id}
  F->>A: PATCH /api/roadmaps/{id}
  alt Tên không hợp lệ
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Không phải của mình
    A->>D: UPDATE ... WHERE id AND user_id: 0 dòng
    A-->>F: 404
    F-->>B: Trang không tìm thấy
  else Trùng tên đang lưu
    A-->>F: 200, updatedAt cũ
    F-->>B: Giữ nguyên
  else Hợp lệ
    A->>D: UPDATE tên, ghi nhật ký
    A-->>F: 200
    F-->>B: Hiện tên mới
  end
```
