# POST /api/auth/logout – Đăng xuất

[TOC]

---
## Overview

Thu hồi phiên hiện tại ở máy chủ (có hiệu lực ngay, BR-17). Gọi lại khi phiên đã thu hồi vẫn trả 204 (idempotent). BFF xóa dòng `bff.sessions` và cookie sau khi API trả lời; API lỗi thì BFF vẫn xóa phía mình. Access token đã hết hạn thì BFF làm mới token trước rồi mới gọi API này; làm mới bị từ chối nghĩa là phiên đã hết, BFF chỉ cần xóa phía mình. Việc hỏi "còn N thay đổi chưa lưu" làm ở trình duyệt trước khi gọi. Liên quan: FR-12, UC-10, TC-56, TC-131.

## API Specification

| API        | URL              |
| ---------- | ---------------- |
| POST       | /api/auth/logout |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body. Phiên lấy từ access token.

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td colspan="3">Lỗi chung (401 khóa nội bộ, 429, 500, API đang ngủ). Access token hết hạn thì BFF làm mới rồi gọi lại: xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0
  c0{"Phiên còn hoạt động?"}
  c0 -- Không --> f0["Trả 204 (đã thu hồi trước đó)"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Ghi revoked_at, vô hiệu refresh token"] --> ok1
  ok1["Trả 204"] --> k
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
  N->>B: Bấm Đăng xuất
  B->>B: Thử lưu nốt nháp, còn nháp thì hỏi xác nhận
  B->>F: POST /logout
  F->>A: POST /api/auth/logout
  alt API trả lời
    A->>D: Thu hồi phiên
    A-->>F: 204
  else API lỗi hoặc đang ngủ
    Note over F: Vẫn đăng xuất phía BFF, phiên API tự hết hạn
  end
  F->>D: Xóa bff.sessions
  F-->>B: Xóa cookie, về trang đăng nhập
```
