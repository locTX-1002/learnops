# GET /api/auth/signup/links/{token} – Kiểm link đăng ký

[TOC]

---
## Overview

Khách bấm link trong email; BFF gọi API để biết link còn dùng được không rồi mới hiện form đặt mật khẩu. **Không tiêu thụ link**: bộ quét link của hộp thư mở trước cũng không làm link hỏng; link chỉ bị dùng khi gửi form (POST /api/auth/signup/complete). Gửi lại email không làm link cũ mất hiệu lực: link nào dùng trước thì tạo tài khoản, link còn lại báo đã có tài khoản (BR-39). Trang của BFF không gửi Referer. Liên quan: FR-01, UC-01, BR-39, BR-40, TC-104, TC-130, TC-150, TC-151.

## API Specification

| API        | URL                            |
| ---------- | ------------------------------ |
| GET        | /api/auth/signup/links/{token} |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

Không có body. `token` lấy từ link trong email.

| Field | Description                                  | Data Type | Examples    |
| ----- | -------------------------------------------- | --------- | ----------- |
| token | Token trong link (trên URL), DB chỉ lưu hash | string    | `sg_Q2x...` |

## Response sample

200 OK

```json
{
  "email": "lo***@example.com",
  "expiresAt": "2026-12-19T10:00:00Z"
}
```

| Field     | Description                           | Data Type | Examples               |
| --------- | ------------------------------------- | --------- | ---------------------- |
| email     | Email đã che một phần, hiện trên form | string    | `lo***@example.com`    |
| expiresAt | Hạn của link (24 giờ từ lúc gửi)      | datetime  | `2026-12-19T10:00:00Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>410</td>
            <td>Link không có, quá 24 giờ hoặc chính link này đã dùng. Cùng một lỗi cho mọi trường hợp</td>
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
            <td>409</td>
            <td>Link còn hạn nhưng email đã có tài khoản (đăng ký xong bằng link khác hoặc bằng mã)</td>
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
            <td>429</td>
            <td>Một IP gọi quá 30 lần/phút, tính chung các API dùng link, mã và vé (BR-40). Header <code>Retry-After</code></td>
<td>

```json
{
  "title": "Thử quá nhiều lần",
  "status": 429,
  "code": "rate_limited",
  "retryAfterSeconds": 60,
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
  c0{"IP trong giới hạn 30 lần/phút?"}
  c0 -- Không --> f0["Trả 429"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Hash token có trong DB,<br/>chưa dùng, còn hạn?"}
  c1 -- Không --> f1["Trả 410"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Email đã có tài khoản?"}
  c2 -- Có --> f2["Trả 409 already_registered"] --> k([Kết thúc])
  c2 -- Không --> ok0
  ok0["Trả 200 + email đã che"] --> k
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
  K->>B: Bấm link trong email
  B->>F: GET /signup/set-password?token=...
  F->>A: GET /api/auth/signup/links/{token}
  A->>D: Tìm theo hash token (bỏ qua nếu vượt giới hạn IP)
  alt IP quá 30 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Không có, hết hạn hoặc đã dùng
    A-->>F: 410 link_expired
    F-->>B: Báo link hết hạn, nút Gửi lại email
  else Email đã có tài khoản
    A-->>F: 409 already_registered
    F-->>B: Báo bạn đã có tài khoản, nút Đăng nhập
  else Còn hạn
    A-->>F: 200 + email đã che
    F-->>B: Form đặt mật khẩu (không gửi Referer)
  end
```
