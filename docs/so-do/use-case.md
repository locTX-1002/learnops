# Sơ đồ use case – LearnOps

Bản 0.4 · 17/12/2026 · Dựa trên SRS v1.8. Viền liền = đợt 1, viền đứt = đợt 2–3. Mã UC trùng tên luồng trong SRS; thứ tự ô xếp theo actor để dây không cắt nhau.

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 200}}}%%
flowchart LR
  guest["Khách"]:::actor
  user["Người dùng"]:::actor
  job["Job nền"]:::actor
  subgraph lo["LearnOps"]
    uc1(["UC-01 Đăng ký (xác minh email trước)"]):::d1
    uc2(["UC-02 Đăng nhập email/mật khẩu"]):::d1
    ucOauth(["Đăng nhập Google/GitHub, passkey"]):::d2
    uc9(["UC-09 Đổi ngôn ngữ, sáng/tối"]):::d1
    uc3(["UC-03 Quên, đổi mật khẩu"]):::d1
    uc7(["UC-07 Tạo lộ trình, cập nhật tiến độ"]):::d1
    uc4(["UC-04 Xóa tuần trong lộ trình"]):::d1
    uc8(["UC-08 Ghi nhật ký lỗi"]):::d1
    uc5(["UC-05 Soạn ghi chú, tự lưu"]):::d1
    uc6(["UC-06 Xóa, khôi phục, xóa vĩnh viễn"]):::d1
    uc10(["UC-10 Đăng xuất, hết hạn phiên"]):::d1
    ucFile(["Nhập/xuất file ghi chú"]):::d2
    ucAi(["Sinh câu hỏi ôn tập bằng AI"]):::d2
    ucDev(["Xem thiết bị, đăng xuất từ xa"]):::d2
    ucDel(["Xóa tài khoản"]):::d2
    ucExp(["Tải toàn bộ dữ liệu"]):::d2
    ucPurge(["UC-06 Xóa cứng dữ liệu quá hạn"]):::d1
  end
  guest --- uc1
  guest --- uc2
  guest --- ucOauth
  guest --- uc9
  user --- uc9
  guest --- uc3
  user --- uc3
  user --- uc7
  user --- uc4
  user --- uc8
  user --- uc5
  user --- uc6
  user --- uc10
  user --- ucFile
  user --- ucAi
  user --- ucDev
  user --- ucDel
  user --- ucExp
  job --- ucPurge
  classDef actor fill:#08427b,color:#fff,stroke:#052e56
  classDef d1 fill:#fff,stroke:#1168bd,stroke-width:2px,color:#111
  classDef d2 fill:#fff,stroke:#888,stroke-width:2px,stroke-dasharray:5 4,color:#444
  style lo fill:none,stroke:#444
```
