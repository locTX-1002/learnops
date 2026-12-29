# Sơ đồ tuần tự

Bản 0.7 · 19/12/2026 · Dựa trên SRS v1.8, ADR-0003, ADR-0004 và thiết kế API 0.2 (`docs/api/`).

Ba sơ đồ này vẽ luồng tổng qua nhiều API và thành phần. Đủ mã phản hồi, thân lỗi và kiểm dữ liệu của từng API xem file thiết kế API ghi dưới mỗi sơ đồ.

Quy tắc vẽ: trình duyệt chỉ nói chuyện với BFF (SRS 2.1), trừ widget Turnstile lấy token thẳng từ Cloudflare; mọi nhánh đều kết thúc bằng phản hồi về trình duyệt, nhánh dừng giữa chừng dùng `break`; nhãn mũi tên ngắn, chi tiết cơ chế để ở ADR.

## Đăng nhập
Đăng nhập qua BFF (UC-02). Chi tiết API: `docs/api/xac-thuc/dang-nhap.md` (`POST /api/auth/login`).

```mermaid
sequenceDiagram
  autonumber
  actor K as Khách
  participant B as Trình duyệt
  participant F as BFF (Next.js)
  participant A as API (.NET)
  participant D as PostgreSQL
  participant T as Turnstile
  K->>B: Nhập email, mật khẩu
  opt Lần trước bị yêu cầu chống bot
    B->>T: Widget lấy token
  end
  B->>F: POST /login (+ token nếu có)
  alt Origin sai hoặc thiếu
    F-->>B: 403
  else Origin đúng
    F->>A: POST /api/auth/login + IP thật (ADR-0004)
    alt IP quá 20 lần/phút (chặn trước khi đọc DB)
      A-->>F: 429 + Retry-After
      F-->>B: Báo thử lại sau
    else Trong giới hạn
    A->>D: Đọc khóa (email + IP), người dùng
    alt Đang bị khóa
      A-->>F: 423 locked + số giây chờ
      F-->>B: Báo chờ, nút đặt lại mật khẩu
    else Chưa bị khóa
      opt Đã sai từ 3 lần liên tiếp (BR-46)
        A->>T: Kiểm token (tối đa 3 giây)
        Note over A,T: Turnstile lỗi hoặc quá 3 giây thì cho qua
        break Token sai hoặc thiếu
          A-->>F: 403 turnstile_required
          F-->>B: Hiện Turnstile, gửi lại
        end
      end
      alt Sai email hoặc mật khẩu
        A->>D: Tăng bộ đếm sai
        A-->>F: 401 (từ lần sai thứ 3 kèm cờ cần chống bot)
        F-->>B: Báo lỗi chung, hiện Turnstile nếu có cờ
      else Hợp lệ
        A->>D: Tạo phiên, refresh token (hash)
        A-->>F: Access token 5 phút + refresh token
        F->>D: Ghi bff.sessions (token mã hóa)
        F-->>B: Cookie __Host-sid, về trang đang mở dở
      end
    end
    end
  end
```

## Xoay vòng
Làm mới token một lần mỗi phiên và phát hiện dùng lại (BR-18, UC-02 A1, A2, E3). Chi tiết API: `docs/api/xac-thuc/lam-moi-token.md` (`POST /api/auth/refresh`).

```mermaid
sequenceDiagram
  autonumber
  participant B as Trình duyệt
  participant F as BFF (Next.js)
  participant A as API (.NET)
  participant D as PostgreSQL
  B->>F: Request kèm cookie __Host-sid
  F->>D: Đọc bff.sessions theo cookie
  opt Access token hết hạn
    Note over F: Single-flight theo id phiên trong bộ nhớ BFF:<br/>request đến sau chờ chung kết quả, không khóa DB
    opt Chưa có lần làm mới nào đang chạy cho phiên này
      F->>D: Đọc lại bff.sessions
      Note over F: token_version đã đổi (request khác vừa làm mới)<br/>thì dùng luôn, bỏ qua bước dưới
      F->>A: POST /api/auth/refresh (R1)
      break IP quá 60 lần/phút (BR-40, không thu hồi phiên)
        A-->>F: 429 + Retry-After
        F-->>B: Báo thử lại sau
      end
      A->>D: Tìm R1
      break R1 hết hạn, không có, hoặc phiên đã thu hồi
        A-->>F: 401 reason = expired
        F->>D: Xóa bff.sessions
        F-->>B: Xóa cookie, về trang đăng nhập
      end
      break R1 đã dùng (bị đánh cắp)
        A->>D: Thu hồi phiên, hẹn email cảnh báo
        A-->>F: 401 reason = reused
        F->>D: Xóa bff.sessions
        F-->>B: Xóa cookie, về trang đăng nhập
      end
      A->>D: Đánh dấu R1 đã dùng, tạo R2
      A-->>F: Access token mới + R2
      F->>D: Lưu token mới nếu token_version chưa đổi
    end
  end
  F->>A: Gọi API kèm access token còn hạn
  A->>D: Kiểm sessions.revoked_at
  A-->>F: Dữ liệu
  F-->>B: Dữ liệu
```

## Tự lưu
Tự lưu ghi chú khi hai tab cùng sửa (UC-05 E1). Cả hai tab đi qua BFF. Chi tiết API: `docs/api/ghi-chu/tu-luu.md` (`PUT /api/notes/{id}`, có cả 413 khi quá 200 KB và cách giữ nháp khi mất mạng).

```mermaid
sequenceDiagram
  autonumber
  actor N as Người dùng
  participant T1 as Tab 1
  participant T2 as Tab 2
  participant F as BFF (Next.js)
  participant A as API (.NET)
  N->>T1: Sửa ghi chú (v7)
  T1->>F: PUT ghi chú (v7)
  F->>A: PUT /api/notes/{id} (v7)
  A-->>F: 200, v8
  F-->>T1: Đã lưu, v8
  N->>T2: Sửa đoạn khác (v7)
  T2->>F: PUT ghi chú (v7)
  F->>A: PUT /api/notes/{id} (v7)
  A-->>F: 409 version_conflict + bản v8
  F-->>T2: 409 + bản v8
  T2-->>N: Hiện hai bản cạnh nhau
  alt Giữ bản của tôi
    N->>T2: Chọn giữ bản của tôi
    T2->>F: PUT (v8, overwrite = true)
    F->>A: PUT /api/notes/{id}<br/>(v8, overwrite = true)
    A-->>F: 200, v9, ghi nhật ký ghi đè
    F-->>T2: Đã lưu, v9
  else Dùng bản trên máy chủ
    N->>T2: Chọn bản máy chủ
    T2-->>N: Bỏ bản đang soạn, hiện v8
  end
```
