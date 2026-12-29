# PUT /api/items/{id}/plays/{playId} – Lưu lượt chơi

[TOC]

---
## Overview

Lưu kết quả một lượt chơi xong màn chơi của bài học. Trình duyệt sinh `playId`, nên gửi lại khi mất mạng không tạo thêm lượt. Không đổi trạng thái bài. Mỗi bài giữ 20 lượt mới nhất. Liên quan: FR-19, BR-60 đến BR-63, TC-236 đến TC-240.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| PUT | /api/items/{id}/plays/{playId} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "results": [
    { "key": "ma1", "misses": 0 },
    { "key": "ma3", "misses": 2 }
  ],
  "track": [0, 55, 100]
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| results | Từ 1 đến 40 câu, mã không trùng | array | |
| results[].key | Mã câu: chữ thường, số, gạch nối; ≤ 40 ký tự | string | `ma3` |
| results[].misses | Số lần sai trước khi đúng, 0 đến 99 | int | `2` |
| track | Độ cao đường ray từ trái sang phải, 2 đến 400 điểm, mỗi điểm 0 đến 100; bỏ trống khi màn không có nét kẻ | int[]? | `[0, 55, 100]` |


## Response sample

200 OK

```json
{
  "id": "0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b",
  "playKey": "tone-track",
  "results": [
    { "key": "ma1", "misses": 0 },
    { "key": "ma3", "misses": 2 }
  ],
  "track": [0, 55, 100],
  "finishedAt": "2026-12-29T10:00:00Z"
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| playKey | Màn chơi của bài | string | `tone-track` |
| finishedAt | Lúc máy chủ lưu lượt này | string | `2026-12-29T10:00:00Z` |


## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td><code>results</code> hoặc <code>track</code> sai giới hạn</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "results": [
      "Kết quả lượt chơi chưa đúng. Cần từ 1 đến 40 câu, mỗi câu có mã riêng và số lần sai."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Bài không có màn chơi, đã ở thùng rác, hoặc của người khác</td>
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
  s([Bắt đầu]) --> c0{"Dữ liệu đúng?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Bài của mình, còn sống,<br/>có màn chơi?"}
  c1 -- Không --> f1["Trả 404"] --> k
  c1 -- Có --> o["Lưu nếu mã chưa có,<br/>bỏ lượt thứ 21 trở đi, trả 200"] --> k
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
  N->>B: Tàu tới ga cuối
  B->>F: PUT /items/{id}/plays/{playId}
  F->>A: PUT /api/items/{id}/plays/{playId}
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Báo chưa lưu được
  else Hợp lệ
    A->>D: BEGIN, khóa lộ trình FOR NO KEY UPDATE, INSERT item_plays từ items (của mình, còn sống, có play_key), trùng mã thì bỏ qua
    alt Không có lượt nào được lưu
      A-->>F: 404
      F-->>B: Báo không tìm thấy
    else Đã lưu
      A->>D: DELETE lượt thứ 21 trở đi, COMMIT
      A-->>F: 200
      F-->>B: Hiện kết quả và nút "Xong bài"
    end
  end
```
