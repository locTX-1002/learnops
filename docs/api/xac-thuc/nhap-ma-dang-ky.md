# POST /api/auth/signup/verify-code – Nhập mã 6 số

[TOC]

---
## Overview

Cách thay cho bấm link (đăng ký trên máy tính, đọc email trên điện thoại). Mã đúng thì trả vé đặt mật khẩu dùng một lần, sống 15 phút tính từ lúc gõ đúng. Email đã có tài khoản phản hồi như email mới (mã sai, số lần còn lại, khóa), nên không dò được email nào tồn tại. Sai thì tăng số lần sai bằng một câu UPDATE có điều kiện (gõ song song không vượt 5). Số lần sai tính theo email, xuyên các lần gửi lại: sai 5 lần thì hủy mã và khóa nhập mã 15 phút; tổng 10 lần trong 24 giờ thì khóa 24 giờ. Link trong email vẫn dùng được khi đang khóa nhập mã. Liên quan: FR-01, UC-01 A3, BR-40, BR-45, TC-113, TC-129, TC-147, TC-148, TC-151.

## API Specification

| API        | URL                          |
| ---------- | ---------------------------- |
| POST       | /api/auth/signup/verify-code |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "email": "loc@example.com",
  "code": "482915"
}
```

| Field | Description                              | Data Type | Examples          |
| ----- | ---------------------------------------- | --------- | ----------------- |
| email | Email đã đăng ký ở bước 1                | string    | `loc@example.com` |
| code  | Mã 6 chữ số trong email; DB chỉ lưu HMAC | string    | `482915`          |

## Response sample

200 OK

```json
{
  "completionToken": "ct_9Lm...",
  "expiresAt": "2026-12-18T10:29:00Z"
}
```

| Field           | Description                                   | Data Type | Examples               |
| --------------- | --------------------------------------------- | --------- | ---------------------- |
| completionToken | Vé đặt mật khẩu, dùng một lần ở bước complete | string    | `ct_9Lm...`            |
| expiresAt       | Hạn của vé: 15 phút từ lúc gõ đúng mã         | datetime  | `2026-12-18T10:29:00Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Mã không phải 6 chữ số</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "code": [
      "Mã gồm 6 chữ số."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Mã sai (kể cả mã cũ đã bị thay), kèm số lần còn lại</td>
<td>

```json
{
  "title": "Mã không đúng",
  "status": 400,
  "code": "invalid_code",
  "attemptsLeft": 2,
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>410</td>
            <td>Mã quá 15 phút hoặc đã dùng; không có yêu cầu đăng ký nào cho email này</td>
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
            <td>423</td>
            <td>Sai 5 lần (khóa 15 phút) hoặc 10 lần trong 24 giờ (khóa 24 giờ). Kiểm trước hạn của mã</td>
<td>

```json
{
  "title": "Tạm khóa",
  "status": 423,
  "code": "locked",
  "retryAfterSeconds": 900,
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
  c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c2
  c2{"Email đang khóa nhập mã?"}
  c2 -- Có --> f2["Trả 423"] --> k([Kết thúc])
  c2 -- Không --> c1
  c1{"Mã mới nhất còn hạn, chưa dùng?"}
  c1 -- Không --> f1["Trả 410"] --> k([Kết thúc])
  c1 -- Có --> c3
  c3{"HMAC mã khớp?"}
  c3 -- Không --> f3["Tăng số lần sai có điều kiện;<br/>đủ 5 thì hủy mã, khóa. Trả 400 hoặc 423"] --> k([Kết thúc])
  c3 -- Có --> ok0
  ok0["Đánh dấu mã đã dùng, tạo vé 15 phút (lưu hash)"] --> ok1
  ok1["Trả 200 + vé"] --> k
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
  K->>B: Gõ mã 6 số
  B->>F: POST /signup/verify-code
  F->>A: POST /api/auth/signup/verify-code
  alt IP quá 30 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Không phải 6 chữ số
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô mã
  else Hợp lệ
    A->>D: Đọc yêu cầu mới nhất của email
    alt Đang khóa nhập mã
      A-->>F: 423 + retryAfterSeconds
      F-->>B: Báo chờ, nhắc dùng link trong email
    else Không có, hết hạn hoặc đã dùng
      A-->>F: 410 link_expired
      F-->>B: Báo mã hết hạn, nút Gửi lại
    else Mã sai
      A->>D: UPDATE code_attempts = code_attempts + 1 WHERE code_attempts < 5
      A-->>F: 400 invalid_code + attemptsLeft (hoặc 423 nếu vừa đủ 5)
      F-->>B: Báo sai, còn N lần
    else Mã đúng
      A->>D: Đánh dấu đã dùng, tạo vé 15 phút (lưu hash)
      A-->>F: 200 + completionToken
      F-->>B: Form đặt mật khẩu
    end
  end
```
