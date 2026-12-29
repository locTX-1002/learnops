# GET /api/roadmap-templates – Danh sách lộ trình mẫu

[TOC]

---
## Overview

Trả mọi mẫu kèm tuần và mục để xem trước ngay, không cần gọi thêm API chi tiết. Mẫu là dữ liệu chỉ đọc đi kèm API, không đọc DB ngoài phiên và ngôn ngữ của người dùng. Nội dung theo `uiLanguage` của tài khoản. Không phân trang vì đợt 1 chỉ có 6 mẫu. Đọc nội dung từng bài: [xem thử](mau-xem-thu.md). Liên quan: FR-16, FR-18, UC-11, BR-48, TC-154, TC-159.

## API Specification

| API        | URL                    |
| ---------- | ---------------------- |
| GET        | /api/roadmap-templates |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "items": [
    {
      "id": "devops",
      "title": "DevOps",
      "description": "Từ Docker tới giám sát hệ thống chạy thật.",
      "category": "programming",
      "level": "intermediate",
      "weekCount": 10,
      "itemCount": 28,
      "weeks": [
        {
          "name": "Docker cơ bản",
          "items": [
            {
              "title": "Viết Dockerfile cho một API",
              "resourceUrl": "https://docs.docker.com/get-started/"
            }
          ]
        }
      ]
    }
  ]
}
```

| Field                               | Description                            | Data Type | Examples                               |
| ----------------------------------- | -------------------------------------- | --------- | -------------------------------------- |
| items[].id                          | Mã mẫu, không đổi giữa các bản         | string    | `fullstack-dotnet`, `devops`, `ai-engineer` |
| items[].category                    | Nhóm khóa, dùng cho bộ lọc (FR-18)     | string    | `programming`, `languages`             |
| items[].level                       | Trình độ đầu vào                       | string    | `beginner`, `intermediate`, `advanced` |
| items[].weekCount, itemCount        | Số tuần, số mục                        | int       | `10`, `28`                             |
| items[].weeks[].name                | Tên tuần; thứ tự trong mảng là thứ tự tuần | string | `Docker cơ bản`                        |
| items[].weeks[].items[].resourceUrl | Link tài liệu, `null` nếu không có     | string?   | `https://docs.docker.com/get-started/` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> ok0
  ok0["Đọc ngôn ngữ của người dùng"] --> ok1
  ok1["Lấy các mẫu đã nạp sẵn theo ngôn ngữ"] --> ok2
  ok2["Trả 200"] --> k([Kết thúc])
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
  N->>B: Mở Lộ trình mẫu
  B->>F: GET /roadmap-templates
  F->>A: GET /api/roadmap-templates
  A->>D: Đọc ngôn ngữ của người dùng
  A-->>F: 200 + các mẫu
  F-->>B: Hiện danh sách, mở ra xem trước từng tuần
```
