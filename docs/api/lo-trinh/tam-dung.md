# POST /api/roadmaps/{id}/pause – Tạm dừng khóa

[TOC]

---
## Overview

Đặt dấu tạm dừng lên lộ trình. Khóa rời Tổng quan và nút đổi khóa, vẫn còn ở trang Khóa học. Không đổi phần trăm, không khóa bài, không đổi `updatedAt` nên thứ tự danh sách giữ nguyên. Gửi lần hai thì giữ thời điểm tạm dừng cũ. Hoàn tác bằng [học tiếp](hoc-tiep.md). Liên quan: FR-18, BR-58, TC-231, TC-232.

## API Specification

| API        | URL |
| ---------- | --- |
| POST       | /api/roadmaps/{id}/pause |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "pausedAt": "2026-12-28T10:00:00Z"
}
```

| Field    | Description                             | Data Type | Examples |
| -------- | --------------------------------------- | --------- | -------- |
| pausedAt | Lúc tạm dừng; `null` là đang học        | datetime? | `2026-12-28T10:00:00Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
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
  c0{"Lộ trình của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Đang tạm dừng rồi?"}
  c1 -- Có --> ok1
  c1 -- Không --> ok0
  ok0["Ghi thời điểm tạm dừng, ghi nhật ký"] --> ok1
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
  N->>B: Bấm Tạm dừng
  B->>F: POST /roadmaps/{id}/pause
  F->>A: POST /api/roadmaps/{id}/pause
  A->>D: Khóa dòng lộ trình
  alt Không phải của mình
    A-->>F: 404 not_found
    F-->>B: Báo khóa không còn, tải lại danh sách
  else Đang tạm dừng rồi
    A-->>F: 200, không đổi gì
    F-->>B: Giữ nguyên
  else Hợp lệ
    A->>D: UPDATE paused_at, ghi nhật ký
    A-->>F: 200
    F-->>B: Khóa rời Tổng quan, hiện Hoàn tác
  end
```
