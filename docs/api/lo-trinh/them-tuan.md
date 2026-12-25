# POST /api/roadmaps/{id}/weeks – Thêm tuần

[TOC]

---
## Overview

Thêm tuần vào cuối hoặc chèn vào giữa; các tuần sau tự đánh số lại, tên riêng của tuần không đổi. Là thay đổi cấu trúc nên kiểm `structureVersion` của lộ trình (BR-23) và tăng nó lên 1. Liên quan: FR-14, TC-16, TC-81b, TC-168, TC-169. Đánh số lại chỉ đổi `position`, không tăng `version` của tuần, nên nơi khác đang đổi tên tuần đó không bị 409.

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
| name             | Tên riêng của tuần, tùy chọn, ≤ 100 ký tự sau khi cắt khoảng trắng hai đầu; rỗng thì lưu `null`| string?   | `Docker` |
| position         | Vị trí chèn (1 = đầu); bỏ trống là thêm cuối | int?      | `3`      |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`      |

## Response sample

201 Created (header `Location: /api/weeks/{id}`)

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
            <td>Tên quá 100 ký tự, vị trí ngoài khoảng, thiếu <code>structureVersion</code> hoặc số âm</td>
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
  s([Bắt đầu]) --> c0{"Đúng dạng? (tên ≤ 100,<br/>position ≥ 1 nếu có,<br/>có structureVersion)"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> u["Transaction: UPDATE roadmaps tăng structureVersion,<br/>đổi updated_at nếu của mình, chưa xóa, phiên bản khớp (giữ khóa dòng)"] --> c1{"Cập nhật 1 dòng?"}
  c1 -- Không --> r["Hủy transaction, đọc lại lộ trình"] --> c2{"Còn, chưa xóa?"}
  c2 -- Không --> f404["Trả 404"] --> k
  c2 -- Có --> f409["Trả 409"] --> k
  c1 -- Có --> c3{"position ≤ số tuần + 1?"}
  c3 -- Không --> f3["Hủy transaction, trả 400"] --> k
  c3 -- Có --> ok0["Chèn tuần, đánh số lại tuần sau, ghi nhật ký"] --> ok1["Trả 201"] --> k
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
  alt Sai dạng
    A-->>F: 400
    F-->>B: Báo lỗi
  else Đúng dạng
    A->>D: BEGIN, UPDATE roadmaps SET structure_version + 1, updated_at WHERE id, user_id, deleted_at IS NULL, structure_version = 5
    alt 0 dòng
      A->>D: ROLLBACK, đọc lại lộ trình theo id + user_id
      alt Không có, đã xóa hoặc của người khác
        A-->>F: 404
        F-->>B: Báo không tìm thấy
      else Còn, phiên bản đã đổi
        A-->>F: 409
        F-->>B: Báo lộ trình vừa thay đổi, nút Tải lại, giữ phần đang nhập
      end
    else 1 dòng, position ngoài khoảng
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo lỗi
    else 1 dòng, hợp lệ
      A->>D: Đánh số lại tuần sau (không tăng row_version), chèn tuần, ghi nhật ký, COMMIT
      A-->>F: 201 + Location
      F-->>B: Hiện tuần mới
    end
  end
```
