# Swimlane – 6 luồng đợt 1

Bản 0.2 · 17/12/2026 · Dựa trên SRS v1.6 (UC-01..UC-06).

Quy tắc vẽ: lane chỉ gồm actor và thành phần thật sự làm việc (không có lane chỉ 1 ô); ô Kết thúc nằm ngoài mọi lane; mỗi ô ≤ 28 ký tự, không chép câu thông báo giao diện, không lặp chi tiết kỹ thuật (token, outbox...) đã có ở SRS và sơ đồ tuần tự. Chi tiết từng bước và mã test case: xem luồng trong SRS.

## UC-01
Đăng ký và xác minh email.

```mermaid
flowchart LR
  subgraph K["Khách"]
    a1["Nhập email, mật khẩu"]
    a2["Mở link xác minh"]
  end
  subgraph H["LearnOps"]
    b1{"Hợp lệ và còn chỗ?"}
    b2{"Email đã có tài khoản?"}
    b3["Tạo tài khoản, gửi link"]
    b4["Gửi email báo đã có"]
    b5{"Link còn hạn?"}
    b6["Đánh dấu đã xác minh"]
    b7["Báo lý do từ chối"]
    b8["Báo hết hạn, cho gửi lại"]
  end
  done(["Kết thúc"])
  a1 --> b1
  b1 -- "Không" --> b7 --> done
  b1 -- "Có" --> b2
  b2 -- "Rồi" --> b4 --> done
  b2 -- "Chưa" --> b3 --> a2 --> b5
  b5 -- "Còn" --> b6 --> done
  b5 -- "Hết" --> b8 --> done
```

## UC-02
Đăng nhập bằng email/mật khẩu.

```mermaid
flowchart LR
  subgraph K["Khách"]
    a1["Nhập email, mật khẩu"]
    a2["Vào trang Tổng quan"]
  end
  subgraph H["LearnOps"]
    b1{"Đang bị khóa?"}
    b2{"Mật khẩu đúng?"}
    b3["Tăng đếm, đủ 5 thì khóa"]
    b4{"Đã xác minh email?"}
    b5["Tạo phiên đăng nhập"]
    b6["Báo thời gian chờ"]
    b7["Từ chối, cho gửi lại"]
  end
  done(["Kết thúc"])
  a1 --> b1
  b1 -- "Có" --> b6 --> done
  b1 -- "Không" --> b2
  b2 -- "Sai" --> b3 --> done
  b2 -- "Đúng" --> b4
  b4 -- "Chưa" --> b7 --> done
  b4 -- "Rồi" --> b5 --> a2 --> done
```

## UC-03
Quên mật khẩu.

```mermaid
flowchart LR
  subgraph K["Khách"]
    a1["Nhập email"]
    a2["Mở link, nhập mật khẩu mới"]
  end
  subgraph H["LearnOps"]
    b0["Trả lời trung tính"]
    b1{"Có tài khoản, chưa vượt?"}
    b2["Gửi link đặt lại"]
    b3{"Link còn hạn?"}
    b4["Đổi mật khẩu, thu hồi phiên"]
    b5["Báo hết hạn"]
  end
  done(["Kết thúc"])
  a1 --> b0 --> b1
  b1 -- "Không" --> done
  b1 -- "Có" --> b2 --> a2 --> b3
  b3 -- "Còn" --> b4 --> done
  b3 -- "Hết" --> b5 --> done
```

## UC-04
Xóa một tuần trong lộ trình.

```mermaid
flowchart LR
  subgraph N["Người dùng"]
    a1["Bấm xóa tuần"]
    a2["Chọn cách xử lý mục"]
    a3{"Bấm Hoàn tác?"}
  end
  subgraph H["LearnOps"]
    b0{"Tuần còn mục?"}
    b1{"Cấu trúc còn mới nhất?"}
    b2["Xóa mềm tuần, xử lý mục"]
    b3["Tính lại phần trăm"]
    b4["Khôi phục cả lô"]
    b5["Báo xung đột, tải lại"]
  end
  done(["Kết thúc"])
  a1 --> b0
  b0 -- "Có" --> a2 --> b1
  b0 -- "Không" --> b1
  b1 -- "Không" --> b5 --> done
  b1 -- "Có" --> b2 --> b3 --> a3
  a3 -- "Có" --> b4 --> done
  a3 -- "Không" --> done
```

## UC-05
Soạn ghi chú và tự lưu. Phần xử lý khi hai nơi cùng sửa vẽ ở [sơ đồ tuần tự](tuan-tu.md#tự-lưu).

```mermaid
flowchart LR
  subgraph N["Người dùng"]
    a1["Gõ markdown"]
    a2["Chọn bản giữ lại"]
  end
  subgraph T["Trình duyệt"]
    t1["Xem trước đã lọc script"]
    t2["Tự lưu sau 2 giây"]
    t3{"Có mạng?"}
    t4["Giữ nháp, chờ có mạng"]
    t5["Hiện hai bản"]
  end
  subgraph H["LearnOps"]
    b1{"Phiên bản khớp?"}
    b2["Lưu nguyên nội dung"]
  end
  done(["Kết thúc"])
  a1 --> t1 --> t2 --> t3
  t3 -- "Không" --> t4 --> t3
  t3 -- "Có" --> b1
  b1 -- "Khớp" --> b2 --> done
  b1 -- "Lệch" --> t5 --> a2 --> done
```

## UC-06
Xóa, khôi phục và xóa vĩnh viễn.

```mermaid
flowchart LR
  subgraph N["Người dùng"]
    a1["Xóa và xác nhận"]
    a2{"Bấm Hoàn tác?"}
    a3{"Chọn trong thùng rác"}
  end
  subgraph H["LearnOps"]
    b1["Xóa mềm cả lô"]
    b6["Khôi phục ngay"]
    b2{"Cha còn tồn tại?"}
    b3["Khôi phục cả lô"]
    b4["Yêu cầu khôi phục cha"]
    b5["Xóa cứng ngay"]
  end
  subgraph J["Job nền"]
    j1{"Quá 30 ngày?"}
    j2["Xóa cứng, chạy lặp an toàn"]
  end
  done(["Kết thúc"])
  a1 --> b1 --> a2
  a2 -- "Có" --> b6 --> done
  a2 -- "Không" --> a3
  a3 -- "Khôi phục" --> b2
  b2 -- "Còn" --> b3 --> done
  b2 -- "Không" --> b4 --> done
  a3 -- "Xóa vĩnh viễn" --> b5 --> done
  a3 -- "Để nguyên" --> j1
  j1 -- "Chưa" --> done
  j1 -- "Rồi" --> j2 --> done
```
