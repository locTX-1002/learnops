# POST /api/auth/signup/complete – Đặt mật khẩu, tạo tài khoản

[TOC]

---
## Overview

Bước cuối của đăng ký: nhận link token (từ email) hoặc vé (sau khi nhập mã) cùng tên hiển thị và mật khẩu. Trong một transaction: kiểm lại còn chỗ (khóa để hai người không cùng lấy chỗ cuối), tạo tài khoản đã xác minh, vô hiệu link và mã, tạo phiên; trả token như đăng nhập nên người dùng **tự đăng nhập** và vào Tổng quan. Link thứ hai của cùng email dùng sau khi tài khoản đã có thì báo "bạn đã có tài khoản", không lỗi 500. Liên quan: FR-01, UC-01, BR-01, BR-03, BR-37, BR-39, BR-40, BR-49, TC-01, TC-104, TC-148, TC-151, TC-152, TC-204.

## API Specification

| API        | URL                       |
| ---------- | ------------------------- |
| POST       | /api/auth/signup/complete |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "linkToken": "sg_Q2x...",
  "completionToken": null,
  "displayName": "Lộc",
  "password": "mat-khau-moi-cua-loc",
  "userAgent": "Mozilla/5.0 ..."
}
```

| Field           | Description                                                     | Data Type | Examples               |
| --------------- | --------------------------------------------------------------- | --------- | ---------------------- |
| linkToken       | Token trong link email; có cái này thì bỏ trống completionToken | string?   | `sg_Q2x...`            |
| completionToken | Vé từ bước nhập mã                                              | string?   | `ct_9Lm...`            |
| displayName     | Tên hiển thị, 1–50 ký tự sau khi cắt khoảng trắng hai đầu       | string    | `Lộc`                  |
| password        | Mật khẩu, 8–128 ký tự, chưa bị lộ                               | string    | `mat-khau-moi-cua-loc` |
| userAgent       | User-Agent trình duyệt (cho danh sách thiết bị)                 | string    | `Mozilla/5.0 ...`      |

## Response sample

201 Created

```json
{
  "sessionId": "7d0b6c2e-1f7a-4a59-9a8e-2b8f0c1d3e44",
  "accessToken": "eyJhbGciOiJFUzI1NiIs...",
  "accessTokenExpiresAt": "2026-12-18T10:05:00Z",
  "refreshToken": "rt_5nq2v9...",
  "refreshTokenExpiresAt": "2026-12-25T10:00:00Z",
  "user": {
    "id": "0f4c3a8e-9b1d-4c2e-8f6a-1d2e3f4a5b6c",
    "email": "loc@example.com",
    "displayName": "Lộc",
    "uiLanguage": "vi",
    "uiTheme": "system"
  }
}
```

| Field                 | Description                                         | Data Type | Examples               |
| --------------------- | --------------------------------------------------- | --------- | ---------------------- |
| sessionId             | Id phiên ở API, BFF lưu kèm `bff.sessions`          | uuid      | `7d0b6c2e-...`         |
| accessToken           | JWT, sống 5 phút                                    | string    | `eyJhbGci...`          |
| refreshToken          | Dùng một lần, xoay vòng (BR-18)                     | string    | `rt_5nq2v9...`         |
| refreshTokenExpiresAt | Hết hạn nếu 7 ngày không dùng; phiên tối đa 90 ngày | datetime  | `2026-12-25T10:00:00Z` |
| user                  | Thông tin để BFF dựng giao diện ngay                | object    |                        |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu cả hai hoặc gửi cả hai loại token</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "linkToken": [
      "Cần đúng một trong linkToken hoặc completionToken."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Tên hiển thị trống, chỉ có khoảng trắng, hoặc dài hơn 50 ký tự (BR-49)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "displayName": [
      "Tên hiển thị từ 1 đến 50 ký tự."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Mật khẩu dưới 8 hoặc trên 128 ký tự (BR-01)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "password": [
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
            <td>Mật khẩu nằm trong danh sách đã bị lộ (BR-03). Dịch vụ kiểm lỗi thì cho qua, ghi log</td>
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
            <td>409</td>
            <td>Email đã có tài khoản (link thứ hai của cùng email, BR-39)</td>
<td>

```json
{
  "title": "Email đã có tài khoản",
  "status": 409,
  "code": "already_registered",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>410</td>
            <td>Link quá 24 giờ, vé quá 15 phút, hoặc đã dùng</td>
<td>

```json
{
  "title": "Link hoặc mã đã hết hạn",
  "status": 410,
  "code": "link_expired",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>403</td>
            <td>Đủ số tài khoản tối đa (kiểm lại trong transaction). Kiểm trước 409: khi đã đủ chỗ, email đã có tài khoản cũng nhận 403 (Lộc chốt 22/12/2026)</td>
<td>

```json
{
  "title": "LearnOps đang đủ chỗ",
  "status": 403,
  "code": "signup_closed",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>429</td>
            <td>Một IP gọi quá 30 lần/phút, tính chung các API dùng link, mã và vé (BR-40). Header <code>Retry-After</code></td>
<td>

```json
{
  "title": "Thử quá nhiều lần",
  "status": 429,
  "code": "rate_limited",
  "retryAfterSeconds": 37,
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td colspan="3">Lỗi chung (401 khóa nội bộ, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> ip
  ip{"IP quá 30 lần/phút?"}
  ip -- Có --> fip["Trả 429"] --> k([Kết thúc])
  ip -- Không --> c0
  c0{"Dữ liệu hợp lệ,<br/>tên 1–50, mật khẩu 8–128 ký tự?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Link hoặc vé còn hạn, chưa dùng?"}
  c1 -- Không --> f1["Trả 410"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Mật khẩu chưa bị lộ<br/>hoặc HIBP lỗi?"}
  c2 -- Không --> f2["Trả 400 password_pwned"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Còn chỗ (khóa đếm)?"}
  c3 -- Không --> f3["Trả 403 signup_closed<br/>(kiểm trước 409: đóng đăng ký thì không lộ email đã có tài khoản)"] --> k([Kết thúc])
  c3 -- Có --> c4
  c4{"Email chưa có tài khoản?"}
  c4 -- Không --> f4["Trả 409"] --> k([Kết thúc])
  c4 -- Có --> ok0
  ok0["Tạo tài khoản đã xác minh, vô hiệu link và mã"] --> ok1
  ok1["Tạo phiên + refresh token"] --> ok2
  ok2["Trả 201 + token"] --> k
```

## Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  actor K as Khách
  participant B as Trình duyệt
  participant F as BFF
  participant A as API
  participant D as PostgreSQL
  participant H as Have I Been Pwned
  K->>B: Nhập tên hiển thị, mật khẩu, bấm Lưu
  B->>F: POST /signup/complete
  F->>A: POST /api/auth/signup/complete
  alt IP quá 30 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Thiếu dữ liệu, tên hoặc mật khẩu sai độ dài
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: Tìm link/vé theo hash
    alt Hết hạn hoặc đã dùng
      A-->>F: 410 link_expired
      F-->>B: Báo hết hạn, nút Gửi lại
    else Còn hạn
      A->>H: 5 ký tự đầu SHA-1 mật khẩu
      alt Mật khẩu đã lộ
        A-->>F: 400 password_pwned
        F-->>B: Giải thích, yêu cầu mật khẩu khác
      else An toàn hoặc HIBP lỗi
        A->>D: Transaction: kiểm chỗ, kiểm email, tạo tài khoản, phiên
        alt Đủ chỗ (kiểm trước, kể cả email đã có tài khoản)
          A-->>F: 403 signup_closed
          F-->>B: Báo LearnOps đang đủ chỗ
        else Email đã có tài khoản
          A-->>F: 409 already_registered
          F-->>B: Báo bạn đã có tài khoản, nút Đăng nhập
        else Thành công
          A-->>F: 201 + token
          F->>D: Ghi bff.sessions
          F-->>B: Cookie __Host-sid, vào Tổng quan
        end
      end
    end
  end
```
