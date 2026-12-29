# POST /api/auth/password-reset – Yêu cầu đặt lại mật khẩu

[TOC]

---
## Overview

Khách nhập email. Một IP yêu cầu tối đa 10 lần/phút (BR-40), vượt thì trả 429 kèm Retry-After trước khi đọc DB (áp trước BR-24). Trong giới hạn đó, **luôn trả 202 như nhau** ("nếu email tồn tại, link đã được gửi"), không lộ email nào đã đăng ký. Email có tài khoản thì ghi outbox gửi link một lần hạn 30 phút. Vượt giới hạn theo email hoặc theo IP (BR-24: 3 lần/giờ mỗi email, 10 lần/giờ mỗi IP, tính chung với đăng ký) vẫn trả 202, chỉ không gửi. Đặt lại mật khẩu có 30 email/ngày để riêng trong hạn mức toàn hệ thống (BR-29), nên hết phần email đăng ký vẫn đặt lại được. Liên quan: FR-10, UC-03, BR-24, BR-29, BR-40, BR-46, TC-47, TC-134, TC-242.

## API Specification

| API        | URL                      |
| ---------- | ------------------------ |
| POST       | /api/auth/password-reset |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "email": "loc@example.com",
  "turnstileToken": "0.zqF8..."
}
```

| Field          | Description                          | Data Type | Examples          |
| -------------- | ------------------------------------ | --------- | ----------------- |
| email          | Email cần đặt lại                    | string    | `loc@example.com` |
| turnstileToken | Token Cloudflare Turnstile, bắt buộc | string    | `0.zqF8...`       |

## Response sample

202 Accepted

Không có body. Trình duyệt hiện "Nếu email tồn tại, link đã được gửi" kèm nhắc kiểm thư mục spam.

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Email thiếu hoặc sai dạng</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "email": [
      "Email không đúng định dạng."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>403</td>
            <td>Thiếu hoặc sai token Turnstile. Turnstile lỗi thì cho qua</td>
<td>

```json
{
  "title": "Cần xác nhận không phải bot",
  "status": 403,
  "code": "turnstile_required",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>429</td>
            <td>Một IP yêu cầu quá 10 lần/phút (BR-40), chặn trước khi đọc DB. Header <code>Retry-After</code></td>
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
            <td>429</td>
            <td>Hết cả phần 30 email/ngày dành cho đặt lại (BR-29)</td>
<td>

```json
{
  "title": "Hệ thống email đang quá tải",
  "status": 429,
  "code": "email_quota_exhausted",
  "retryAfterSeconds": 21600,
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
  ip{"IP quá 10 lần/phút?"}
  ip -- Có --> fip["Trả 429"] --> k([Kết thúc])
  ip -- Không --> c0
  c0{"Email hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k
  c0 -- Có --> c1
  c1{"Token Turnstile đúng<br/>hoặc Turnstile lỗi?"}
  c1 -- Không --> f1["Trả 403"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Còn hạn mức email đặt lại?"}
  c2 -- Không --> f2["Trả 429 email_quota_exhausted"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Có tài khoản, email và IP chưa vượt BR-24:<br/>ghi outbox link 30 phút; còn lại không gửi"] --> ok1
  ok1["Trả 202"] --> k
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
  participant T as Turnstile
  K->>B: Nhập email ở Quên mật khẩu
  B->>F: POST /password-reset + token Turnstile
  F->>A: POST /api/auth/password-reset + IP thật
  alt IP quá 10 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau
  else Email sai dạng
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô email
  else Hợp lệ
    A->>T: Kiểm token (tối đa 3 giây)
    alt Token sai hoặc thiếu
      A-->>F: 403 turnstile_required
      F-->>B: Hiện thử thách Turnstile
    else Hết hạn mức email đặt lại
      A-->>F: 429 email_quota_exhausted
      F-->>B: Báo thử lại sau
    else Bình thường
      A->>D: Có tài khoản, email và IP chưa vượt BR-24 thì ghi outbox
      A-->>F: 202
      F-->>B: Nếu email tồn tại, link đã được gửi
    end
  end
```
