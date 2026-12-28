# GET /api/roadmaps – Danh sách lộ trình

[TOC]

---
## Overview

Danh sách lộ trình của người dùng (không gồm thùng rác), mới sửa lên trước (sửa tuần hoặc mục bên trong cũng tính), kèm phần trăm, trạng thái và bài nên học tiếp. Có cả khóa đang tạm dừng: trang Khóa học hiện mọi khóa, nút đổi khóa chỉ hiện khóa đang học. Một người có nhiều lộ trình; số lượng nhỏ nên chưa phân trang. Liên quan: FR-03, FR-18, BR-55, BR-57, BR-58, TC-229, TC-231.

## API Specification

| API        | URL           |
| ---------- | ------------- |
| GET        | /api/roadmaps |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "items": [
    {
      "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
      "title": "Fullstack .NET + Next.js",
      "percent": 41,
      "doneCount": 10,
      "totalCount": 24,
      "updatedAt": "2026-12-18T10:00:00Z",
      "templateId": "fullstack-dotnet",
      "status": "studying",
      "nextStep": {
        "type": "item",
        "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
        "title": "Quan hệ một-nhiều",
        "weekPosition": 2
      }
    }
  ]
}
```

| Field           | Description                   | Data Type | Examples |
| --------------- | ----------------------------- | --------- | -------- |
| items[].percent | BR-21, làm tròn xuống; `null` nếu chưa có mục | int?      | `41`     |
| items[].templateId | Mã khóa mẫu; `null` là lộ trình tự tạo (BR-55) | string? | `devops` |
| items[].status | Trạng thái khóa, tính lúc đọc: `done` là 100% và nộp hết bài tập (BR-58) | string | `studying`, `paused`, `done` |
| items[].nextStep | Bài nên học tiếp (BR-57); `null` là đã học hết hoặc chưa có mục | object? | |
| items[].nextStep.type | Loại: mục học hoặc bài tập của tuần. Là bài tập thì `title` bằng `null` | string | `item`, `homework` |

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
  s([Bắt đầu]) --> c0
  c0{"Phiên hợp lệ?"}
  c0 -- Không --> f0["Trả 401"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc lộ trình của user, bỏ thùng rác,<br/>tính trạng thái và bài nên học tiếp"] --> ok1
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
  participant D as PostgreSQL
  N->>B: Mở Lộ trình
  B->>F: GET /roadmaps
  F->>A: GET /api/roadmaps
  alt Phiên hợp lệ
    A->>D: Đọc lộ trình, tuần, mục, bài tập
    A-->>F: 200 + danh sách
    F-->>B: Hiện danh sách

  else Hết phiên
    A-->>F: 401
    F-->>B: Về trang đăng nhập
  end
```
