# PATCH /api/me/preferences – Đổi tên hiển thị, ngôn ngữ, sáng/tối

[TOC]

---
## Overview

Lưu tên hiển thị, ngôn ngữ, giao diện và mục tiêu ngày vào tài khoản. Với ngôn ngữ và giao diện, trình duyệt đổi giao diện ngay và ghi cookie trước, không chờ API (không mất dữ liệu đang soạn); gửi trường nào thì đổi trường đó, trường vắng mặt hoặc `null` thì giữ nguyên. Giá trị phải khớp đúng chữ thường trong danh sách (`"EN"` bị từ chối). Liên quan: FR-01, FR-11, FR-21, BR-49, BR-70, UC-09, TC-52, TC-97, TC-205, TC-247.

## API Specification

| API        | URL                 |
| ---------- | ------------------- |
| PATCH      | /api/me/preferences |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

```json
{
  "displayName": "Lộc",
  "uiLanguage": "en",
  "uiTheme": "dark",
  "dailyGoal": 2
}
```

| Field      | Description | Data Type | Examples                  |
| ---------- | ----------- | --------- | ------------------------- |
| displayName | Tùy chọn, 1–50 ký tự sau khi cắt khoảng trắng | string? | `Lộc`          |
| uiLanguage | Tùy chọn    | string?   | `vi`, `en`                |
| uiTheme    | Tùy chọn    | string?   | `light`, `dark`, `system` |
| dailyGoal  | Tùy chọn, số nguyên từ 1 đến 3 (BR-70) | int? | `1`, `2`, `3` |

## Response sample

204 No Content

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên trống hoặc quá 50 ký tự, giá trị ngoài danh sách (lỗi ghi ở trường đó), `dailyGoal` ngoài 1 đến 3, hoặc không gửi trường nào (lỗi ghi ở `preferences`)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "uiLanguage": [
      "Chỉ nhận vi hoặc en."
    ]
  },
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
  c0{"Giá trị hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Cập nhật users"] --> ok1
  ok1["Trả 204"] --> k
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
  N->>B: Chọn English ở Cài đặt
  B->>F: PATCH /preferences (sau khi đã đổi giao diện, ghi cookie)
  F->>A: PATCH /api/me/preferences
  alt Giá trị sai
    A-->>F: 400 validation_failed
    F-->>B: Giữ lựa chọn trong cookie, ghi log
  else Hợp lệ
    A->>D: Cập nhật display_name, ui_language, ui_theme
    A-->>F: 204
    F-->>B: Không đổi gì thêm
  end
```
