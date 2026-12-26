# PUT /api/notes/{id} – Tự lưu ghi chú

[TOC]

---
## Overview

Trình duyệt gọi (qua BFF) sau 2 giây ngừng gõ.

- API lưu nguyên byte markdown nếu phiên bản gửi lên khớp phiên bản trên máy chủ, tăng phiên bản lên 1.
- Phiên bản lệch (nơi khác vừa lưu) thì từ chối và trả kèm bản trên máy chủ để trình duyệt hiện hai bản; người dùng chọn "Giữ bản của tôi" thì gửi lại với phiên bản mới nhất và `overwrite: true`, API ghi đè và ghi nhật ký hoạt động.
- Không khớp phiên bản mà nội dung trên máy chủ giống hệt bản gửi (lần lưu trước đã thành công nhưng mất phản hồi, trình duyệt gửi lại) thì trả 200 với phiên bản hiện tại, không hiện xung đột (TC-164).
- Nhật ký ghi đè chỉ ghi khi thật sự ghi đè bản của nơi khác, và chỉ chứa siêu dữ liệu (phiên bản, mục gắn), không chứa nội dung ghi chú.
- Lưu mà không đổi gì thì trả 200, không tăng phiên bản.
- Có `itemId` thì trong transaction khóa dòng mục (`FOR SHARE`, của mình, chưa xóa), nên không gắn được vào mục đang bị xóa (BR-23, TC-165).
- Dòng mục đang ở thùng rác vẫn phải khóa rồi mới kiểm đã xóa hay chưa bằng một câu đọc riêng. Lọc `deleted_at` ngay trong câu khóa thì không giữ được khóa nào, và Hoàn tác xóa mục chạy xen giữa sẽ bị lần lưu này gỡ mất liên kết vừa gắn lại (TC-200).
- Mục không dùng được (đã xóa ở tab khác, không có, hoặc của người khác) thì vẫn lưu nội dung, coi `itemId` là `null` và trả `itemId: null` để giao diện bỏ liên kết (BR-23, TC-175); ba trường hợp trả lời như nhau nên không lộ mục của người khác.
- Kiểm kích thước trước khi đọc DB.
- Khi `itemId` sau bước trên khác mục đang gắn trong DB thì xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at` để Hoàn tác xóa mục không kéo về mục cũ; vẫn như cũ (kể cả cùng là `null`) thì giữ ba cột này.
- So bản gửi lại dùng tiêu đề đã chuẩn hóa, nội dung nguyên byte và `itemId`.

Liên quan: FR-05, UC-05, BR-23, BR-34, BR-43, TC-172, TC-175.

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
| contentMd | Nội dung markdown gốc, lưu nguyên byte; tiêu đề + nội dung ≤ 200 KB (UTF-8); bắt buộc, không nhận `null` | string    | `## Cài Docker...` |
| itemId    | Mục học gắn vào, tùy chọn, tối đa 1 (BR-06); mục không dùng được thì lưu thành `null`                         | uuid?     | `3b1f...` |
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
            <td>Tiêu đề quá 200 ký tự, thiếu <code>version</code> hoặc số âm, thiếu <code>contentMd</code> hoặc nội dung có ký tự NUL, <code>itemId</code> không phải UUID</td>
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
  "title": "Dữ liệu vừa thay đổi ở nơi khác",
  "status": 409,
  "code": "version_conflict",
  "currentVersion": 8,
  "server": {
    "title": "Ghi chú Docker",
    "contentMd": "## Cài Docker trên Windows\n\n- Bật WSL 2\n- Cài Docker Desktop\n",
    "itemId": null,
    "itemTitle": null,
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
            <td>Tổng tiêu đề + nội dung vượt 200 KB (UTF-8), kèm <code>limitBytes: 204800</code> như khi tạo</td>
<td>

```json
{
  "title": "Nội dung quá lớn",
  "status": 413,
  "code": "payload_too_large",
  "limitBytes": 204800,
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
  s([Bắt đầu]) --> c0{"Tiêu đề, nội dung,<br/>version đúng dạng?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Tổng nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k
  c1 -- Có --> c2{"Có itemId: khóa mục FOR SHARE rồi kiểm.<br/>Mục không dùng được?"}
  c2 -- Có --> bo["Coi itemId là null"] --> eq
  c2 -- Không --> eq{"Ghi chú còn và giống hệt<br/>bản đang lưu?"}
  eq -- Có --> r200b
  eq -- Không --> up["UPDATE ... WHERE id, user_id, chưa xóa,<br/>row_version khớp"] --> one{"Cập nhật 1 dòng?"}
  one -- Có --> ow{"overwrite = true?"}
  ow -- Có --> log["Ghi nhật ký ghi đè (chỉ siêu dữ liệu,<br/>không chứa nội dung)"] --> r200["Trả 200 + phiên bản mới"] --> k
  ow -- Không --> r200
  one -- Không --> f{"Hủy transaction, đọc lại:<br/>còn, chưa xóa?"}
  f -- Không --> e404["Trả 404"] --> k
  f -- Có --> same{"Tiêu đề, nội dung, itemId<br/>giống hệt bản gửi?"}
  same -- Có --> r200b["Trả 200, phiên bản hiện tại,<br/>không ghi gì"] --> k
  same -- Không --> e409["Trả 409 + bản máy chủ"] --> k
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
  alt Tiêu đề, nội dung hoặc version sai dạng
    A-->>F: 400
    F-->>B: Báo lỗi, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo ghi chú quá lớn, giữ nháp
  else Đúng dạng
    A->>D: BEGIN, SELECT items ... FOR SHARE (nếu có itemId)
    Note over A,D: Khóa xong mới kiểm, mục không dùng được thì coi itemId là null và lưu tiếp
    A->>D: Đọc ghi chú theo id + user_id, chưa xóa
    alt Giống hệt bản đang lưu (không đổi gì, hoặc gửi lại sau khi mất phản hồi)
      A->>D: ROLLBACK
      A-->>F: 200, version hiện tại
      F-->>B: Hiện "Đã lưu"
    else Có thay đổi, hoặc ghi chú không còn
      A->>D: UPDATE ... WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND row_version = 7
      alt Cập nhật 1 dòng
        opt overwrite = true
          A->>D: Ghi nhật ký ghi đè (không chứa nội dung)
        end
        A->>D: COMMIT
        A-->>F: 200, version 8
        F-->>B: Hiện "Đã lưu"
      else Không có dòng nào
        A->>D: ROLLBACK, đọc lại ghi chú theo id + user_id
        alt Không có, đã xóa hoặc của người khác
          A-->>F: 404 not_found
          F-->>B: Báo ghi chú đã bị xóa, giữ nội dung đang soạn để chép
        else Nơi khác vừa lưu đúng nội dung này
          A-->>F: 200, version hiện tại
          F-->>B: Hiện "Đã lưu"
        else Phiên bản đã đổi, nội dung khác
          A-->>F: 409 + bản máy chủ (version 8)
          F-->>B: Hiện hai bản cạnh nhau
          alt Chọn "Giữ bản của tôi"
            B->>F: PUT (version 8, overwrite = true)
            F->>A: PUT /api/notes/{id}
            A->>D: Lưu, version 9, ghi nhật ký ghi đè (không chứa nội dung)
            A-->>F: 200, version 9
            F-->>B: Hiện "Đã lưu"
          else Chọn "Dùng bản trên máy chủ"
            B-->>N: Bỏ bản đang soạn, hiện version 8
          end
        end
      end
    end
  end
  Note over B,F: Mất mạng hoặc BFF trả 504/5xx: giữ nháp IndexedDB, báo chưa lưu được, sẽ thử lại
```
