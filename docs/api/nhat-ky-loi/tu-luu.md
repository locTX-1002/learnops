# PUT /api/error-logs/{id} – Sửa, tự lưu bản ghi lỗi

[TOC]

---
## Overview

Tự lưu khi ngừng gõ 2 giây, như ghi chú. Khác ghi chú: **xung đột thì không có lựa chọn ghi đè** (SRS FR-04 / BR-42): từ chối, báo "bản ghi vừa thay đổi ở nơi khác" kèm nút Tải lại; phần đang nhập vẫn còn trên màn hình và trong nháp. Gửi toàn bộ trường (PUT); `tags` là danh sách đầy đủ sau khi sửa. Liên quan: FR-04, BR-31, BR-42, TC-23, TC-122.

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
            <td>Quá 10 tag hoặc tag quá 30 ký tự (BR-31). Trùng hoa thường thì gộp, không lỗi</td>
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
  s([Bắt đầu]) --> c0
  c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> c1
  c1{"Nội dung ≤ 200 KB?"}
  c1 -- Không --> f1["Trả 413"] --> k([Kết thúc])
  c1 -- Có --> c2
  c2{"UPDATE ... WHERE row_version<br/>khớp được 1 dòng?"}
  c2 -- Không --> f2["Đọc lại: không có thì 404,<br/>có thì 409"] --> k([Kết thúc])
  c2 -- Có --> ok0
  ok0["Cập nhật tag, tăng version"] --> ok1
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
  N->>B: Ngừng gõ 2 giây
  B->>F: PUT /error-logs/{id} (version 3)
  F->>A: PUT /api/error-logs/{id}
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Chỉ đúng ô sai, giữ nháp
  else Quá 200 KB
    A-->>F: 413
    F-->>B: Báo quá dài, giữ nháp
  else Không có, đã xóa hoặc của người khác
    A->>D: UPDATE ... 0 dòng, đọc lại: không có
    A-->>F: 404
    F-->>B: Báo bản ghi đã bị xóa, giữ nội dung để chép
  else Phiên bản đã đổi
    A->>D: UPDATE ... 0 dòng, đọc lại: có
    A-->>F: 409 version_conflict
    F-->>B: Báo vừa thay đổi ở nơi khác, nút Tải lại, giữ phần đang nhập
  else Hợp lệ
    A->>D: UPDATE, đồng bộ tag, version 4
    A-->>F: 200
    F-->>B: Hiện "Đã lưu", xóa nháp
  end
```
