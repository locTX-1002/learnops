# GET /api/dashboard – Tổng quan

[TOC]

---
## Overview

Dữ liệu trang Tổng quan: với mỗi lộ trình, phần trăm hoàn thành và **tuần hiện tại** (tuần đầu tiên còn mục chưa xong) kèm danh sách mục để tích ngay; số bản ghi lỗi tạo trong 7 ngày gần nhất theo giờ Việt Nam, không tính thùng rác. Chưa có lộ trình thì `roadmaps` rỗng và giao diện hiện nút "Tạo lộ trình đầu tiên". Liên quan: FR-03, BR-21, BR-44, TC-13, TC-94, TC-116, TC-123.

## API Specification

| API        | URL            |
| ---------- | -------------- |
| GET        | /api/dashboard |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

## Request sample

Không có body.

## Response sample

200 OK

```json
{
  "roadmaps": [
    {
      "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
      "title": "Fullstack .NET + Next.js",
      "percent": 42,
      "doneCount": 10,
      "totalCount": 24,
      "currentWeek": {
        "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
        "position": 2,
        "name": "EF Core",
        "items": [
          {
            "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
            "title": "Quan hệ một-nhiều",
            "status": "in_progress",
            "version": 3
          }
        ]
      }
    }
  ],
  "errorLogsLast7Days": 5
}
```

| Field                  | Description                                                      | Data Type | Examples |
| ---------------------- | ---------------------------------------------------------------- | --------- | -------- |
| roadmaps[].percent     | Số mục xong / tổng mục chưa xóa; `null` nếu lộ trình chưa có mục | int?      | `42`     |
| roadmaps[].currentWeek | Tuần đầu tiên còn mục chưa xong; `null` nếu đã xong hết          | object?   |          |
| errorLogsLast7Days     | Số lỗi tạo trong 7 ngày gần nhất (UTC+7), bỏ thùng rác           | int       | `5`      |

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
  c0{"Có lộ trình?"}
  c0 -- Không --> f0["Trả 200, roadmaps rỗng"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Tính % từng lộ trình, tìm tuần hiện tại"] --> ok1
  ok1["Đếm lỗi 7 ngày"] --> ok2
  ok2["Trả 200"] --> k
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
  N->>B: Mở Tổng quan
  B->>F: GET /
  F->>A: GET /api/dashboard
  alt Chưa có lộ trình
    A->>D: Đọc roadmaps
    A-->>F: 200, roadmaps rỗng
    F-->>B: Lời dẫn + nút Tạo lộ trình đầu tiên
  else Có lộ trình
    A->>D: Đọc roadmaps, weeks, items chưa xóa
    A->>D: Đếm error_logs 7 ngày
    A-->>F: 200 + dữ liệu
    F-->>B: Danh sách việc tuần này, % từng lộ trình
  end
```
