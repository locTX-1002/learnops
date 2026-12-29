# POST /api/auth/refresh – Làm mới token

[TOC]

---
## Overview

BFF gọi khi access token hết hạn. Mỗi IP gọi tối đa 60 lần/phút (BR-40), chặn trước khi đọc DB và không thu hồi phiên. Refresh token dùng một lần: mỗi lần làm mới, API đánh dấu token cũ đã dùng và cấp token mới (xoay vòng). Token đã dùng mà bị gửi lại nghĩa là bị đánh cắp: thu hồi cả phiên, hẹn email cảnh báo. BFF bảo đảm mỗi phiên chỉ làm mới một lần cùng lúc (single-flight, ADR-0003), nên không tự kích hoạt phát hiện dùng lại. Phiên đã thu hồi hoặc hết hạn thì trả `expired` luôn, không gửi thêm email cảnh báo. API đã đổi token mà BFF không nhận được trả lời (mất mạng, quá giờ) thì lần sau bị coi là dùng lại, người dùng phải đăng nhập lại: rủi ro đã chấp nhận (ADR-0003). Liên quan: FR-12, UC-02 A1–A2, BR-17, BR-18, BR-40, TC-58, TC-101, TC-153, TC-241.

## API Specification

| API        | URL               |
| ---------- | ----------------- |
| POST       | /api/auth/refresh |
| Permission | BFF (cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`), gửi refresh token của phiên |

## Request sample

```json
{
  "refreshToken": "rt_5nq2v9..."
}
```

| Field        | Description                      | Data Type | Examples       |
| ------------ | -------------------------------- | --------- | -------------- |
| refreshToken | Refresh token hiện tại của phiên | string    | `rt_5nq2v9...` |

## Response sample

200 OK

```json
{
  "sessionId": "7d0b6c2e-1f7a-4a59-9a8e-2b8f0c1d3e44",
  "accessToken": "eyJhbGciOiJFUzI1NiIs...",
  "accessTokenExpiresAt": "2026-12-18T10:05:00Z",
  "refreshToken": "rt_5nq2v9...",
  "refreshTokenExpiresAt": "2026-12-25T10:00:00Z"
}
```

| Field                 | Description                                         | Data Type | Examples               |
| --------------------- | --------------------------------------------------- | --------- | ---------------------- |
| sessionId             | Id phiên ở API, BFF lưu kèm `bff.sessions`          | uuid      | `7d0b6c2e-...`         |
| accessToken           | JWT, sống 5 phút                                    | string    | `eyJhbGci...`          |
| refreshToken          | Dùng một lần, xoay vòng (BR-18)                     | string    | `rt_5nq2v9...`         |
| refreshTokenExpiresAt | Hết hạn nếu 7 ngày không dùng; phiên tối đa 90 ngày | datetime  | `2026-12-25T10:00:00Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>401</td>
            <td>Refresh token không có, hết hạn (7 ngày không dùng hoặc quá 90 ngày), hoặc phiên đã thu hồi</td>
<td>

```json
{
  "title": "Chưa đăng nhập hoặc phiên đã hết",
  "status": 401,
  "code": "unauthenticated",
  "reason": "expired",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>401</td>
            <td>Refresh token đã dùng bị gửi lại: thu hồi cả phiên, hẹn email cảnh báo</td>
<td>

```json
{
  "title": "Chưa đăng nhập hoặc phiên đã hết",
  "status": 401,
  "code": "unauthenticated",
  "reason": "reused",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>429</td>
            <td>Một IP gọi quá 60 lần/phút (BR-40), chặn trước khi đọc DB và không thu hồi phiên. Header <code>Retry-After</code></td>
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
  ip{"IP quá 60 lần/phút?"}
  ip -- Có --> fip["Trả 429"] --> k([Kết thúc])
  ip -- Không --> c0
  c0{"Hash token có trong DB?"}
  c0 -- Không --> f0["Trả 401"] --> k
  c0 -- Có --> c1
  c1{"Phiên còn hạn, chưa thu hồi?"}
  c1 -- Không --> f1["Trả 401 expired"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"Token chưa dùng?"}
  c2 -- Không --> f2["Thu hồi phiên, hẹn email cảnh báo.<br/>Trả 401 reused"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Đánh dấu token cũ đã dùng, tạo token mới"] --> ok1
  ok1["Trả 200 + cặp token mới"] --> k
```

## Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  participant F as BFF
  participant A as API
  participant D as PostgreSQL
  F->>A: POST /api/auth/refresh (R1)
  alt IP quá 60 lần/phút
    A-->>F: 429 + Retry-After
  else Trong giới hạn
    A->>D: Tìm R1 theo hash
    alt Không có, hết hạn hoặc phiên đã thu hồi
      A-->>F: 401 unauthenticated (expired)
      F->>D: Xóa bff.sessions
      Note over F: Trình duyệt về trang đăng nhập, nháp giữ lại
    else R1 đã dùng
      A->>D: Thu hồi phiên, ghi email cảnh báo vào outbox
      A-->>F: 401 unauthenticated (reused)
      F->>D: Xóa bff.sessions
    else R1 hợp lệ
      A->>D: Đánh dấu R1 đã dùng, tạo R2
      A-->>F: 200 + access token mới + R2
      F->>D: Lưu token mới nếu token_version chưa đổi
    end
  end
```
