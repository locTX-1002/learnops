# GET /api/roadmaps/{id} – Chi tiết lộ trình

[TOC]

---
## Overview

Lộ trình kèm các tuần và mục học (chưa xóa) theo thứ tự, phần trăm từng tuần và cả lộ trình, các phiên bản dùng cho chống ghi đè (BR-23). Tuần không còn mục có `percent: null` (giao diện ghi "Chưa có mục"). Mỗi tuần kèm trạng thái mở và bài tập (BR-50). Liên quan: FR-03, FR-14, FR-17, BR-21, BR-23, BR-50.

## API Specification

| API        | URL                |
| ---------- | ------------------ |
| GET        | /api/roadmaps/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body. `id` trên URL.

## Response sample

200 OK

```json
{
  "id": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "title": "Fullstack .NET + Next.js",
  "structureVersion": 5,
  "percent": 41,
  "doneCount": 10,
  "totalCount": 24,
  "templateId": "fullstack-dotnet",
  "status": "studying",
  "weeks": [
    {
      "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
      "position": 2,
      "name": "EF Core",
      "version": 4,
      "percent": 50,
      "isOpen": true,
      "homework": {
        "id": "0f9e8d7c-6b5a-4c4d-8e3f-2a1b0c9d8e7f",
        "isSubmitted": false
      },
      "items": [
        {
          "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
          "position": 1,
          "title": "Quan hệ một-nhiều",
          "status": "in_progress",
          "version": 3,
          "noteCount": 2,
          "errorLogCount": 1,
          "playKey": null
        }
      ]
    }
  ]
}
```

| Field                     | Description                                  | Data Type | Examples                      |
| ------------------------- | -------------------------------------------- | --------- | ----------------------------- |
| structureVersion          | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`                           |
| templateId | Mã khóa mẫu; `null` là lộ trình tự tạo (BR-55) | string? | `devops` |
| status | Trạng thái khóa, tính lúc đọc: `done` là 100% và nộp hết bài tập (BR-58) | string | `studying`, `paused`, `done` |
| weeks[].version           | Phiên bản của tuần                           | int       | `4`                           |
| weeks[].percent           | `null` nếu tuần không còn mục                | int?      | `50`                          |
| weeks[].isOpen | `false` khi tuần đứng trước còn bài tập chưa nộp: chưa tích xong mục được | bool | `true` |
| weeks[].homework | Bài tập của tuần; `null` nếu không có | object? | |
| weeks[].items[].status    | Trạng thái mục                               | string    | `todo`, `in_progress`, `done` |
| weeks[].items[].noteCount | Số ghi chú gắn vào (hiện chip)               | int       | `2`                           |
| weeks[].items[].playKey | Mã màn chơi của bài; `null` nếu bài không có (BR-60) | string? | `tone-track` |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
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
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0
  c0{"Lộ trình của mình,<br/>chưa ở thùng rác?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> ok0
  ok0["Đọc tuần, mục, đếm ghi chú/lỗi"] --> ok1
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
  N->>B: Mở một lộ trình
  B->>F: GET /roadmaps/{id}
  F->>A: GET /api/roadmaps/{id}
  alt Không có hoặc của người khác
    A->>D: Tìm theo id + user_id
    A-->>F: 404 not_found
    F-->>B: Trang không tìm thấy
  else Có
    A->>D: Đọc weeks, items, đếm liên kết
    A-->>F: 200 + lộ trình
    F-->>B: Hiện tuần và mục
  end
```
