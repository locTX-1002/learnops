# GET /api/me – Thông tin tài khoản

[TOC]

---
## Overview

BFF lấy thông tin người dùng đang đăng nhập để dựng giao diện: email, tên hiển thị, ngôn ngữ, giao diện sáng/tối và mục tiêu ngày lưu trong tài khoản (đăng nhập máy khác vẫn dùng đúng lựa chọn). Liên quan: FR-01, FR-11, FR-21, BR-49, BR-70, TC-53, TC-205, TC-247.

## API Specification

| API        | URL        |
| ---------- | ---------- |
| GET        | /api/me    |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "id": "0f4c3a8e-9b1d-4c2e-8f6a-1d2e3f4a5b6c",
  "email": "loc@example.com",
  "displayName": "Lộc",
  "uiLanguage": "vi",
  "uiTheme": "system",
  "dailyGoal": 1,
  "createdAt": "2026-12-18T10:00:00Z"
}
```

| Field      | Description                         | Data Type | Examples                  |
| ---------- | ----------------------------------- | --------- | ------------------------- |
| displayName | Tên hiển thị (BR-49)               | string    | `Lộc`                     |
| uiLanguage | Ngôn ngữ giao diện và email (BR-15) | string    | `vi`, `en`                |
| uiTheme    | Giao diện                           | string    | `light`, `dark`, `system` |
| dailyGoal  | Mục tiêu ngày (FR-21, BR-70)        | int       | `1`, `2`, `3`             |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0
  c0{"Phiên hợp lệ?"}
  c0 -- Không --> f0["Trả 401"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc users theo id trong token"] --> ok1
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
  N->>B: Mở app
  B->>F: GET trang bất kỳ
  F->>A: GET /api/me
  alt Phiên hợp lệ
    A->>D: Đọc users
    A-->>F: 200 + thông tin
    F-->>B: Dựng giao diện theo ngôn ngữ, sáng/tối

  else Hết phiên
    A-->>F: 401
    F-->>B: Về trang đăng nhập
  end
```
