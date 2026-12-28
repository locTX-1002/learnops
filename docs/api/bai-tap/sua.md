# PATCH /api/homeworks/{id} – Sửa bài tập

[TOC]

---
## Overview

Sửa đề, gợi ý, tiêu chí, hoặc lưu dở link bài làm; trường không gửi thì giữ nguyên. Lưu link ở đây chưa phải là nộp. Bài đã nộp mà đổi link thì giờ nộp giữ nguyên. Gửi đúng giá trị đang lưu thì trả 200 với `version` hiện tại. Liên quan: FR-17, BR-23, BR-52, BR-53, TC-217, TC-220.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| PATCH | /api/homeworks/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "submissionUrl": "https://github.com/a/don-hang",
  "version": 4
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| briefMd | Đề bài markdown, 1 đến 10.000 ký tự | string |  |
| hintStartMd, hintPitfallMd, sampleMd | Ba nấc gợi ý, mỗi nấc ≤ 10.000 ký tự; trống thì lưu `null` | string? |  |
| submissionUrl | Chỉ `https`, ≤ 2.000 ký tự; `null` để xóa, trừ khi đã nộp | string? |  |
| criteria | Danh sách đầy đủ sau khi sửa: gửi `id` để giữ dòng cũ kèm dấu tích, không có `id` là thêm mới, thiếu dòng nào thì xóa dòng đó | array |  |
| version | Phiên bản đang giữ | int | `4` |


## Response sample

200 OK

```json
{
  "id": "0f9e8d7c-6b5a-4c4d-8e3f-2a1b0c9d8e7f",
  "weekId": "8c7b6a5f-4e3d-4c2b-9a1f-0e9d8c7b6a5f",
  "weekPosition": 2,
  "weekName": "EF Core",
  "roadmapId": "5e2d1c0b-3a4f-4e6d-9c8b-7a6f5e4d3c2b",
  "briefMd": "Thêm bảng đơn hàng vào API và đẩy lên GitHub.",
  "hintStartMd": "Vẽ hai bảng ra giấy trước.",
  "hintPitfallMd": null,
  "sampleMd": null,
  "submissionUrl": "https://github.com/a/don-hang",
  "submittedAt": null,
  "version": 5,
  "criteria": [
    {
      "id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      "title": "Chạy migration trên máy trống không lỗi",
      "isMet": false,
      "itemId": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
      "itemTitle": "Quan hệ một-nhiều"
    }
  ]
}
```

| Field | Description | Data Type | Examples |
|---|---|---|---|
| weekPosition | Số thứ tự tuần, để ghi "Tuần 2" | int | `2` |
| hintStartMd, hintPitfallMd, sampleMd | Ba nấc gợi ý; `null` là không có nấc đó | string? |  |
| submittedAt | Lần nộp đầu tiên; `null` là chưa nộp | string? | `2026-12-28T10:00:00Z` |
| version | Gửi lại khi sửa hoặc nộp (BR-23) | int | `5` |
| criteria[].itemId, itemTitle | Bài nên học lại khi chưa đạt; `null` nếu không gắn hoặc bài đã vào thùng rác | string? |  |


## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Nội dung, tiêu chí hoặc link sai; xóa link của bài đã nộp; thiếu <code>version</code></td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "submissionUrl": [
      "Link bài làm phải là link https, tối đa 2000 ký tự."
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
            <td>Phiên bản gửi lên đã cũ (nơi khác vừa sửa)</td>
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
  s([Bắt đầu]) --> c0{"Dữ liệu hợp lệ?"}
  c0 -- Không --> f0["Trả 400"] --> k([Kết thúc])
  c0 -- Có --> l["Transaction: khóa lộ trình,<br/>đọc bài tập"] --> c1{"Còn?"}
  c1 -- Không --> f1["Trả 404"] --> k
  c1 -- Có --> c2{"Giống hệt bản đang lưu?"}
  c2 -- Có --> o1["Trả 200, không ghi gì"] --> k
  c2 -- Không --> c3{"version khớp?"}
  c3 -- Không --> f3["Trả 409"] --> k
  c3 -- Có --> c4{"Tiêu chí thuộc bài này,<br/>không xóa link đã nộp?"}
  c4 -- Không --> f0
  c4 -- Có --> o["Ghi, tăng version, trả 200"] --> k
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
  N->>B: Sửa đề hoặc dán link
  B->>F: PATCH /homeworks/{id}
  F->>A: PATCH /api/homeworks/{id}
  A->>D: BEGIN, khóa lộ trình FOR NO KEY UPDATE, đọc bài tập (của mình, chưa xóa)
  alt Không còn hoặc của người khác
    A-->>F: 404
    F-->>B: Báo không tìm thấy
  else Phiên bản đã đổi
    A-->>F: 409
    F-->>B: Báo vừa thay đổi, nút Tải lại, giữ phần đang gõ
  else Dữ liệu sai
    A-->>F: 400
    F-->>B: Báo lỗi tại ô
  else Hợp lệ
    A->>D: Ghi thay đổi, row_version + 1, đổi roadmaps.updated_at, ghi nhật ký, COMMIT
    A-->>F: 200
    F-->>B: Báo đã lưu
  end
```
