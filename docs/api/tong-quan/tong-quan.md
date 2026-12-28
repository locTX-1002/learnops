# GET /api/dashboard – Tổng quan

[TOC]

---
## Overview

Dữ liệu trang Tổng quan: với mỗi lộ trình, phần trăm hoàn thành và **tuần hiện tại** (tuần đầu tiên chưa qua, BR-50) kèm danh sách mục để tích ngay, và **danh sách mọi tuần** (chỉ trạng thái, không kèm mục) để giao diện vẽ tuyến tàu: mỗi tuần là một ga; số bản ghi lỗi tạo trong 7 ngày gần nhất theo giờ Việt Nam, không tính thùng rác. Giao diện chỉ vẽ khoảng 7 ga quanh ga hiện tại, phần còn lại gộp thành "… N ga"; điện thoại thu thành một dòng "Ga 2/10". Chưa có lộ trình thì `roadmaps` rỗng và giao diện hiện nút "Tạo lộ trình đầu tiên" cạnh nút "Chọn lộ trình mẫu" (FR-16). Khóa tạm dừng không trả ở đây. Liên quan: FR-03, FR-16, FR-18, BR-21, BR-44, TC-13, TC-94, TC-116, TC-123, TC-188, TC-196, TC-197, TC-201.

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
      "percent": 71,
      "doneCount": 5,
      "totalCount": 7,
      "templateId": "fullstack-dotnet",
      "status": "studying",
      "nextStep": {
        "type": "item",
        "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
        "title": "Quan hệ một-nhiều",
        "weekPosition": 2
      },
      "currentWeek": {
        "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
        "position": 2,
        "name": "EF Core",
        "homework": {
          "id": "0f9e8d7c-6b5a-4c4d-8e3f-2a1b0c9d8e7f",
          "isSubmitted": false
        },
        "items": [
          {
            "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
            "title": "Quan hệ một-nhiều",
            "status": "in_progress",
            "version": 3,
            "noteCount": 2,
            "errorLogCount": 1
          }
        ]
      },
      "weeks": [
        {
          "id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
          "position": 1,
          "name": "Nền tảng",
          "state": "done",
          "percent": 100,
          "doneCount": 3,
          "totalCount": 3
        },
        {
          "id": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
          "position": 2,
          "name": "EF Core",
          "state": "current",
          "percent": 50,
          "doneCount": 2,
          "totalCount": 4
        },
        {
          "id": "7e6d5c4b-3a2f-4e1d-8c0b-9a8f7e6d5c4b",
          "position": 3,
          "name": null,
          "state": "empty",
          "percent": null,
          "doneCount": 0,
          "totalCount": 0
        }
      ]
    }
  ],
  "errorLogsLast7Days": 5
}
```

| Field                                    | Description                                                                                  | Data Type | Examples  |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- | --------- | --------- |
| roadmaps[]                               | Lộ trình chưa xóa và không tạm dừng (BR-58), mới sửa lên trước (`updated_at DESC, id DESC`, BR-21) | array | |
| roadmaps[].percent                       | Số mục xong / tổng mục chưa xóa, làm tròn xuống; `null` nếu lộ trình chưa có mục                             | int?      | `71`      |
| roadmaps[].templateId | Mã khóa mẫu; `null` là lộ trình tự tạo (BR-55) | string? | `devops` |
| roadmaps[].status | `done` là 100% và nộp hết bài tập (BR-58) | string | `studying`, `done` |
| roadmaps[].nextStep | Bài nên học tiếp (BR-57), cùng dạng với [danh sách lộ trình](../lo-trinh/danh-sach.md); `null` là không còn gì để học tiếp | object? | |
| roadmaps[].currentWeek                   | Tuần đầu tiên chưa qua: còn bài tập chưa nộp, hoặc không có bài tập mà còn mục chưa xong. Đã qua hết thì là tuần đầu tiên còn mục chưa xong; `null` nếu đã xong hết hoặc chưa có mục nào. `items` gồm cả mục đã xong để bỏ tích được, theo `position` tăng dần | object?   |           |
| roadmaps[].currentWeek.homework | Bài tập của tuần hiện tại, để hiện "Chưa nộp bài"; `null` nếu không có | object? | |
| roadmaps[].currentWeek.items[].noteCount | Số ghi chú gắn vào mục (hiện cạnh tên mục)                                                   | int       | `2`       |
| roadmaps[].weeks[]                       | Mọi tuần chưa xóa của lộ trình, theo thứ tự, để vẽ các ga                                    | array     |           |
| roadmaps[].weeks[].state                 | `done`: đã nộp bài tập, hoặc không có bài tập và mọi mục đã xong, kể cả khi đứng sau tuần hiện tại · `current`: tuần hiện tại · `todo`: chưa qua · `empty`: chưa có mục và bài tập | string    | `current` |
| roadmaps[].weeks[].percent               | Phần trăm hoàn thành của tuần (FR-03); `null` khi tuần chưa có mục (BR-21)                   | int?      | `50`      |
| errorLogsLast7Days                       | Số lỗi tạo từ 0:00 giờ Việt Nam của ngày cách đây 6 ngày tới lúc gọi (7 ngày lịch, gồm hôm nay), bỏ thùng rác                                       | int       | `5`       |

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
  s([Bắt đầu]) --> d["Đếm lỗi 7 ngày"] --> c0{"Có lộ trình?"}
  c0 -- Không --> f0["Trả 200, roadmaps rỗng,<br/>vẫn có số lỗi"] --> k([Kết thúc])
  c0 -- Có --> ok0["Tính % từng lộ trình, tìm tuần hiện tại,<br/>trạng thái từng tuần"] --> ok2["Trả 200"] --> k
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
  A->>D: Đếm error_logs 7 ngày
  A->>D: Đọc roadmaps chưa xóa, không tạm dừng, cùng weeks, items, homeworks
  alt Chưa có lộ trình
    A-->>F: 200, roadmaps rỗng + số lỗi 7 ngày
    F-->>B: Lời dẫn + nút Tạo lộ trình đầu tiên, Chọn lộ trình mẫu
  else Có lộ trình
    A-->>F: 200 + dữ liệu
    F-->>B: Danh sách việc tuần này, % từng lộ trình
  end
```
