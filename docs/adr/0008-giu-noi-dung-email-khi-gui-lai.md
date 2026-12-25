# ADR-0008: Giữ nội dung email đã mã hóa trong lúc gửi lại

Ngày: 21/12/2026 · Trạng thái: **Đã chấp nhận hướng** (Lộc chọn cách D, 21/12/2026); Lộc duyệt ERD 0.12 kèm theo, 22/12/2026 · Liên quan: FR-01, BR-29, BR-45, NFR-07; [ADR-0005](0005-sao-luu.md), [ADR-0006](0006-ha-tang-render.md), [ADR-0007](0007-ten-mien-email.md)

## Bối cảnh
- Outbox tạo link và mã 6 số lúc gửi (BR-29), rồi gửi qua Resend với `Idempotency-Key: outbox/{id}`.
- Nếu lần gửi đầu không rõ kết quả (API bị dừng, mạng đứt sau khi Resend đã nhận), lần gửi lại **dựng nội dung mới**: mã mới, mã cũ bị vô hiệu. Hai khả năng:
  - Resend nhận cùng khóa nhưng nội dung khác: bỏ qua hoặc báo lỗi, người dùng giữ email có mã đã chết.
  - SMTP (không có khóa chống trùng): người dùng nhận 2 email, mã trong email đầu không dùng được.
- Lỗi này được tìm thấy khi review phần yêu cầu đăng ký.

## Phương án
1. **Khóa chống trùng theo lần gửi** (`outbox/{id}/{attempts}`): có thể gửi 2 email khác mã, mã trong email đầu chết.
2. **Không gửi lại khi kết quả mơ hồ:** người dùng có thể không nhận email nào, phải tự bấm gửi lại.
3. **Dựng lại mã từ khóa bí mật** (mã = HMAC(id)): mã cố định theo dòng, lộ khóa là tính được mọi mã, khó thu hồi.
4. **Dựng nội dung một lần, lưu bản mã hóa trong dòng outbox lúc gửi, xong thì xóa** (chọn, cách D Lộc duyệt): tốn 1 cột và 1 khóa bí mật.

## Quyết định
- Thêm cột `email_outbox.content_sealed bytea null`: nội dung đã dựng (tiêu đề, HTML, chữ thường) mã hóa **AES-256-GCM**.
  - Định dạng: 1 byte phiên bản (`0x01`) + nonce 12 byte ngẫu nhiên + bản mã + tag 16 byte.
  - Dữ liệu liên kết (AAD) = byte phiên bản + `id` của dòng outbox (17 byte): chép bản mã sang dòng khác, hay sửa byte phiên bản, thì giải mã lỗi.
- Khóa: biến `EMAIL_CONTENT_KEY` (base64 của đúng 32 byte), giữ ngoài DB (secret của Render). Thiếu hoặc sai độ dài: API không khởi động.
- Luồng gửi:
  1. Nhận việc như cũ (`attempts + 1`, `claimed_until`).
  2. `content_sealed` có giá trị: giải mã, dùng lại. Chưa có: gọi composer (tạo `signup_requests`, mã...), mã hóa, **ghi `content_sealed` có điều kiện còn giữ việc** (`StillClaimed`). Ghi không được (mất việc) thì không gửi.
     - Composer có ghi DB (tạo `signup_requests`, vô hiệu mã cũ) phải khóa dòng outbox (`FOR UPDATE`) và kiểm còn giữ việc **trong transaction của chính nó**, trước khi vô hiệu mã cũ. Không kiểm thì bên nhận việc cũ bị treo quá 2 phút có thể vô hiệu mã bên mới vừa gửi (review lần hai, 21/12/2026).
  3. Chỉ giao cho nhà cung cấp **sau khi** nội dung đã ghi xuống DB, cùng khóa `outbox/{id}`.
- Xóa (`content_sealed = null`) khi dòng sang `sent`, `failed`, `expired`. Dòng `queued`/`deferred` chờ thử lại vẫn giữ.
- Giải mã lỗi (khóa đã đổi, dữ liệu hỏng): đánh dấu `failed`, `last_error = content_unreadable`, không dựng lại (dựng lại là quay về lỗi P1-1). Người dùng bấm gửi lại để có email mới.
- Áp dụng cho **mọi loại email** cho đồng nhất (email thông báo cũng dựng một lần).
- Không ghi nội dung, nonce hay khóa vào log (NFR-07).
- Đổi một ý của ADR-0007: outbox **có** giữ nội dung trong lúc gửi (đã mã hóa, tối đa đến khi xong hoặc quá hạn); khi chưa gửi lần nào thì vẫn chỉ có `payload`.

## Hệ quả
- Tốt: lần gửi lại luôn cùng nội dung, Resend tự bỏ bản trùng; SMTP có trùng thì 2 email giống hệt, mã nào cũng dùng được.
- Tốt: lộ bản sao lưu DB (ADR-0005) không lộ link hay mã còn hạn, vì khóa ở ngoài DB.
- Xấu: phải giữ thêm 1 khóa bí mật. Đổi khóa: chờ hàng đợi trống hoặc chấp nhận vài email đang thử lại bị `failed` (người dùng gửi lại được).
- Xấu: link trong email thử lại hôm sau (hết hạn mức ngày) tính hạn từ lúc dựng lần đầu, không phải lúc gửi được.

## Khi nào xem lại
- Cần đổi khóa thường xuyên: thêm `EMAIL_CONTENT_KEY_PREVIOUS` và byte phiên bản chọn khóa.
- Đổi nhà cung cấp không hỗ trợ `Idempotency-Key`: lần gửi lại có thể thành 2 email giống hệt, xem có cần chống trùng phía mình không.
- Có nhiều instance API gửi cùng lúc: kiểm lại điều kiện `StillClaimed` khi ghi bản mã.
