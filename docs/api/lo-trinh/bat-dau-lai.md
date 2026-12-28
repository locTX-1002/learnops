# POST /api/roadmaps/{id}/restart – Bắt đầu lại khóa

[TOC]

---
## Overview

Học lại một khóa mẫu từ 0%. Trong một transaction: tạm dừng lộ trình cũ (giữ nguyên tiến độ) và tạo lộ trình mới từ cùng mẫu, theo `uiLanguage` hiện tại. Bấm hai lần thì lần sau trả đúng lộ trình vừa tạo: khi lộ trình gửi lên đang tạm dừng mà khóa đó đã có lộ trình đang học. Khóa theo cặp người dùng và khóa mẫu trước, rồi mới khóa dòng lộ trình. Liên quan: FR-18, BR-56, BR-58, TC-228, TC-232.

## API Specification

| API        | URL |
| ---------- | --- |
| POST       | /api/roadmaps/{id}/restart |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

201 Created (header `Location: /api/roadmaps/{id}`)

```json
{
  "id": "7f3e2d1c-4b5a-4c6d-8e9f-0a1b2c3d4e5f",
  "title": "DevOps",
  "structureVersion": 0,
  "createdAt": "2026-12-28T10:00:00Z"
}
```

200 OK, cùng nội dung: lần bấm thứ hai, trả lộ trình đang học, không tạo thêm.

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Không có, đã ở thùng rác, của người khác, là lộ trình tự tạo, hoặc khóa mẫu không còn</td>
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
  c0{"Lộ trình của mình và từ khóa mẫu còn dùng?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Đang tạm dừng và khóa đã có lộ trình đang học?"}
  c1 -- Có --> ok2["Trả 200 + lộ trình đang học"] --> k
  c1 -- Không --> ok0
  ok0["Một transaction: tạm dừng bản cũ,<br/>tạo bản mới, ghi nhật ký"] --> ok1
  ok1["Trả 201"] --> k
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
  N->>B: Bấm Bắt đầu lại
  B->>F: POST /roadmaps/{id}/restart
  F->>A: POST /api/roadmaps/{id}/restart
  alt Không có hoặc không từ khóa mẫu
    A-->>F: 404 not_found
    F-->>B: Báo khóa không còn, tải lại danh sách
  else Bấm lần thứ hai
    A->>D: Thấy khóa đã có lộ trình đang học
    A-->>F: 200 + lộ trình đang học
    F-->>B: Mở lộ trình đó
  else Hợp lệ
    A->>D: Transaction: tạm dừng bản cũ, tạo bản mới, ghi nhật ký
    A-->>F: 201 + lộ trình mới
    F-->>B: Mở lộ trình mới
  end
```
