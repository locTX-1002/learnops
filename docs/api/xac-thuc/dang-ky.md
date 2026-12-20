# POST /api/auth/signup – Đăng ký: nhập email

[TOC]

---
## Overview

Khách nhập email (bước 1 của đăng ký kiểu xác minh email trước). API ghi yêu cầu gửi email vào outbox; worker gửi link (hạn 24 giờ) và mã 6 số (hạn 15 phút). **Chưa tạo tài khoản.** Email đã có tài khoản thì gửi email "bạn đã có tài khoản" thay cho link, còn phản hồi y hệt đăng ký mới; worker vẫn ghi một dòng `signup_requests` với link và mã không gửi cho ai, để bước nhập mã cũng phản hồi như email mới (BR-45). Gọi lại để "Gửi lại": mã cũ hết hiệu lực ngay, link cũ vẫn dùng được đủ 24 giờ (BR-39). Vượt BR-24 (3 lần/giờ mỗi email, 10 lần/giờ mỗi IP tính chung với đặt lại mật khẩu) vẫn trả 202 như thường, chỉ không gửi. Liên quan: FR-01, UC-01, BR-24, BR-29, BR-37, BR-40, BR-46.

## API Specification

| API        | URL              |
| ---------- | ---------------- |
| POST       | /api/auth/signup |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "email": "loc@example.com",
  "turnstileToken": "0.zqF8...",
  "language": "vi"
}
```

| Field          | Description                               | Data Type | Examples          |
| -------------- | ----------------------------------------- | --------- | ----------------- |
| email          | Email đăng ký, không phân biệt hoa thường | string    | `loc@example.com` |
| turnstileToken | Token Cloudflare Turnstile, bắt buộc      | string    | `0.zqF8...`       |
| language       | Ngôn ngữ email (theo giao diện đang dùng) | string    | `vi`, `en`        |

## Response sample

202 Accepted

```json
{
  "codeExpiresAt": "2026-12-18T10:15:00Z",
  "resendAvailableAt": "2026-12-18T10:01:00Z"
}
```

| Field             | Description                                                     | Data Type | Examples               |
| ----------------- | --------------------------------------------------------------- | --------- | ---------------------- |
| codeExpiresAt     | Hạn mã 6 số (15 phút), trình duyệt nhớ màn hình chờ đến lúc này | datetime  | `2026-12-18T10:15:00Z` |
| resendAvailableAt | Nút Gửi lại bấm được từ lúc này (đếm ngược 60 giây)             | datetime  | `2026-12-18T10:01:00Z` |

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
            <td>Thiếu hoặc sai token Turnstile; không gửi email. Turnstile lỗi hoặc quá 3 giây thì cho qua</td>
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
            <td>403</td>
            <td>Đủ số tài khoản tối đa (BR-37): cùng một câu cho mọi email, không gửi email</td>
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
            <td>Một IP đăng ký quá 5 lần/giờ (BR-40). Header <code>Retry-After</code></td>
<td>

```json
{
  "title": "Thử quá nhiều lần",
  "status": 429,
  "code": "rate_limited",
  "retryAfterSeconds": 1800,
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>429</td>
            <td>Hết hạn mức email toàn hệ thống (BR-29). Header <code>Retry-After</code></td>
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
  s([Bắt đầu]) --> c0
  c0{"IP quá 5 lần/giờ?"}
  c0 -- Có --> f0["Trả 429"] --> k([Kết thúc])
  c0 -- Không --> c1
  c1{"Email hợp lệ?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Token Turnstile đúng<br/>hoặc Turnstile lỗi?"}
  c2 -- Không --> f2["Trả 403 turnstile_required"] --> k([Kết thúc])
  c2 -- Có --> c3
  c3{"Còn chỗ (BR-37)?"}
  c3 -- Không --> f3["Trả 403 signup_closed"] --> k([Kết thúc])
  c3 -- Có --> c4
  c4{"Còn hạn mức email?"}
  c4 -- Không --> f4["Trả 429 email_quota_exhausted"] --> k([Kết thúc])
  c4 -- Có --> ok0
  ok0["Email hoặc IP vượt BR-24: bỏ qua, không gửi"] --> ok1
  ok1["Còn lại: ghi outbox (link + mã, hoặc báo đã có tài khoản)"] --> ok2
  ok2["Trả 202"] --> k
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
  K->>B: Nhập email, bấm Đăng ký
  B->>F: POST /signup + token Turnstile
  F->>A: POST /api/auth/signup + IP thật
  alt IP quá 5 lần/giờ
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
    else Đủ chỗ
      A-->>F: 403 signup_closed
      F-->>B: Báo LearnOps đang đủ chỗ
    else Hết hạn mức email hệ thống
      A-->>F: 429 email_quota_exhausted
      F-->>B: Báo hệ thống email quá tải, thử lại sau
    else Bình thường
      A->>D: Ghi signup_requests + email_outbox (bỏ qua nếu vượt BR-24)
      A-->>F: 202 + hạn mã, giờ được gửi lại
      F-->>B: Màn hình chờ: kiểm tra email, ô nhập mã
      Note over A: Worker gửi email sau khi commit
    end
  end
```
