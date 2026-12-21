# PUT /api/error-logs/{id} – Sửa, tự lưu bản ghi lỗi

[TOC]

---
## Overview

Tự lưu khi ngừng gõ 2 giây, như ghi chú. Khác ghi chú: **xung đột thì không có lựa chọn ghi đè** (SRS FR-04 / BR-42): từ chối, báo "bản ghi vừa thay đổi ở nơi khác" kèm nút Tải lại; phần đang nhập vẫn còn trên màn hình và trong nháp. Gửi toàn bộ trường (PUT); `tags` là danh sách đầy đủ sau khi sửa. Chuẩn hóa tag theo thứ tự: bỏ khoảng trắng hai đầu, chuyển chữ thường, bỏ tag rỗng, gộp trùng; sau đó mới kiểm tối đa 10 tag và mỗi tag ≤ 30 ký tự (BR-31). Tag mới ghi bằng `INSERT ... ON CONFLICT (user_id, name) DO NOTHING` rồi đọc lại id kèm `FOR KEY SHARE`, nên hai lần lưu cùng tag mới không lỗi trùng và job dọn tag mồ côi (BR-36) không xóa được tag đang được gắn. Có `itemId` thì trong transaction khóa dòng mục (`FOR SHARE`, của mình, chưa xóa), nên không gắn được vào mục đang bị xóa (BR-23, TC-165). Kiểm kích thước trước khi đọc DB. Cập nhật có điều kiện theo phiên bản; không khớp dòng nào thì đọc lại: không còn trả 404; còn mà nội dung trên máy chủ giống hệt bản gửi lên (lần lưu trước đã thành công nhưng mất phản hồi, trình duyệt gửi lại) thì trả 200 với phiên bản hiện tại; khác thì 409. Liên quan: FR-04, BR-31, BR-42, TC-23, TC-122, TC-165, TC-166. Đổi `itemId` (hoặc bỏ gắn) thì xóa trắng `unlinked_batch_id`, `prev_item_id`, `unlinked_at` để Hoàn tác xóa mục không kéo về mục cũ. Khóa mục không được (mục đã xóa) thì đọc lại bản ghi: bản ghi cũng không còn thì trả 404, còn thì 400. "Giống hệt bản gửi" so `symptom`, `rootCauseMd`, `fixMd`, `itemId` và tập tag đã chuẩn hóa (không tính thứ tự). Liên quan thêm: TC-164. Tag xử lý theo tên tăng dần (tránh kẹt chéo khi hai lần lưu có cùng tag khác thứ tự); `SELECT ... FOR KEY SHARE` thiếu tag nào (job dọn vừa xóa) thì chạy lại `INSERT ... ON CONFLICT DO NOTHING` cho tag đó rồi đọc lại.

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
| tags        | Tối đa 10, mỗi tag ≤ 30 ký tự, tự chuyển chữ thường, gộp trùng (BR-31) | string[]  | `["ef-core"]`            |
| itemId      | Gắn tùy chọn 1 mục học (BR-06)                                         | uuid?     | `3b1f8c2a...`            |
| version     | Phiên bản đang giữ                                                     | int       | `3`                      |

## Response sample

200 OK

```json
{
  "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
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
            <td>Thiếu hiện tượng (bản mới chưa có hiện tượng được giữ nháp ở trình duyệt, không gọi API)</td>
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
            <td>400</td>
            <td>itemId không phải mục học của mình hoặc đang ở thùng rác (cùng một lỗi, không lộ id của người khác)</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "itemId": [
      "Mục học không tồn tại."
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
            <td>Tổng nội dung vượt 200 KB (UTF-8)</td>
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
  s([Bắt đầu]) --> c0{"Có hiện tượng, tag hợp lệ<br/>sau chuẩn hóa?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Tổng nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k
  c1 -- Có --> c2{"Có itemId thì khóa được mục<br/>(FOR SHARE, của mình, chưa xóa)?"}
  c2 -- Không --> c2b{"Bản ghi còn, chưa xóa?"}
  c2b -- Không --> f2b["Hủy transaction, trả 404"] --> k
  c2b -- Có --> f2["Hủy transaction, trả 400"] --> k
  c2 -- Có --> u["UPDATE ... SET row_version + 1 WHERE id, user_id,<br/>chưa xóa, row_version khớp"] --> c3{"Cập nhật 1 dòng?"}
  c3 -- Có --> ok0["Đồng bộ tag (ON CONFLICT DO NOTHING,<br/>đọc lại id FOR KEY SHARE)"] --> ok1["Trả 200"] --> k
  c3 -- Không --> r["Đọc lại theo id + user_id"] --> c4{"Còn, chưa xóa?"}
  c4 -- Không --> f404["Trả 404"] --> k
  c4 -- Có --> c5{"Nội dung trên máy chủ<br/>giống hệt bản gửi?"}
  c5 -- Có --> ok2["Trả 200, phiên bản hiện tại"] --> k
  c5 -- Không --> f409["Trả 409"] --> k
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
  alt Thiếu hiện tượng hoặc tag sai
    A-->>F: 400
    F-->>B: Chỉ đúng ô sai, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo quá dài, giữ nháp
  else Đúng dạng
    A->>D: BEGIN, SELECT items ... FOR SHARE (nếu có itemId)
    alt Mục không phải của mình hoặc đã xóa, bản ghi cũng không còn
      A->>D: ROLLBACK
      A-->>F: 404
      F-->>B: Báo đã bị xóa, giữ nội dung để chép
    else Mục không hợp lệ, bản ghi còn
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo mục học không hợp lệ, giữ nháp
    else Mục hợp lệ
      A->>D: UPDATE ... SET row_version = 4 WHERE row_version = 3
      alt 1 dòng
        A->>D: Đồng bộ tag (ON CONFLICT DO NOTHING, đọc lại id FOR KEY SHARE), COMMIT
        A-->>F: 200
        F-->>B: Hiện "Đã lưu", xóa nháp
      else 0 dòng
        A->>D: ROLLBACK, đọc lại theo id + user_id
        alt Không có, đã xóa hoặc của người khác
          A-->>F: 404
          F-->>B: Báo bản ghi đã bị xóa, giữ nội dung để chép
        else Giống hệt bản gửi (gửi lại sau khi mất phản hồi)
          A-->>F: 200, phiên bản hiện tại
          F-->>B: Hiện "Đã lưu", xóa nháp
        else Đã đổi ở nơi khác
          A-->>F: 409 version_conflict
          F-->>B: Báo vừa thay đổi ở nơi khác, nút Tải lại, giữ phần đang nhập
        end
      end
    end
  end
  Note over B,F: Mất mạng hoặc BFF trả 504 (API ngủ): trình duyệt giữ nháp, thử lại sau
```
