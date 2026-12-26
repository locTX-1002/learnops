# PUT /api/error-logs/{id} – Sửa, tự lưu bản ghi lỗi

[TOC]

---
## Overview

Trình duyệt gọi sau 2 giây ngừng gõ, như ghi chú. Gửi toàn bộ trường (PUT); `tags` là danh sách đầy đủ sau khi sửa.

- **Xung đột thì không có lựa chọn ghi đè** (FR-04, BR-42), khác ghi chú: từ chối, báo "bản ghi vừa thay đổi ở nơi khác" kèm nút Tải lại; phần đang nhập vẫn còn trên màn hình và trong nháp.
- Chuẩn hóa: `symptom` bỏ ký tự NUL và khoảng trắng hai đầu trước khi kiểm bắt buộc. `rootCauseMd`, `fixMd` giữ nguyên từng byte, có NUL thì trả 400, chuỗi rỗng lưu `null`.
- Chuẩn hóa tag theo thứ tự: bỏ ký tự NUL, bỏ khoảng trắng hai đầu, chuyển chữ thường, bỏ tag rỗng, gộp trùng; sau đó mới kiểm tối đa 10 tag và mỗi tag ≤ 30 ký tự (BR-31).
- Thiếu hẳn `tags` hoặc gửi `null` thì trả 400, để một lỗi ở giao diện không xóa mất tag. Muốn bỏ hết tag thì gửi `[]`.
- Kiểm kích thước trước khi đọc DB.
- Có `itemId` thì trong transaction khóa dòng mục (`FOR SHARE OF items`; mục, tuần và lộ trình chứa nó đều của mình, chưa xóa), nên không gắn được vào mục đang bị xóa (BR-23, TC-165).
- Dòng mục đang ở thùng rác vẫn phải khóa rồi mới kiểm đã xóa hay chưa bằng một câu đọc riêng. Lọc `deleted_at` ngay trong câu khóa thì không giữ được khóa nào, và Hoàn tác xóa mục chạy xen giữa sẽ bị lần lưu này gỡ mất liên kết vừa gắn lại (TC-200).
- Mục không dùng được (đã xóa ở tab khác, không có, hoặc của người khác) thì vẫn lưu nội dung, coi `itemId` là `null` và trả `itemId: null` để giao diện bỏ liên kết (BR-23, TC-189); ba trường hợp trả lời như nhau nên không lộ mục của người khác.
- Sau khi khóa mục, khóa bản ghi lỗi bằng `FOR NO KEY UPDATE` rồi đọc tag trong cùng transaction, nên nội dung và tag so sánh luôn cùng một thời điểm. Không còn thì 404.
- Giống hệt bản đang lưu (không đổi gì, hoặc gửi lại sau khi mất phản hồi) thì trả 200 với phiên bản hiện tại, không ghi DB, kể cả khi phiên bản gửi lên đã cũ (TC-164, TC-190). So `symptom`, `rootCauseMd`, `fixMd`, `itemId` sau bước trên và tập tag đã chuẩn hóa, không tính thứ tự.
- Có thay đổi thì phiên bản phải khớp, lệch thì 409.
- Tag xử lý **từng tên một, theo tên tăng dần**: `INSERT ... ON CONFLICT (user_id, name) DO NOTHING` rồi `SELECT id ... FOR KEY SHARE`; chưa lấy được id (job dọn vừa xóa) thì lặp lại cho đúng tag đó, tối đa 3 lượt, xong mới sang tag sau. Không khóa cả nhóm rồi quay lại tag thiếu vì sẽ đảo thứ tự khóa và kẹt chéo. Nhờ vậy hai lần lưu cùng tag mới không lỗi trùng và job dọn tag mồ côi (BR-36) không xóa được tag đang được gắn.
- `itemId` lưu xuống khác giá trị đang có trong DB thì xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at` để Hoàn tác xóa mục không kéo về mục cũ; không khác (kể cả cùng là `null` vì mục vừa bị xóa) thì giữ ba cột này để Hoàn tác còn gắn lại được.

Liên quan: FR-04, BR-23, BR-31, BR-42, TC-23, TC-122, TC-164, TC-165, TC-166, TC-189, TC-190, TC-191.

## API Specification

| API        | URL                  |
| ---------- | -------------------- |
| PUT        | /api/error-logs/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "symptom": "FK lỗi khi migrate",
  "rootCauseMd": "Thiếu `HasForeignKey`...",
  "fixMd": "```csharp\nb.HasOne(...)\n```",
  "tags": [
    "ef-core",
    "migration"
  ],
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "version": 3
}
```

| Field       | Description                                                            | Data Type | Examples                 |
| ----------- | ---------------------------------------------------------------------- | --------- | ------------------------ |
| symptom     | Hiện tượng, bắt buộc, chữ thường (BR-35)                               | string    | `FK lỗi khi migrate`     |
| rootCauseMd | Nguyên nhân gốc, markdown, tùy chọn                                    | string?   | `Thiếu HasForeignKey...` |
| fixMd       | Cách sửa, markdown, tùy chọn                                           | string?   | `b.HasOne(...)`          |
| tags        | Tối đa 10, mỗi tag ≤ 30 ký tự, tự chuyển chữ thường, gộp trùng (BR-31); bắt buộc, không có tag thì gửi `[]` | string[]  | `["ef-core"]`            |
| itemId      | Gắn tùy chọn 1 mục học (BR-06); mục không dùng được thì lưu thành `null` | uuid?     | `3b1f8c2a...`            |
| version     | Phiên bản đang giữ                                                     | int       | `3`                      |

## Response sample

200 OK

```json
{
  "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "version": 4,
  "updatedAt": "2026-12-18T10:00:00Z"
}
```

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu hiện tượng; thiếu <code>tags</code> hoặc gửi <code>null</code>; thiếu <code>version</code> hoặc <code>version</code> âm; <code>rootCauseMd</code> hoặc <code>fixMd</code> có ký tự NUL; <code>itemId</code> không phải UUID</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "symptom": [
      "Cần nhập hiện tượng."
    ]
  },
  "traceId": "00-4bf9...-01"
}
```
</td>
        </tr>
        <tr>
            <td>400</td>
            <td>Sau khi chuẩn hóa còn quá 10 tag, hoặc có tag quá 30 ký tự (BR-31). Tag rỗng bỏ qua, trùng hoa thường thì gộp, không lỗi</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "tags": [
      "Tối đa 10 tag, mỗi tag tối đa 30 ký tự."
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
            <td>Phiên bản đã cũ: từ chối, không ghi đè</td>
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
            <td>413</td>
            <td><code>symptom</code> (sau chuẩn hóa) + <code>rootCauseMd</code> + <code>fixMd</code> vượt 204.800 byte UTF-8, hoặc body JSON vượt trần bảo vệ</td>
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
            <td colspan="3">Lỗi chung (401 hết phiên, 401 khóa nội bộ, 429 quá 60 lần/phút, 500, API đang ngủ): xem <a href="../README.md#lỗi-chung-của-mọi-api">Lỗi chung</a></td>
        </tr>
    </tbody>
</table>

## Activity Diagram

```mermaid
flowchart TD
  s([Bắt đầu]) --> c0{"Hiện tượng, markdown, tag, version,<br/>itemId đúng dạng sau chuẩn hóa?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Tổng nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k
  c1 -- Có --> c2{"Có itemId: khóa mục FOR SHARE rồi kiểm.<br/>Mục không dùng được?"}
  c2 -- Có --> bo["Coi itemId là null"] --> u
  c2 -- Không --> u["Khóa bản ghi FOR NO KEY UPDATE<br/>(id, user_id, chưa xóa), đọc tag"]
  u --> c4{"Còn, chưa xóa?"}
  c4 -- Không --> f404["Hủy transaction, trả 404"] --> k
  c4 -- Có --> c5{"Giống hệt bản đang lưu?"}
  c5 -- Có --> ok2["Hủy transaction, trả 200,<br/>phiên bản hiện tại"] --> k
  c5 -- Không --> c3{"Phiên bản khớp?"}
  c3 -- Không --> f409["Hủy transaction, trả 409"] --> k
  c3 -- Có --> ok0["UPDATE, row_version + 1; đồng bộ từng tag<br/>theo tên tăng dần; COMMIT"] --> ok1["Trả 200"] --> k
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
  B->>F: PUT /error-logs/{id} (version 3)
  F->>A: PUT /api/error-logs/{id}
  alt Hiện tượng, markdown, tag, version hoặc itemId sai dạng
    A-->>F: 400
    F-->>B: Chỉ đúng ô sai, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo quá dài, giữ nháp
  else Đúng dạng
    A->>D: BEGIN, SELECT items ... FOR SHARE (nếu có itemId)
    Note over A,D: Khóa xong mới kiểm, mục không dùng được thì coi itemId là null và lưu tiếp
    A->>D: SELECT error_logs ... FOR NO KEY UPDATE, đọc tag
    alt Không có, đã xóa hoặc của người khác
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo bản ghi đã bị xóa, giữ nội dung để chép
    else Giống hệt bản đang lưu (không đổi gì, hoặc gửi lại sau khi mất phản hồi)
      A->>D: ROLLBACK
      A-->>F: 200, phiên bản hiện tại
      F-->>B: Hiện "Đã lưu", xóa nháp
    else Có thay đổi, phiên bản khớp
      A->>D: UPDATE row_version = 4, đồng bộ từng tag theo tên tăng dần, COMMIT
      A-->>F: 200
      F-->>B: Hiện "Đã lưu", xóa nháp
    else Đã đổi ở nơi khác
      A->>D: ROLLBACK
      A-->>F: 409 version_conflict
      F-->>B: Báo vừa thay đổi ở nơi khác, nút Tải lại, giữ phần đang nhập
    end
  end
  Note over B,F: Mất mạng hoặc BFF trả 503 (API ngủ): trình duyệt giữ nháp, thử lại sau
```
