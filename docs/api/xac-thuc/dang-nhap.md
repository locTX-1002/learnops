# POST /api/auth/login – Đăng nhập

[TOC]

---
## Overview

BFF gửi email + mật khẩu người dùng nhập; API kiểm giới hạn IP, khóa đăng nhập, chống bot rồi mật khẩu; đúng thì tạo phiên và trả access token (5 phút) + refresh token cho BFF. Trình duyệt không bao giờ nhận token, chỉ nhận cookie `__Host-sid` do BFF đặt (ADR-0003). Liên quan: FR-01, UC-02, BR-40, BR-46, ADR-0004.

Thứ tự kiểm: giới hạn IP (trước khi đọc DB) → khóa email + IP → Turnstile (khi đã sai từ 3 lần liên tiếp) → mật khẩu. Email chưa có tài khoản vẫn tính sai, vẫn bị khóa, vẫn chạy băm mật khẩu giả để thời gian phản hồi như nhau (STRIDE I2, TC-160), và trả đúng cùng một câu như sai mật khẩu, nên không dò được email nào tồn tại. Hết 15 phút khóa thì bộ đếm về 0. Bộ đếm này dùng chung với xác thực lại và đổi mật khẩu.

## API Specification

| API        | URL               |
| ---------- | ----------------- |
| POST       | /api/auth/login   |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

```json
{
  "email": "loc@example.com",
  "password": "mat-khau-cua-loc",
  "turnstileToken": "0.zqF8...",
  "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ..."
}
```

| Field          | Description                                                        | Data Type | Examples          |
| -------------- | ------------------------------------------------------------------ | --------- | ----------------- |
| email          | Email đăng nhập, không phân biệt hoa thường (BR-02)                | string    | `loc@example.com` |
| password       | Mật khẩu                                                           | string    | `mat-khau-cua-loc` |
| turnstileToken | Token Cloudflare Turnstile; chỉ bắt buộc khi lần trước API trả `turnstileRequired: true` | string? | `0.zqF8...` |
| userAgent      | User-Agent của trình duyệt, BFF chuyển tiếp để hiện ở danh sách thiết bị | string | `Mozilla/5.0 ...` |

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

| Field                 | Description                                             | Data Type | Examples |
| --------------------- | ------------------------------------------------------- | --------- | -------- |
| sessionId             | Id phiên ở API, BFF lưu kèm `bff.sessions`              | uuid      | `7d0b6c2e-...` |
| accessToken           | JWT, sống 5 phút                                        | string    | `eyJhbGci...` |
| accessTokenExpiresAt  | Thời điểm hết hạn access token (UTC)                    | datetime  | `2026-12-18T10:05:00Z` |
| refreshToken          | Refresh token dùng một lần, xoay vòng (BR-18)           | string    | `rt_5nq2v9...` |
| refreshTokenExpiresAt | Hết hạn nếu 7 ngày không dùng; phiên tối đa 90 ngày     | datetime  | `2026-12-25T10:00:00Z` |
| user                  | Thông tin để BFF dựng giao diện ngay sau khi đăng nhập  | object    | |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu email/mật khẩu, email sai dạng hoặc mật khẩu trên 128 ký tự</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": { "email": ["Email không đúng định dạng."] },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>401</td>
            <td>Sai email hoặc mật khẩu (cả email chưa có tài khoản). Từ lần sai thứ 3 liên tiếp kèm <code>turnstileRequired: true</code></td>
<td>

```json
{
  "title": "Sai email hoặc mật khẩu",
  "status": 401,
  "code": "invalid_credentials",
  "turnstileRequired": true,
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>403</td>
            <td>Đã sai từ 3 lần liên tiếp mà thiếu hoặc sai token Turnstile. Turnstile lỗi hoặc quá 3 giây thì cho qua, không trả lỗi này</td>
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
            <td>423</td>
            <td>Cặp email + IP đã sai 5 lần liên tiếp: khóa đăng nhập bằng mật khẩu 15 phút, kể cả mật khẩu đúng. IP khác vẫn đăng nhập được</td>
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
            <td>429</td>
            <td>Một IP gọi quá 20 lần/phút (BR-40), chặn trước khi đọc DB. Header <code>Retry-After</code></td>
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
            <td colspan="3">Lỗi chung (401 khóa nội bộ, 500): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> r{IP quá 20 lần/phút?}
  r -- Có --> e429[Trả 429] --> k([Kết thúc])
  r -- Không --> v{Dữ liệu hợp lệ?}
  v -- Không --> e400[Trả 400] --> k
  v -- Có --> l{Email + IP đang bị khóa?}
  l -- Có --> e423[Trả 423 + thời gian chờ] --> k
  l -- Không --> t{Đã sai từ 3 lần liên tiếp?}
  t -- Có --> tk{Token Turnstile đúng<br/>hoặc Turnstile lỗi?}
  tk -- Không --> e403[Trả 403] --> k
  tk -- Có --> p
  t -- Không --> p{Mật khẩu đúng?}
  p -- Sai --> c[Tăng bộ đếm sai;<br/>đủ 5 thì khóa 15 phút] --> e401[Trả 401] --> k
  p -- Đúng --> ok[Xóa bộ đếm, tạo phiên<br/>và refresh token] --> r200[Trả 200 + token] --> k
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
  K->>B: Nhập email, mật khẩu
  B->>F: POST /login (+ token Turnstile nếu được yêu cầu)
  F->>A: POST /api/auth/login + IP thật + khóa nội bộ
  alt IP quá 20 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Thiếu hoặc sai dạng
    A-->>F: 400 validation_failed
    F-->>B: Báo lỗi tại ô nhập
  else Hợp lệ, trong giới hạn
    A->>D: Đọc khóa (email + IP), bộ đếm, người dùng
    alt Đang bị khóa
      A-->>F: 423 + retryAfterSeconds
      F-->>B: Báo thời gian chờ, nút Đặt lại mật khẩu
    else Đã sai từ 3 lần, token Turnstile sai hoặc thiếu
      A->>T: Kiểm token (tối đa 3 giây)
      A-->>F: 403 turnstile_required
      F-->>B: Hiện Turnstile, gửi lại
    else Sai mật khẩu
      A->>D: Tăng bộ đếm sai (đủ 5 thì khóa 15 phút)
      A-->>F: 401 invalid_credentials (+ turnstileRequired)
      F-->>B: Báo lỗi chung, hiện Turnstile nếu cần
    else Đúng mật khẩu
      A->>D: Xóa bộ đếm, tạo phiên + refresh token (hash)
      A-->>F: 200 + access token + refresh token
      F->>D: Ghi bff.sessions (token mã hóa)
      F-->>B: Cookie __Host-sid, về trang đang mở dở
    end
  end
```
