# POST /api/auth/password-reset/complete – Đặt mật khẩu mới

[TOC]

---
## Overview

Khách gửi link token + mật khẩu mới. Trong một transaction: đổi mật khẩu, vô hiệu link, **thu hồi mọi phiên cũ**, mở khóa đăng nhập của email, rồi tạo phiên mới để **tự đăng nhập** trên thiết bị này. Liên quan: FR-10, UC-03, BR-40, TC-48, TC-03d, TC-151, TC-152.

Cùng trong transaction đó, hệ thống hủy mọi email đặt lại mật khẩu của tài khoản còn chờ gửi (`email_outbox` ở trạng thái `queued` hoặc `deferred` chuyển sang `expired`) để không phát hành thêm link sau khi đổi mật khẩu; dòng đang gửi (`sending`) không đụng tới vì worker đang giữ.

## API Specification

| API        | URL                               |
| ---------- | --------------------------------- |
| POST       | /api/auth/password-reset/complete |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "token": "pr_7Hk...",
  "password": "mat-khau-moi-cua-loc",
  "userAgent": "Mozilla/5.0 ..."
}
```

| Field     | Description                         | Data Type | Examples               |
| --------- | ----------------------------------- | --------- | ---------------------- |
| token     | Token trong link email              | string    | `pr_7Hk...`            |
| password  | Mật khẩu mới, 8–128 ký tự, chưa bị lộ | string    | `mat-khau-moi-cua-loc` |
| userAgent | User-Agent trình duyệt              | string    | `Mozilla/5.0 ...`      |

## Response sample

200 OK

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
            <td>410</td>
            <td>Link quá 30 phút hoặc đã dùng</td>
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
  c0{"Mật khẩu 8–128 ký tự?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Link còn hạn, chưa dùng?"}
  c1 -- Không --> f1["Trả 410"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Mật khẩu chưa bị lộ<br/>hoặc HIBP lỗi?"}
  c2 -- Không --> f2["Trả 400 password_pwned"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Đổi mật khẩu, vô hiệu link, thu hồi mọi phiên, mở khóa"] --> ok1
  ok1["Tạo phiên mới"] --> ok2
  ok2["Trả 200 + token"] --> k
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
  K->>B: Nhập mật khẩu mới
  B->>F: POST /reset-password
  F->>A: POST /api/auth/password-reset/complete
  alt IP quá 30 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Mật khẩu sai độ dài
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: Tìm link theo hash
    alt Hết hạn hoặc đã dùng
      A-->>F: 410 link_expired
      F-->>B: Báo hết hạn, nút Yêu cầu link mới
    else Còn hạn
      A->>H: 5 ký tự đầu SHA-1
      alt Đã lộ
        A-->>F: 400 password_pwned
        F-->>B: Yêu cầu mật khẩu khác
      else An toàn hoặc HIBP lỗi
        A->>D: Đổi mật khẩu, thu hồi mọi phiên, mở khóa, tạo phiên mới
        A-->>F: 200 + token
        F->>D: Xóa bff.sessions cũ của người dùng, ghi phiên mới
        F-->>B: Cookie mới, vào Tổng quan
      end
    end
  end
```
