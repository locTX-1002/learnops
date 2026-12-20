# POST /api/items/{id}/move – Chuyển mục sang tuần khác, đổi thứ tự

[TOC]

---
## Overview

Menu "Chuyển sang tuần…" và nút lên/xuống trong menu "⋯" của mục (dùng được bằng bàn phím, trình đọc màn hình, điện thoại; kéo thả đợt 3). Tuần đích phải cùng lộ trình. Kiểm phiên bản của mục. Liên quan: FR-14, UC-07 A1, TC-17.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| POST       | /api/items/{id}/move |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "targetWeekId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 1,
  "version": 3
}
```

| Field        | Description                                              | Data Type | Examples      |
| ------------ | -------------------------------------------------------- | --------- | ------------- |
| targetWeekId | Tuần đích (cùng lộ trình); bỏ trống là giữ tuần hiện tại | uuid?     | `1a2b3c4d...` |
| position     | Vị trí trong tuần đích (1 = đầu)                         | int       | `1`           |
| version      | Phiên bản mục                                            | int       | `3`           |

## Response sample

200 OK

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "weekId": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "position": 1,
  "version": 4,
  "sourceWeekPercent": 0,
  "targetWeekPercent": 50
}
```

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tuần đích khác lộ trình, ở thùng rác, hoặc vị trí ngoài khoảng</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "targetWeekId": [
      "Tuần đích phải cùng lộ trình."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Không có, đã ở thùng rác, hoặc của người khác</td>
<td>

```json
{
  "title": "Không tìm thấy",
  "status": 404,
  "code": "not_found",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>409</td>
            <td>Phiên bản gửi lên đã cũ (nơi khác vừa sửa)</td>
<td>

```json
{
  "title": "Dữ liệu vừa thay đổi ở nơi khác",
  "status": 409,
  "code": "version_conflict",
  "currentVersion": 6,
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
  c0{"Mục của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Tuần đích hợp lệ?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"version khớp?"}
  c2 -- Không --> f2["Trả 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Chuyển mục, đánh số lại hai tuần, ghi nhật ký"] --> ok1
  ok1["Trả 200 + % hai tuần"] --> k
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
  N->>B: Chọn Chuyển sang tuần 3
  B->>F: POST /items/{id}/move
  F->>A: POST /api/items/{id}/move
  alt Không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Tuần đích sai
    A-->>F: 400
    F-->>B: Báo lỗi
  else Phiên bản lệch
    A-->>F: 409
    F-->>B: Báo vừa thay đổi, nút Tải lại
  else Hợp lệ
    A->>D: Đổi week_id, position, row_version + 1, ghi nhật ký
    A-->>F: 200
    F-->>B: Hiện mục ở tuần mới
  end
```
