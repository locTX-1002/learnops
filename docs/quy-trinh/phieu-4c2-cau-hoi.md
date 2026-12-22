# Câu hỏi phiếu 4c2

| # | Câu hỏi | Lựa chọn | Đề xuất | Trạng thái |
|---|---|---|---|---|
| 1 | Hoàn tất đăng ký khi **vừa** hết chỗ (BR-37) **vừa** là email đã có tài khoản: trả lỗi nào trước? Spec `docs/api/xac-thuc/hoan-tat-dang-ky.md` (sơ đồ) ghi `409 already_registered` rồi mới `403 signup_closed`; code kiểm `403` trước (`apps/api/src/LearnOps.Api/Modules/Accounts/Signup/SignupCompleteService.cs:227`). Phát hiện: agy soát độc lập 22/12/2026. | A) Sửa spec theo code: hết chỗ thì luôn 403, không cho biết email đã có tài khoản. B) Sửa code theo spec: 409 trước. | **A**: lúc đóng đăng ký, ai cầm link hợp lệ cũng chỉ thấy 403, không dò được email nào đã đăng ký. Hai trường hợp đều chỉ xảy ra với người đã nhận được email nên rủi ro thấp; A đơn giản hơn vì kiểm trần ngay sau khi lấy khóa. | **Lộc chốt 22/12/2026: A**, đã sửa spec |
