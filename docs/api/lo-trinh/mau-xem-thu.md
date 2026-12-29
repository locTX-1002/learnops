# GET /api/roadmap-templates/{templateId}/items/{number} – Xem thử một bài của khóa mẫu

[TOC]

---
## Overview

Đọc nội dung một bài của khóa mẫu trước khi lên tàu. Không tạo lộ trình, không ghi gì vào DB. Nội dung theo `uiLanguage` của tài khoản. `number` đếm từ 1 xuyên suốt cả khóa, nên nút "Bài trước", "Bài sau" chỉ cần trừ hoặc cộng 1. Bài tập của tuần không trả ở đây. Liên quan: FR-18, BR-48, TC-233.

## API Specification

| API        | URL |
| ---------- | --- |
| GET        | /api/roadmap-templates/{templateId}/items/{number} |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "templateId": "devops",
  "templateTitle": "DevOps",
  "number": 4,
  "itemCount": 28,
  "weekPosition": 2,
  "weekName": "Docker cơ bản",
  "title": "Viết Dockerfile cho một API",
  "descriptionMd": "**Học để làm gì:** ...",
  "resourceUrl": "https://docs.docker.com/get-started/"
}
```

| Field         | Description                              | Data Type | Examples |
| ------------- | ---------------------------------------- | --------- | -------- |
| number        | Số thứ tự bài trong cả khóa, đếm từ 1    | int       | `4`      |
| itemCount     | Tổng số bài của khóa                     | int       | `28`     |
| descriptionMd | Nội dung bài (markdown), `null` nếu mẫu không có | string? | |
| resourceUrl   | Link tài liệu, `null` nếu không có       | string?   | `https://docs.docker.com/get-started/` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>404</td>
            <td>Không có khóa mẫu này, hoặc <code>number</code> nhỏ hơn 1 hay lớn hơn số bài</td>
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
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0
  c0{"Có khóa mẫu và số bài?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Lấy bài theo ngôn ngữ của người dùng"] --> ok1
  ok1["Trả 200"] --> k
```

## Sequence Diagram

```mermaid
sequenceDiagram
  autonumber
  actor N as Người dùng
  participant B as Trình duyệt
  participant F as BFF
  participant A as API
  N->>B: Bấm một bài ở phần xem thử
  B->>F: GET /roadmap-templates/devops/items/4
  F->>A: GET /api/roadmap-templates/devops/items/4
  alt Không có khóa hoặc bài này
    A-->>F: 404 not_found
    F-->>B: Báo bài không còn, về danh sách khóa
  else Có
    A-->>F: 200 + nội dung bài
    F-->>B: Hiện bài, không có ô tích
  end
```
