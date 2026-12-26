# POST /api/error-logs – Tạo bản ghi lỗi

[TOC]

---
## Overview

Tạo bản ghi lỗi khi đã có hiện tượng (trước đó trình duyệt chỉ giữ nháp). Bấm "Ghi lỗi" từ một mục học thì `itemId` có sẵn (TC-121). Tag mới tạo trong cùng transaction; tag đã có (kể cả đang được lỗi trong thùng rác dùng) thì dùng lại (BR-20). Markdown lưu nguyên, lọc script lúc hiển thị (TC-91). Chuẩn hóa tag theo thứ tự: bỏ ký tự NUL, bỏ khoảng trắng hai đầu, chuyển chữ thường, bỏ tag rỗng, gộp trùng; sau đó mới kiểm tối đa 10 tag và mỗi tag ≤ 30 ký tự (BR-31). Tag xử lý **từng tên một, theo tên tăng dần**: `INSERT ... ON CONFLICT (user_id, name) DO NOTHING` rồi `SELECT id ... FOR KEY SHARE`; chưa lấy được id (job dọn vừa xóa) thì lặp lại cho đúng tag đó, tối đa 3 lượt, xong mới sang tag sau. Không khóa cả nhóm rồi quay lại tag thiếu vì sẽ đảo thứ tự khóa và kẹt chéo. Nhờ vậy hai lần lưu cùng tag mới không lỗi trùng và job dọn tag mồ côi (BR-36) không xóa được tag đang được gắn. Có `itemId` thì trong transaction khóa dòng mục (`FOR SHARE OF items`; mục, tuần và lộ trình chứa nó đều của mình, chưa xóa), nên không gắn được vào mục đang bị xóa (BR-23, TC-165). Kiểm kích thước trước khi đọc DB. Liên quan: FR-04, BR-06, BR-31, BR-35, TC-21, TC-21b, TC-165, TC-166. `symptom` bỏ ký tự NUL và khoảng trắng hai đầu trước khi kiểm bắt buộc. `rootCauseMd`, `fixMd` giữ nguyên từng byte, có NUL thì trả 400, chuỗi rỗng lưu `null`.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| POST       | /api/error-logs |
| Permission | Người dùng đã đăng nhập (qua BFF, `Authorization: Bearer`) |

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
  "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c"
}
```

| Field       | Description                                                            | Data Type | Examples                 |
| ----------- | ---------------------------------------------------------------------- | --------- | ------------------------ |
| symptom     | Hiện tượng, bắt buộc, chữ thường (BR-35)                               | string    | `FK lỗi khi migrate`     |
| rootCauseMd | Nguyên nhân gốc, markdown, tùy chọn                                    | string?   | `Thiếu HasForeignKey...` |
| fixMd       | Cách sửa, markdown, tùy chọn                                           | string?   | `b.HasOne(...)`          |
| tags        | Tối đa 10, mỗi tag ≤ 30 ký tự, tự chuyển chữ thường, gộp trùng (BR-31); bỏ trống là không có tag | string[]? | `["ef-core"]`            |
| itemId      | Gắn tùy chọn 1 mục học (BR-06)                                         | uuid?     | `3b1f8c2a...`            |

## Response sample

201 Created (header `Location: /api/error-logs/{id}`)

```json
{
  "id": "6f5e4d3c-2b1a-4f9e-8d7c-6b5a4f3e2d1c",
  "version": 0,
  "createdAt": "2026-12-18T10:00:00Z"
}
```

| Field   | Description                 | Data Type | Examples |
| ------- | --------------------------- | --------- | -------- |
| version | Phiên bản để tự lưu lần sau | int       | `0`      |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Thiếu hiện tượng (bản mới chưa có hiện tượng được giữ nháp ở trình duyệt, không gọi API); <code>rootCauseMd</code> hoặc <code>fixMd</code> có ký tự NUL; <code>itemId</code> không phải UUID</td>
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
  s([Bắt đầu]) --> c0{"Hiện tượng, markdown, tag, itemId<br/>hợp lệ sau chuẩn hóa (BR-31)?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1{"Tổng nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k
  c1 -- Có --> c2{"Có itemId thì khóa được mục<br/>(FOR SHARE, của mình, chưa xóa)?"}
  c2 -- Không --> f2["Hủy transaction, trả 400"] --> k
  c2 -- Có --> ok0["Tạo lỗi; từng tag theo tên tăng dần:<br/>INSERT ON CONFLICT DO NOTHING, lấy id FOR KEY SHARE; gắn tag"] --> ok1["Trả 201"] --> k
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
  N->>B: Nhập hiện tượng, ngừng gõ 2 giây
  B->>F: POST /error-logs
  F->>A: POST /api/error-logs
  alt Hiện tượng, markdown, tag hoặc itemId sai dạng
    A-->>F: 400
    F-->>B: Chỉ đúng ô sai, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo nội dung quá dài, giữ nháp
  else Đúng dạng
    A->>D: BEGIN, SELECT items ... FOR SHARE (nếu có itemId)
    alt Mục không phải của mình hoặc đã xóa
      A->>D: ROLLBACK
      A-->>F: 400
      F-->>B: Báo mục học không hợp lệ, giữ nháp
    else Hợp lệ
      A->>D: Tạo error_logs, từng tag theo tên tăng dần (ON CONFLICT DO NOTHING, lấy id FOR KEY SHARE), error_log_tags, COMMIT
      A-->>F: 201 + Location, version 0
      F-->>B: Đổi địa chỉ sang bản ghi mới, xóa nháp
    end
  end
```
