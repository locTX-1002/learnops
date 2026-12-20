# DELETE /api/weeks/{id} – Xóa tuần

[TOC]

---
## Overview

Xóa một tuần. Tuần còn mục thì giao diện hỏi trước: chuyển các mục sang tuần khác (mặc định tuần trước) hay cho vào thùng rác cùng tuần. Trong một transaction: xóa mềm tuần, chuyển hoặc xóa mềm mục (cùng một lô, nhớ tuần và vị trí cũ để hoàn tác), đánh số lại tuần sau, ghi nhật ký. Liên quan: FR-14, UC-04, TC-18a, TC-18b, TC-111.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| DELETE     | /api/weeks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

Không có body; tham số trên query: `DELETE /api/weeks/{id}?itemsAction=move&targetWeekId=...&structureVersion=5`.

| Field            | Description                                  | Data Type | Examples        |
| ---------------- | -------------------------------------------- | --------- | --------------- |
| itemsAction      | Cách xử lý mục; bắt buộc khi tuần còn mục    | string?   | `move`, `trash` |
| targetWeekId     | Tuần nhận mục khi `move`                     | uuid?     | `1a2b3c4d...`   |
| structureVersion | Phiên bản cấu trúc lộ trình đang giữ (BR-23) | int       | `5`             |

## Response sample

200 OK

```json
{
  "batchId": "b47a2c1d-0e9f-4a8b-7c6d-5e4f3a2b1c0d",
  "undoExpiresAt": "2026-12-18T10:00:10Z",
  "unlinkedNotes": 2,
  "unlinkedErrorLogs": 1,
  "structureVersion": 6,
  "roadmapPercent": 45
}
```

| Field          | Description                                        | Data Type | Examples               |
| -------------- | -------------------------------------------------- | --------- | ---------------------- |
| batchId        | Lô xóa, dùng để hoàn tác                           | uuid      | `b47a2c1d...`          |
| undoExpiresAt  | Hạn hoàn tác: 10 giây sau khi xóa, máy chủ tự kiểm | datetime  | `2026-12-18T10:00:10Z` |
| roadmapPercent | Phần trăm lộ trình sau khi xóa                     | int?      | `45`                   |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tuần còn mục mà thiếu itemsAction, hoặc targetWeekId không thuộc cùng lộ trình</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "itemsAction": [
      "Tuần còn mục: chọn chuyển hoặc cho vào thùng rác."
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
            <td>Cấu trúc lộ trình vừa đổi ở nơi khác (BR-23): báo "lộ trình vừa thay đổi ở nơi khác" kèm nút Tải lại</td>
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
  c0{"Tuần của mình?"}
  c0 -- Không --> f0["Trả 404"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Tuần còn mục thì có<br/>itemsAction hợp lệ?"}
  c1 -- Không --> f1["Trả 400"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"structureVersion khớp?"}
  c2 -- Không --> f2["Trả 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Transaction: xóa mềm tuần, chuyển hoặc xóa mềm mục cùng lô"] --> ok1
  ok1["Đánh số lại, tính lại %, ghi nhật ký"] --> ok2
  ok2["Trả 200 + lô"] --> k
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
  N->>B: Xóa tuần, chọn chuyển mục sang tuần trước
  B->>F: DELETE /weeks/{id}?itemsAction=move...
  F->>A: DELETE /api/weeks/{id}
  alt Không phải của mình
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Thiếu cách xử lý mục
    A-->>F: 400
    F-->>B: Mở lại hộp thoại chọn
  else Cấu trúc đã đổi
    A->>D: Kiểm structure_version: lệch
    A-->>F: 409
    F-->>B: Báo vừa thay đổi, nút Tải lại
  else Hợp lệ
    A->>D: Xóa mềm tuần, xử lý mục, đánh số lại, ghi nhật ký
    A-->>F: 200 + batchId
    F-->>B: Tính lại %, thông báo Hoàn tác 10 giây
  end
```
