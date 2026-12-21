# NN – <tên chức năng>

Phiếu: `docs/quy-trinh/phieu/NN-ten.md` · PR: #.. · Spec: `docs/api/...` · Đọc trước: [bản đồ học](README.md)

Tài liệu cho người đang học, viết theo thứ tự **nghiệp vụ trước, code sau, kỹ thuật cuối**. Đọc xong phải trả lời được: chức năng làm gì cho người dùng, dữ liệu đi qua những đâu, code nằm ở file nào, vì sao chọn cách này mà không chọn cách khác, và đã sửa những lỗi gì trong lúc làm.

Quy tắc viết:
- Câu ngắn, lời thường. Thuật ngữ lần đầu xuất hiện phải giải thích ngay (hoặc trỏ tới mục Từ điển trong [README.md](README.md)).
- Mỗi khẳng định về code kèm `đường/dẫn/File.cs:dòng` đúng với code hiện tại.
- Không chép lại spec. Spec nói *làm gì*, tài liệu này nói *làm thế nào, vì sao, còn cách nào khác*.

## 0. Tóm tắt trong 3 dòng
Chức năng làm gì · kỹ thuật chính · điều quan trọng nhất cần nhớ.

## 1. Chức năng này làm gì (nghiệp vụ)
Kể như kể cho người không biết code: ai dùng, bấm gì, thấy gì. Có **một ví dụ cụ thể** (tên email, giờ, số lần) đi từ đầu tới cuối. Nêu các quy tắc nghiệp vụ (BR) bằng lời thường và *vì sao* có quy tắc đó (chống ai, bảo vệ cái gì).

## 2. Luồng đi từng bước
Một sơ đồ Mermaid `sequenceDiagram` cho luồng chính (Trình duyệt → BFF → API → DB → dịch vụ ngoài), rồi một bảng:

| Bước | Ai làm | Làm gì | Code ở đâu | Sai/hỏng ở bước này thì sao |
|---|---|---|---|---|

Sau bảng: các nhánh lỗi chính (mỗi nhánh một dòng: điều kiện → mã trả về → người dùng thấy gì).

## 3. Code đã viết gì
| File | Vai trò (lời thường) | Đọc thứ tự |
|---|---|---|

Kèm: file nào sửa ở phiếu trước, vì sao phải sửa.

## 4. Các kỹ thuật dùng
Mỗi kỹ thuật một mục con:

### 4.x <Tên kỹ thuật>
- **Là gì:** lời thường, có ví dụ đời thường.
- **Dùng ở đâu:** `File.cs:dòng`.
- **Vì sao cần:** gắn với yêu cầu cụ thể (BR, NFR, TC, STRIDE). Nếu bỏ đi thì hỏng gì (một ví dụ tấn công hoặc lỗi cụ thể).
- **Cách khác và vì sao không chọn:**

  | Cách | Ưu | Nhược | Vì sao không chọn ở đây |
  |---|---|---|---|

- **Có tối ưu hơn được không:** khi nào nên đổi sang cách khác (tải tăng, nhiều bản API, có ngân sách...), đổi thì tốn gì.

## 5. Các kỹ thuật kết hợp với nhau thế nào
Vì sao thiếu một kỹ thuật thì các kỹ thuật kia không đủ (ví dụ: có khóa theo email + IP mà không có giới hạn IP thì ...).

## 6. Lỗi đã gặp và đã sửa trong lúc làm
Ghi **mọi** lỗi thật tìm thấy khi review, thử ngược, chạy CI (kể cả lỗi môi trường làm test chập chờn). Đây là phần học quý nhất: lỗi do AI viết hay mắc.

| Lỗi | Vì sao xảy ra | Ai/cách nào phát hiện | Sửa thế nào | Test giữ cho không tái phát |
|---|---|---|---|---|

Mỗi lỗi ở đây cũng thêm một dòng vào mục "Nhật ký sửa lỗi" trong [`AGENTS.md`](../../AGENTS.md).

## 7. Lỗi hay gặp khi tự viết lại
| Lỗi | Hậu quả | Test bắt |
|---|---|---|

## 8. Câu hỏi tự kiểm
5–8 câu, tự trả lời trước rồi mới mở đáp án (`<details>`). Ít nhất 1 câu kiểu phỏng vấn ("nếu tải tăng 100 lần thì ...", "nếu chạy 2 bản API thì ...").

## 9. Tài liệu tham khảo
Nguồn chính thức (RFC, Microsoft Learn, PostgreSQL docs, OWASP), có link.
