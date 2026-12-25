# POST /api/weeks/{id}/items – Thêm mục học

[TOC]

---
## Overview

Thêm mục học vào cuối tuần, lưu ngay khi Enter hoặc rời ô. Link tài liệu chỉ nhận `http`/`https` (`javascript:`, `data:` bị từ chối). Trả phần trăm mới vì thêm mục làm giảm phần trăm. Thêm mục cũng tính là sửa lộ trình (BR-21). Khóa dòng lộ trình rồi dòng tuần để không thêm vào tuần đang bị xóa (BR-23, TC-162). Liên quan: FR-03, BR-21, BR-30, TC-11b, TC-109, TC-169, TC-176.

## API Specification

| API        | URL                   |
| ---------- | --------------------- |
| POST       | /api/weeks/{id}/items |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "title": "Migration đầu tiên",
  "descriptionMd": "Đọc docs EF Core",
  "resourceUrl": "https://learn.microsoft.com/ef/core/"
}
```

| Field         | Description                                        | Data Type | Examples                          |
| ------------- | -------------------------------------------------- | --------- | --------------------------------- |
| title         | Tên, bắt buộc, ≤ 200 ký tự                         | string    | `Migration đầu tiên`              |
| descriptionMd | Mô tả markdown, tùy chọn, ≤ 10.000 ký tự           | string?   | `Đọc docs EF Core`                |
| resourceUrl   | Link tài liệu, tùy chọn, http/https, ≤ 2.000 ký tự | string?   | `https://learn.microsoft.com/...` |

## Response sample

201 Created (header `Location: /api/items/{id}`)

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "position": 1,
  "title": "Migration đầu tiên",
  "status": "todo",
  "version": 0,
  "noteCount": 0,
  "errorLogCount": 0,
  "weekPercent": 50,
  "roadmapPercent": 42
}
```

| Field          | Description                                                | Data Type | Examples |
| -------------- | ---------------------------------------------------------- | --------- | -------- |
| weekPercent    | Phần trăm tuần sau khi thêm                                | int       | `50`     |
| roadmapPercent | Phần trăm lộ trình (BR-21)                                 | int       | `42`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên rỗng, chỉ khoảng trắng hoặc quá 200 ký tự; mô tả quá 10.000 ký tự; link sai dạng (kể cả thiếu tên miền), không phải http/https hoặc quá 2.000 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "resourceUrl": [
      "Link chỉ nhận http hoặc https."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Tuần không có, ở thùng rác, hoặc của người khác</td>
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
  s([Bắt đầu]) --> c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> lk["Transaction: khóa lộ trình FOR NO KEY UPDATE rồi tuần FOR UPDATE<br/>(của mình, chưa xóa)"] --> c1{"Khóa được?"}
  c1 -- Không --> f1["Trả 404"] --> k
  c1 -- Có --> ok0["Thêm mục cuối tuần (position = max + 1), đổi updated_at của lộ trình, ghi nhật ký"] --> ok1["Tính lại %"] --> ok2["Trả 201"] --> k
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
  N->>B: Gõ tên mục, Enter
  B->>F: POST /weeks/{id}/items
  F->>A: POST /api/weeks/{id}/items
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Dữ liệu hợp lệ
    A->>D: BEGIN, đọc roadmap_id của tuần (chưa khóa), SELECT roadmaps WHERE id, user_id, deleted_at IS NULL FOR NO KEY UPDATE, rồi SELECT weeks WHERE id, user_id, deleted_at IS NULL FOR UPDATE
    alt Không có dòng (không có, đã xóa hoặc của người khác)
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Khóa được
      A->>D: INSERT mục (position = max + 1), đổi roadmaps.updated_at, ghi nhật ký, tính lại %, COMMIT
      A-->>F: 201 + Location + % mới
      F-->>B: Hiện mục, cập nhật %
    end
  end
```
