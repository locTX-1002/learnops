# POST /api/auth/reauthenticate – Xác thực lại

[TOC]

---
## Overview

Gọi trước thao tác nhạy cảm khi lần xác thực gần nhất quá 10 phút: đổi mật khẩu (trình duyệt tự gọi bằng mật khẩu hiện tại vừa gõ); đợt 2 thêm liên kết/gỡ đăng nhập, xóa tài khoản (hỏi bằng hộp thoại). Đúng mật khẩu thì cập nhật `auth_time` của phiên; trình duyệt gửi lại thao tác đang dở. Sai mật khẩu tính chung bộ đếm khóa với đăng nhập và đổi mật khẩu. Liên quan: FR-12, TC-60, TC-127.

## API Specification

| API        | URL                      |
| ---------- | ------------------------ |
| POST       | /api/auth/reauthenticate |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "password": "mat-khau-cua-loc"
}
```

| Field    | Description       | Data Type | Examples           |
| -------- | ----------------- | --------- | ------------------ |
| password | Mật khẩu hiện tại | string    | `mat-khau-cua-loc` |

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>401</td>
            <td>Sai mật khẩu; tăng bộ đếm như đăng nhập</td>
<td>

```json
{
  "title": "Sai email hoặc mật khẩu",
  "status": 401,
  "code": "invalid_credentials",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>423</td>
            <td>Đã sai 5 lần liên tiếp từ IP này</td>
<td>

```json
{
  "title": "Tạm khóa",
  "status": 423,
  "code": "locked",
  "retryAfterSeconds": 812,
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
  c0{"Đang bị khóa?"}
  c0 -- Có --> f0["Trả 423"] --> k([Kết thúc])
  c0 -- Không --> c1
  c1{"Mật khẩu đúng?"}
  c1 -- Không --> f1["Tăng bộ đếm. Trả 401"] --> k([Kết thúc])
  c1 -- Có --> ok0
  ok0["Cập nhật auth_time của phiên"] --> ok1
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
  N->>B: Nhập mật khẩu hiện tại
  B->>F: POST /reauthenticate
  F->>A: POST /api/auth/reauthenticate
  A->>D: Đọc khóa, mật khẩu
  alt Đang bị khóa
    A-->>F: 423 + retryAfterSeconds
    F-->>B: Báo thời gian chờ
  else Sai mật khẩu
    A->>D: Tăng bộ đếm sai
    A-->>F: 401 invalid_credentials
    F-->>B: Báo sai, giữ hộp thoại
  else Đúng
    A->>D: Cập nhật auth_time
    A-->>F: 204
    F-->>B: Đóng hộp thoại, gửi lại thao tác đang dở
  end
```
