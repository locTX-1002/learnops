# PATCH /api/weeks/{id} – Đổi tên tuần

[TOC]

---
## Overview

Đổi tên riêng của tuần, kiểm phiên bản của **tuần** (không phải cả lộ trình), nên hai nơi sửa hai tuần khác nhau không xung đột. Đổi tên tuần cũng tính là sửa lộ trình (BR-21). Gửi đúng giá trị đang lưu thì trả 200 với `version` hiện tại, không ghi gì và không đẩy lộ trình lên đầu (TC-171). Liên quan: FR-14, BR-21, BR-23, TC-20, TC-81, TC-169, TC-171.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| PATCH      | /api/weeks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "name": "EF Core nâng cao",
  "version": 4
}
```

| Field   | Description                       | Data Type | Examples           |
| ------- | --------------------------------- | --------- | ------------------ |
| name    | Tên mới, ≤ 100 ký tự sau khi cắt khoảng trắng hai đầu; bắt buộc có trường này, gửi rỗng hoặc `null` thì xóa tên | string?   | `EF Core nâng cao` |
| version | Phiên bản tuần đang giữ           | int       | `4`                |

## Response sample

200 OK

```json
{
  "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
  "name": "EF Core nâng cao",
  "version": 5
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
            <td>Thiếu hẳn trường <code>name</code>, tên quá 100 ký tự, thiếu <code>version</code> hoặc số âm</td>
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
  s([Bắt đầu]) --> c0{"Tên, version hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> lk["Transaction: khóa lộ trình của tuần<br/>(của mình, chưa xóa)"] --> cl{"Khóa được?"}
  cl -- Không --> f404
  cl -- Có --> eq{"Tuần còn và giống hệt<br/>bản đang lưu?"}
  eq -- Có --> same["Trả 200, version hiện tại,<br/>không ghi gì"] --> k
  eq -- Không --> u["UPDATE tuần có điều kiện:<br/>chưa xóa, version khớp"] --> c1{"Cập nhật 1 dòng?"}
  c1 -- Có --> ok0["Đổi updated_at của lộ trình,<br/>ghi nhật ký, trả 200"] --> k
  c1 -- Không --> r["Hủy transaction,<br/>đọc lại theo id + user_id"] --> c2{"Còn, chưa xóa?"}
  c2 -- Không --> f404["Trả 404"] --> k
  c2 -- Có --> f409["Trả 409"] --> k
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
  N->>B: Sửa tên tuần
  B->>F: PATCH /weeks/{id}
  F->>A: PATCH /api/weeks/{id}
  alt Tên hoặc version sai
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: BEGIN, đọc roadmap_id của tuần, khóa lộ trình FOR NO KEY UPDATE (của mình, chưa xóa)
    Note over A,D: Không khóa được thì ROLLBACK, trả 404 như nhánh dưới. Giống hệt bản đang lưu thì trả 200, không ghi gì
    A->>D: UPDATE weeks SET name, row_version + 1 WHERE id, user_id, deleted_at IS NULL, row_version = 4
    alt 1 dòng
      A->>D: Đổi roadmaps.updated_at, ghi nhật ký, COMMIT
      A-->>F: 200
      F-->>B: Hiện tên mới
    else 0 dòng
      A->>D: ROLLBACK, đọc lại tuần theo id + user_id
      alt Không có, đã xóa hoặc của người khác
        A-->>F: 404
        F-->>B: Báo không tìm thấy
      else Còn, phiên bản đã đổi
        A-->>F: 409
        F-->>B: Báo vừa thay đổi, nút Tải lại
      end
    end
  end
```
