# POST /api/auth/password/change – Đổi mật khẩu

[TOC]

---
## Overview

Người dùng đang đăng nhập đổi mật khẩu bằng mật khẩu cũ. Lần xác thực gần nhất quá 10 phút thì phải xác thực lại trước: trình duyệt tự gọi API xác thực lại bằng mật khẩu hiện tại vừa gõ rồi gửi lại, người dùng không phải gõ lần nữa. Đổi xong thì **thu hồi mọi phiên khác, giữ phiên hiện tại**, đồng thời vô hiệu link đặt lại mật khẩu còn hạn và hủy email đặt lại đang chờ gửi (người đã chủ động đổi mật khẩu không cần link cũ nữa). Sai mật khẩu hiện tại tính chung bộ đếm khóa với đăng nhập (cặp email + IP), để người chiếm được phiên không thử mật khẩu vô hạn; đổi được thì bộ đếm về 0. Liên quan: FR-10, UC-03 A1, FR-12, TC-50, TC-60, TC-127, TC-149, TC-152.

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
| newPassword     | Mật khẩu mới, 8–128 ký tự, chưa bị lộ | string    | `mat-khau-moi-cua-loc` |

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
            <td>Sai mật khẩu hiện tại; tăng bộ đếm như đăng nhập</td>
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
            <td>Mật khẩu mới dưới 8 hoặc trên 128 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "newPassword": [
      "Mật khẩu từ 8 đến 128 ký tự."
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
            <td>Lần xác thực gần nhất quá 10 phút: trình duyệt tự xác thực lại bằng mật khẩu vừa gõ rồi gửi lại một lần</td>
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
            <td>423</td>
            <td>Đã sai 5 lần liên tiếp từ IP này: khóa 15 phút, kể cả gõ đúng. Phiên hiện tại vẫn dùng được</td>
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
  c0{"Xác thực trong 10 phút?"}
  c0 -- Không --> f0["Trả 403 reauth_required"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Mật khẩu mới 8–128 ký tự?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> cl
  cl{"Email + IP đang bị khóa?"}
  cl -- Có --> fl["Trả 423"] --> k([Kết thúc])
  cl -- Không --> c2
  c2{"Mật khẩu hiện tại đúng?"}
  c2 -- Không --> f2["Tăng bộ đếm, đủ 5 thì khóa 15 phút.<br/>Trả 400"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Mật khẩu mới chưa bị lộ?"}
  c3 -- Không --> f3["Trả 400 password_pwned"] --> k([Kết thúc])
  c3 -- Có --> ok0
  ok0["Vô hiệu link đặt lại, đổi mật khẩu,<br/>xóa bộ đếm, thu hồi mọi phiên khác,<br/>hủy email đặt lại đang chờ"] --> ok1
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
    F-->>B: Xác thực lại bằng mật khẩu vừa gõ, rồi gửi lại
  else Đang bị khóa
    A-->>F: 423 + retryAfterSeconds
    F-->>B: Báo thời gian chờ
  else Sai mật khẩu cũ
    A->>D: Tăng bộ đếm sai
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô
  else Mật khẩu mới sai độ dài hoặc đã lộ
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: Vô hiệu link đặt lại, đổi mật khẩu, thu hồi phiên khác, hủy email đặt lại đang chờ
    A-->>F: 204
    F-->>B: Báo đã đổi
  end
```
