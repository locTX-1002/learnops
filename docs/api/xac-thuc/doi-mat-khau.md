# POST /api/auth/password/change – Đổi mật khẩu

[TOC]

---
## Overview

Người dùng đang đăng nhập đổi mật khẩu bằng mật khẩu cũ. Lần xác thực gần nhất quá 10 phút thì phải xác thực lại trước (hộp thoại tại chỗ, không mất dữ liệu đã nhập). Đổi xong thì **thu hồi mọi phiên khác, giữ phiên hiện tại**. Liên quan: FR-10, UC-03 A1, FR-12, TC-50, TC-60, TC-127.

## API Specification

| API        | URL                       |
| ---------- | ------------------------- |
| POST       | /api/auth/password/change |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "currentPassword": "mat-khau-cu",
  "newPassword": "mat-khau-moi-cua-loc"
}
```

| Field           | Description                         | Data Type | Examples               |
| --------------- | ----------------------------------- | --------- | ---------------------- |
| currentPassword | Mật khẩu hiện tại                   | string    | `mat-khau-cu`          |
| newPassword     | Mật khẩu mới, ≥ 8 ký tự, chưa bị lộ | string    | `mat-khau-moi-cua-loc` |

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Sai mật khẩu hiện tại</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "currentPassword": [
      "Mật khẩu hiện tại không đúng."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Mật khẩu mới dưới 8 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "newPassword": [
      "Mật khẩu tối thiểu 8 ký tự."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Mật khẩu mới đã bị lộ (BR-03)</td>
<td>

```json
{
  "title": "Mật khẩu đã bị lộ",
  "status": 400,
  "code": "password_pwned",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>403</td>
            <td>Lần xác thực gần nhất quá 10 phút: trình duyệt mở hộp thoại xác thực lại rồi gửi lại</td>
<td>

```json
{
  "title": "Cần xác thực lại",
  "status": 403,
  "code": "reauth_required",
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
  c0{"Xác thực trong 10 phút?"}
  c0 -- Không --> f0["Trả 403 reauth_required"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Mật khẩu mới ≥ 8 ký tự?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Mật khẩu hiện tại đúng?"}
  c2 -- Không --> f2["Trả 400"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Mật khẩu mới chưa bị lộ?"}
  c3 -- Không --> f3["Trả 400 password_pwned"] --> k([Kết thúc])
  c3 -- Có --> ok0
  ok0["Đổi mật khẩu, thu hồi mọi phiên khác"] --> ok1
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
  N->>B: Nhập mật khẩu cũ và mới
  B->>F: POST /settings/password
  F->>A: POST /api/auth/password/change
  alt Quá 10 phút chưa xác thực lại
    A-->>F: 403 reauth_required
    F-->>B: Hộp thoại xác thực lại, giữ dữ liệu đã nhập
  else Sai mật khẩu cũ hoặc mật khẩu mới không đạt
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: Đổi mật khẩu, thu hồi phiên khác
    A-->>F: 204
    F-->>B: Báo đã đổi
  end
```
