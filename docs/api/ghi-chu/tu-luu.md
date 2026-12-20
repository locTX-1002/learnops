# PUT /api/notes/{id} – Tự lưu ghi chú

[TOC]

---
## Overview

Trình duyệt gọi (qua BFF) sau 2 giây ngừng gõ. API lưu nguyên byte markdown nếu phiên bản gửi lên khớp phiên bản trên máy chủ, tăng phiên bản lên 1. Phiên bản lệch (nơi khác vừa lưu) thì từ chối và trả kèm bản trên máy chủ để trình duyệt hiện hai bản; người dùng chọn "Giữ bản của tôi" thì gửi lại với phiên bản mới nhất và `overwrite: true`, API ghi đè và ghi nhật ký hoạt động. Liên quan: FR-05, UC-05, BR-23, BR-34, BR-43.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| PUT        | /api/notes/{id}      |
| Permission | Người dùng đã đăng nhập, chủ sở hữu ghi chú |

## Request sample

```json
{
  "title": "Ghi chú Docker",
  "contentMd": "## Cài Docker trên Windows\n\n- Bật WSL 2\n",
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "version": 7,
  "overwrite": false
}
```

| Field     | Description                                                          | Data Type | Examples |
| --------- | -------------------------------------------------------------------- | --------- | -------- |
| id        | Id ghi chú (trên URL)                                                | uuid      | `9a2c...` |
| title     | Tiêu đề, tùy chọn, ≤ 200 ký tự; trống thì danh sách hiện dòng đầu (BR-34) | string? | `Ghi chú Docker` |
| contentMd | Nội dung markdown gốc, lưu nguyên byte                               | string    | `## Cài Docker...` |
| itemId    | Mục học gắn vào, tùy chọn, tối đa 1 (BR-06)                          | uuid?     | `3b1f...` |
| version   | Phiên bản trình duyệt đang giữ (`notes.row_version`)                 | int       | `7` |
| overwrite | `true` khi người dùng chọn "Giữ bản của tôi" sau xung đột            | bool      | `false` |

## Response sample

200 OK

```json
{
  "id": "9a2c4e6f-0b1d-4c3e-8f5a-7b9d1e3f5a7c",
  "title": "Ghi chú Docker",
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "version": 8,
  "updatedAt": "2026-12-18T10:02:11Z"
}
```

| Field     | Description                                  | Data Type | Examples |
| --------- | -------------------------------------------- | --------- | -------- |
| version   | Phiên bản mới; lần lưu sau gửi số này        | int       | `8` |
| updatedAt | Thời điểm lưu (UTC)                          | datetime  | `2026-12-18T10:02:11Z` |

Không trả lại `contentMd` để tiết kiệm băng thông khi tự lưu liên tục.

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tiêu đề quá 200 ký tự, thiếu <code>version</code>, hoặc <code>itemId</code> không phải mục học của mình (đang dùng được)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": { "title": ["Tiêu đề tối đa 200 ký tự."] },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>404</td>
            <td>Ghi chú không có, đã ở thùng rác (xóa ở tab khác), hoặc của người khác</td>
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
            <td>Phiên bản gửi lên đã cũ: trả kèm bản trên máy chủ để hiện hai bản cạnh nhau</td>
<td>

```json
{
  "title": "Ghi chú vừa thay đổi ở nơi khác",
  "status": 409,
  "code": "version_conflict",
  "server": {
    "title": "Ghi chú Docker",
    "contentMd": "## Cài Docker trên Windows\n\n- Bật WSL 2\n- Cài Docker Desktop\n",
    "itemId": null,
    "version": 8,
    "updatedAt": "2026-12-18T10:01:40Z"
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>413</td>
            <td>Nội dung vượt 200 KB (UTF-8)</td>
<td>

```json
{
  "title": "Ghi chú quá lớn",
  "status": 413,
  "code": "payload_too_large",
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td colspan="3">Lỗi chung (401 hết phiên, 429, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a>. Trình duyệt giữ nháp trong IndexedDB khi gặp 401, 5xx, 504 hoặc mất mạng</td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> v{Dữ liệu hợp lệ?}
  v -- Không --> e400[Trả 400] --> k([Kết thúc])
  v -- Có --> sz{Nội dung trong giới hạn?}
  sz -- Không --> e413[Trả 413] --> k
  sz -- Có --> f{Ghi chú của mình,<br/>chưa ở thùng rác?}
  f -- Không --> e404[Trả 404] --> k
  f -- Có --> ver{version khớp?}
  ver -- Không --> e409[Trả 409 + bản máy chủ] --> k
  ver -- Có --> sv[Lưu nguyên byte, tăng phiên bản] --> ow{overwrite = true?}
  ow -- Có --> log[Ghi nhật ký ghi đè] --> r200[Trả 200 + phiên bản mới] --> k
  ow -- Không --> r200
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
  N->>B: Ngừng gõ 2 giây
  B->>F: PUT ghi chú (version 7)
  F->>A: PUT /api/notes/{id} (version 7)
  A->>D: UPDATE ... WHERE id = ? AND user_id = ? AND row_version = 7
  alt Cập nhật 1 dòng
    A-->>F: 200, version 8
    F-->>B: Hiện "Đã lưu"
  else Không có dòng nào
    A->>D: Đọc lại ghi chú theo id + user_id
    alt Không có, đã xóa hoặc của người khác
      A-->>F: 404 not_found
      F-->>B: Báo ghi chú đã bị xóa, giữ nội dung đang soạn để chép
    else Có, phiên bản đã đổi
      A-->>F: 409 + bản máy chủ (version 8)
      F-->>B: Hiện hai bản cạnh nhau
      alt Chọn "Giữ bản của tôi"
        B->>F: PUT (version 8, overwrite = true)
        F->>A: PUT /api/notes/{id}
        A->>D: Lưu, version 9, ghi nhật ký ghi đè
        A-->>F: 200, version 9
        F-->>B: Hiện "Đã lưu"
      else Chọn "Dùng bản trên máy chủ"
        B-->>N: Bỏ bản đang soạn, hiện version 8
      end
    end
  else Mất mạng (không tới BFF), 504 hoặc 5xx
    B-->>N: Giữ nháp IndexedDB, "chưa lưu được, sẽ thử lại"
  end
```
