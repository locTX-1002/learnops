# NN – <tên chức năng>: kỹ thuật dùng

Phiếu: `docs/quy-trinh/phieu/NN-ten.md` · PR: #.. · Spec: `docs/api/...`

Tài liệu này dành cho người đang học: đọc xong phải trả lời được "code làm gì, vì sao làm vậy, sai thì hỏng ở đâu". Không chép lại spec; spec nói *làm gì*, tài liệu này nói *làm thế nào và vì sao*.

## 1. Bài toán
Chức năng giải quyết việc gì, khó ở đâu (tranh chấp đồng thời, bảo mật, hạn mức...). 3–5 câu.

## 2. Các kỹ thuật dùng
Mỗi kỹ thuật một mục con:

### 2.x <Tên kỹ thuật>
- **Là gì:** giải thích bằng lời thường, có ví dụ đời thường nếu được.
- **Dùng ở đâu trong code:** `đường/dẫn/File.cs:dòng`.
- **Vì sao chọn:** gắn với yêu cầu cụ thể (BR, NFR, TC).
- **Đánh đổi:** cái được, cái mất.
- **Phương án đã loại:** cách khác là gì, vì sao không dùng.

## 3. Các kỹ thuật kết hợp với nhau thế nào
Một sơ đồ (Mermaid sequence hoặc flowchart) cho luồng chính, ghi rõ kỹ thuật nào chạy ở bước nào. Giải thích vì sao thiếu một kỹ thuật thì các kỹ thuật kia không đủ (ví dụ: khóa dòng mà không có cập nhật có điều kiện thì ...).

## 4. Đi theo code
Thứ tự nên đọc file, mỗi file một dòng: vai trò của nó.

## 5. Lỗi hay gặp
Lỗi dễ mắc khi tự viết lại chức năng này, và test nào trong PR bắt được lỗi đó.

| Lỗi | Hậu quả | Test bắt |
|---|---|---|

## 6. Câu hỏi tự kiểm
5–8 câu, tự trả lời trước rồi mới mở đáp án (đáp án để trong `<details>`). Có ít nhất 1 câu kiểu phỏng vấn ("nếu tải tăng 100 lần thì ...").

## 7. Tài liệu tham khảo
Nguồn gốc (RFC, tài liệu Microsoft, PostgreSQL docs), có link.
