# PATCH /api/items/{id} – Sửa mục học, đổi trạng thái

[TOC]

---
## Overview

Sửa tên, mô tả, link hoặc trạng thái (tích "xong" ở trang lộ trình hay ngay trên Tổng quan đều gọi API này). Kiểm phiên bản của **mục** (BR-23): hai nơi sửa hai mục khác nhau không xung đột. Sửa mục cũng tính là sửa lộ trình (BR-21). Gửi đúng giá trị đang lưu thì trả 200 với `version` hiện tại, không ghi gì và không đẩy lộ trình lên đầu (TC-171). Đổi trạng thái thì nhật ký ghi loại "đổi trạng thái", đổi trường khác ghi loại "sửa", đổi cả hai thì ghi hai dòng; mô tả chỉ ghi là có đổi, không chép nội dung. Trả phần trăm tuần và lộ trình mới để giao diện cập nhật ngay. Liên quan: FR-03, FR-14, UC-07, BR-21, TC-12, TC-15, TC-81, TC-123, TC-169, TC-171.

## API Specification

| API        | URL             |
| ---------- | --------------- |
| PATCH      | /api/items/{id} |
| Permission | Người dùng đã đăng nhập, chủ sở hữu dữ liệu |

## Request sample

```json
{
  "status": "done",
  "version": 3
}
```

| Field         | Description            | Data Type | Examples                      |
| ------------- | ---------------------- | --------- | ----------------------------- |
| title         | Tùy chọn, không rỗng, ≤ 200 ký tự (BR-30); không nhận `null` | string?   | `Quan hệ một-nhiều`           |
| descriptionMd | Tùy chọn, ≤ 10.000 ký tự; `null` là xóa trắng, bỏ trường là giữ nguyên | string?   |                               |
| resourceUrl   | Tùy chọn, http/https, ≤ 2.000 ký tự (BR-30); `null` hoặc rỗng là xóa link | string?   |                               |
| status        | Tùy chọn, không nhận `null`; từ trạng thái khác sang `done` thì ghi `completed_at`, đang `done` mà gửi lại `done` thì giữ ngày cũ, rời `done` thì xóa trắng | string?   | `todo`, `in_progress`, `done` |
| version       | Phiên bản mục đang giữ | int       | `3`                           |

## Response sample

200 OK

```json
{
  "id": "3b1f8c2a-6d4e-4f1a-9c7b-2e5d8a0f1b3c",
  "status": "done",
  "version": 4,
  "weekPercent": 100,
  "roadmapPercent": 46
}
```

| Field          | Description                                                | Data Type | Examples |
| -------------- | ---------------------------------------------------------- | --------- | -------- |
| weekPercent    | Phần trăm tuần sau thay đổi                                | int       | `50`     |
| roadmapPercent | Phần trăm lộ trình (BR-21)                                 | int       | `42`     |

## Validation

<table>
    <th>Status code</th>
    <th>Description</th>
    <th>Examples</th>
    <tbody>
        <tr>
            <td>400</td>
            <td>Tên rỗng, chỉ khoảng trắng hoặc quá 200 ký tự; mô tả quá 10.000 ký tự; link sai dạng, không phải http/https hoặc quá 2.000 ký tự; trạng thái lạ hoặc <code>null</code>; thiếu <code>version</code> hoặc số âm; hoặc không gửi trường nào</td>
<td>

```json
{
  "title": "Dữ liệu không hợp lệ",
  "status": 400,
  "code": "validation_failed",
  "errors": {
    "status": [
      "Trạng thái không hợp lệ."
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
            <td>409</td>
            <td>Chuyển sang <code>done</code> khi tuần chưa mở (BR-51); đổi trạng thái khác hoặc sửa nội dung thì không chặn</td>
<td>

```json
{
  "title": "Tuần này chưa mở",
  "status": 409,
  "code": "week_locked",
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
  c0 -- Có --> lk["Transaction: khóa lộ trình của mục<br/>(của mình, chưa xóa)"] --> cl{"Khóa được?"}
  cl -- Không --> f404
  cl -- Có --> eq{"Mục còn và giống hệt<br/>bản đang lưu?"}
  eq -- Có --> same["Trả 200, version hiện tại,<br/>không ghi gì"] --> k
  eq -- Không --> wl{"Chuyển sang xong<br/>khi tuần chưa mở?"}
  wl -- Có --> fwl["Hủy transaction,<br/>trả 409 week_locked"] --> k
  wl -- Không --> u["UPDATE mục có điều kiện:<br/>chưa xóa, version khớp"] --> c1{"Cập nhật 1 dòng?"}
  c1 -- Có --> ok0["Đổi updated_at của lộ trình,<br/>ghi nhật ký (trước/sau), tính lại %"] --> ok1["Trả 200"] --> k
  c1 -- Không --> r["Hủy transaction,<br/>đọc lại theo id + user_id"] --> c2{"Còn, chưa xóa?"}
  c2 -- Không --> f404["Trả 404"] --> k
  c2 -- Có --> f409["Trả 409"] --> k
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
  N->>B: Tích Xong
  B->>F: PATCH /items/{id}
  F->>A: PATCH /api/items/{id}
  alt Dữ liệu sai
    A-->>F: 400
    F-->>B: Bỏ tích, báo lỗi
  else Dữ liệu hợp lệ
    A->>D: BEGIN, đọc roadmap_id của mục, khóa lộ trình FOR NO KEY UPDATE (của mình, chưa xóa)
    Note over A,D: Không khóa được thì ROLLBACK, trả 404 như nhánh dưới. Giống hệt bản đang lưu thì trả 200, không ghi gì. Chuyển sang xong khi tuần chưa mở thì ROLLBACK, trả 409 week_locked (BR-51)
    A->>D: UPDATE items SET status, completed_at, row_version + 1 WHERE id, user_id, deleted_at IS NULL, row_version = 3
    alt 1 dòng
      A->>D: Đổi roadmaps.updated_at, ghi nhật ký, tính lại %, COMMIT
      A-->>F: 200 + % mới
      F-->>B: Cập nhật % tuần và lộ trình
    else 0 dòng
      A->>D: ROLLBACK, đọc lại mục theo id + user_id
      alt Không có, đã xóa hoặc của người khác
        A-->>F: 404
        F-->>B: Báo không tìm thấy
      else Còn, phiên bản đã đổi
        A-->>F: 409
        F-->>B: Báo vừa thay đổi, nút Tải lại
      end
    end
  end
```
