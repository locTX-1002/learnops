# Phiếu NN – <tên chức năng>

Nhánh: `feat/<tên>` · Worktree: `F:/learnops-wt/<tên>` · Người làm: agy · Người review: Claude · Trạng thái: Chờ làm / Đang làm / Đang review / Xong

## 1. Mục tiêu
Một hai câu: xong phiếu này thì hệ thống làm được gì.

## 2. Nguồn bắt buộc đọc
- Spec API: `docs/api/...` (chỉ những file liên quan)
- SRS: FR-.., BR-..
- ERD: bảng ...
- ADR: ...

## 3. Phạm vi
**Làm:** danh sách endpoint, service, job.
**Không làm (để phiếu sau):** ...

## 4. Quyết định kỹ thuật đã chốt cho phiếu này
Những điều spec không nói mà Claude đã chốt (thư viện, cấu hình, tên lớp). agy không tự đổi.

## 5. File được sửa / tạo
- `apps/api/src/...`
- `apps/api/tests/...`
- `docs/ky-thuat/NN-<tên>.md`

## 6. Test phải có
Mỗi dòng là một test, ghi TC tương ứng. Có cả đường lỗi và ca biên.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
```

## 8. Tiêu chí xong
- Đủ test ở mục 6, lệnh mục 7 qua.
- Tài liệu kỹ thuật `docs/ky-thuat/NN-<tên>.md` theo mẫu, đủ mục 0–9.
- Lỗi tìm thấy và đã sửa trong lúc làm: ghi vào mục 6 của tài liệu và bảng Nhật ký sửa lỗi trong `AGENTS.md`.
- Không sửa file ngoài mục 5 (hoặc đã ghi lý do).
- Câu hỏi chưa rõ ghi ở mục 9, không tự quyết.

## 9. Câu hỏi của agy
(agy ghi khi gặp chỗ spec chưa nói)

## 10. Kết quả review
(Claude ghi: phát hiện, mức độ, đã sửa chưa)
