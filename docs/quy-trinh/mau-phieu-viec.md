# Phiếu NN – <tên chức năng>

Nhánh: `feat/<tên>` · Worktree: `F:/learnops/.worktrees/<tên-nhánh>` · Người làm: agy · Người review: Claude · Trạng thái: Chờ làm / Đang làm / Đang review / Xong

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
Mỗi dòng là một test, ghi TC tương ứng. Có cả đường lỗi và ca biên. Dựng bằng skill `dung-test-case`.

| TC | Tình huống | Kết quả mong đợi |
|---|---|---|

### 6.1 Bảng mốc biên (bắt buộc)
Mỗi con số và mốc thời gian của phiếu một dòng. agy điền cột "Tên test"; thiếu dòng hoặc thiếu tên test là phiếu chưa xong. Xét đủ 10 nhóm biên (số đếm, thời hạn, cửa sổ, lịch, bộ đếm reset, hai trần cùng chạm, đồng thời, độ dài/chuẩn hóa chuỗi, cấu hình, dữ liệu có sẵn); nhóm không áp dụng ghi lý do.

| Quy tắc | Dưới ngưỡng | Đúng ngưỡng | Vượt ngưỡng | Biên thời gian (t−1s, t, t+1s) | Tên test |
|---|---|---|---|---|---|

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
# Độ bao phủ file của phiếu: xem từng dòng/nhánh chưa chạy
dotnet test -- --coverage --coverage-output-format cobertura --coverage-output "$(pwd)/TestResults/coverage.cobertura.xml"
python ~/.claude/skills/test-tu-dong/scripts/tom-tat-bao-phu.py TestResults/coverage.cobertura.xml --chi <thư mục của phiếu>
# Mutation trên file nghiệp vụ chính của phiếu (vài phút mỗi file): mutant còn sống phải có test hoặc lý do
dotnet stryker --mutate "**/<File>.cs"
cd ../.. && python scripts/kiem-tc.py
```

## 8. Tiêu chí xong
- Đủ test ở mục 6, bảng mốc biên 6.1 điền đủ tên test, lệnh mục 7 qua.
- Báo cáo có: dòng/nhánh chưa chạy của file phiếu và lý do, mutant Stryker còn sống và cách xử lý.
- Tài liệu kỹ thuật `docs/ky-thuat/NN-<tên>.md` theo mẫu, đủ mục 0–9.
- Lỗi tìm thấy và đã sửa trong lúc làm: ghi vào mục 6 của tài liệu và tạo một file trong `docs/quy-trinh/nhat-ky-sua-loi/` (xem README của thư mục).
- Không sửa file ngoài mục 5 (hoặc đã ghi lý do).
- Câu hỏi chưa rõ ghi ở mục 9, không tự quyết.

## 9. Câu hỏi của agy
(agy ghi khi gặp chỗ spec chưa nói)

## 10. Kết quả review
(Claude ghi: phát hiện, mức độ, đã sửa chưa)
