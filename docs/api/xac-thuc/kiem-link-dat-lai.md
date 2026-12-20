# GET /api/auth/password-reset/links/{token} – Kiểm link đặt lại mật khẩu

[TOC]

---
## Overview

Khách bấm link đặt lại trong email; BFF hỏi API link còn dùng được không trước khi hiện form mật khẩu mới. Không tiêu thụ link (bộ quét link của hộp thư mở trước vẫn an toàn). Liên quan: FR-10, UC-03, BR-40, TC-49, TC-151.

## API Specification

| API        | URL                                    |
| ---------- | -------------------------------------- |
| GET        | /api/auth/password-reset/links/{token} |
| Permission | Khách (qua BFF: cần `X-LearnOps-Internal-Key`, `X-LearnOps-Client-IP`) |

## Request sample

Không có body.

| Field | Description                                  | Data Type | Examples    |
| ----- | -------------------------------------------- | --------- | ----------- |
| token | Token trong link (trên URL), DB chỉ lưu hash | string    | `pr_7Hk...` |

## Response sample

200 OK

```json
{
  "email": "lo***@example.com",
  "expiresAt": "2026-12-18T10:30:00Z"
}
```

| Field     | Description            | Data Type | Examples               |
| --------- | ---------------------- | --------- | ---------------------- |
| email     | Email đã che một phần  | string    | `lo***@example.com`    |
| expiresAt | Hạn của link (30 phút) | datetime  | `2026-12-18T10:30:00Z` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>410</td>
            <td>Link không có, quá 30 phút hoặc đã dùng</td>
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
  c1{"Link có, chưa dùng, còn hạn?"}
  c1 -- Không --> f1["Trả 410"] --> k([Kết thúc])
  c1 -- Có --> ok0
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
  K->>B: Bấm link đặt lại trong email
  B->>F: GET /reset-password?token=...
  F->>A: GET /api/auth/password-reset/links/{token}
  A->>D: Tìm theo hash token (bỏ qua nếu vượt giới hạn IP)
  alt IP quá 30 lần/phút
    A-->>F: 429 + Retry-After
    F-->>B: Báo thử lại sau N giây
  else Hết hạn hoặc đã dùng
    A-->>F: 410 link_expired
    F-->>B: Báo hết hạn, nút Yêu cầu link mới
  else Còn hạn
    A-->>F: 200
    F-->>B: Form mật khẩu mới
  end
```
