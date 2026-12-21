# Quy trình giao việc code cho agy

Bản 0.1 · 21/12/2026 · Lộc duyệt khung 21/12/2026

## Vai trò

| Ai | Làm gì |
|---|---|
| Lộc | Chốt nghiệp vụ, duyệt spec, merge PR. Đọc tài liệu kỹ thuật của từng chức năng để học |
| Claude | Chia việc, viết phiếu, review code, chạy kiểm độc lập, mở PR |
| agy | Viết code, test và tài liệu kỹ thuật theo phiếu, trong worktree riêng |

## Vòng một phiếu việc

1. **Claude viết phiếu** theo [mẫu](mau-phieu-viec.md) vào `docs/quy-trinh/phieu/`. Mỗi phiếu là một PR, vừa sức review (khoảng ≤ 800 dòng code, không tính test).
2. **Tạo worktree riêng** `F:/learnops-wt/<tên-nhánh>` từ `origin/main`. Một worktree chỉ một agent sửa.
3. **agy code**: `agy -p "<đọc phiếu X và làm>" --mode accept-edits` chạy trong worktree đó. agy không commit, không push.
4. **Claude review**, đủ các lớp dưới đây mới mở PR:
   - Chạy lại toàn bộ lệnh kiểm trong phiếu, đọc output thật.
   - Thử ngược cho mỗi quy tắc quan trọng: cài lỗi vào code, test phải đỏ; trả lại code, test xanh (skill `testing-discipline` mục 5).
   - `code-review-expert` và `security-review`.
   - agy soát lần hai ở chế độ chỉ đọc (`--mode plan`), dùng phiên mới.
   - Tài liệu kỹ thuật đủ 7 phần theo [mẫu](../ky-thuat/_mau.md), dòng code trích đúng.
5. **Sửa theo review**: Claude ghi phát hiện vào cuối phiếu, giao agy sửa, rồi soát lại đúng chỗ vừa sửa.
6. **Mở PR** (Claude commit, không ghi công AI), CI xanh, chạy `kiem-pr-san-sang.sh`, báo Lộc.
7. **Lộc merge**. Claude xóa nhánh và worktree.

## Quy tắc

- Phiếu chỉ dẫn tới spec, SRS, ERD đã duyệt. Gặp chỗ spec chưa nói thì agy dừng và ghi câu hỏi vào phiếu, không tự chọn nghiệp vụ.
- agy chỉ sửa file trong danh sách "được sửa" của phiếu. Muốn sửa file khác thì ghi lý do vào phiếu.
- Thêm package: phải ghi trong phiếu, bản chính chủ, ghim phiên bản trong `Directory.Packages.props`.
- Không đổi migration đã merge; cần đổi schema thì thêm migration mới và báo Claude.
- Thiếu tài liệu kỹ thuật là phiếu chưa xong.
