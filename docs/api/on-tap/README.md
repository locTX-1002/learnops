# Ôn thẻ ngắt quãng FSRS-5 (nháp, chờ duyệt)

Trạng thái: **Nháp (chờ Claude và chủ dự án duyệt trước khi làm DB, API và giao diện).** Liên kết: SRS **FR-20** (`BR-64..BR-68`, bản `v1.27`), ERD **`0.20`**, API **`#69`** và **`#70`**.

## 1. Mục tiêu

Xây dựng chức năng ôn thẻ ngắt quãng (`/review`) lưu hoàn toàn ở máy chủ PostgreSQL để đồng bộ giữa các thiết bị, dùng **FSRS-5 thuần** và lấy đủ 4 nguồn học tập thực tế (không phụ thuộc riêng vào AI khi AI chưa bật trên web thật).

## 2. Nguồn thẻ (4 nguồn, không giới hạn 8 bản ghi mới nhất)

Hàng đợi lấy thẻ còn sống của chính người dùng (`user_id = currentUser`):

1. `"error_log"`: dòng trong `error_logs` có `deleted_at IS NULL`, `symptom` không rỗng, **và có ít nhất `root_cause_md` hoặc `fix_md` không rỗng**.
   - Nếu cả `root_cause_md` và `fix_md` đều trống: **không đưa vào hàng đợi**; trả `incompleteErrorLogCount` để giao diện nhắc nhẹ người học bổ sung cách sửa.
   - `sourceId = error_logs.id`, `sourceKey = ""`.
2. `"ai_question"`: dòng trong `ai_questions` thuộc bộ `ai_question_sets` có `status = 'done'` của `notes` còn sống (`deleted_at IS NULL`).
   - `sourceId = ai_questions.id`, `sourceKey = ""`.
3. `"play_mistake"`: câu có `misses > 0` trong cột `results` (mảng `{key, misses}`) của bảng `item_plays` thuộc `items` còn sống (`deleted_at IS NULL`). Gom theo từng cặp `(items.id, play_key, question_key)` để mỗi câu sai chỉ tạo tối đa 1 thẻ ôn.
   - `sourceId = items.id`, `sourceKey = "<play_key>:<question_key>"`.
4. `"lesson_check"`: câu thử nhanh gắn với mục học (`items`) đã ở trạng thái `done` và chưa bị xóa mềm. Phạm vi nguồn câu (chỉ bài mẫu hay cả bài tự tạo) chờ chủ dự án chốt ở câu hỏi #4 của SRS FR-20.
   - `sourceId = items.id`, `sourceKey = "<check_key>"`.

## 3. Thứ tự ưu tiên và giới hạn

1. Thẻ **đến hạn / quá hạn** (`next_review_at <= now`) xếp trước theo `next_review_at ASC, id ASC`.
2. Thẻ **mới** (chưa từng chấm, chưa có dòng trong `review_cards`) xếp sau theo thứ tự tạo tăng dần, bị chặn bởi hạn mức thẻ mới trong ngày (đặt lại `0:00 UTC+7`).
3. **Giá trị đề xuất chờ chủ dự án chốt (SRS FR-20):**
   - Mỗi lượt ôn mặc định **5 câu** (`limit = 5`, cho phép `1..50`).
   - Hạn mức thẻ mới mặc định **10 thẻ mới/ngày** (thẻ đã có lịch và đến hạn không bị giới hạn).

## 4. Thuật toán FSRS-5 thuần và bộ trọng số chuẩn

Chỉ dùng **một công thức duy nhất: FSRS-5 thuần** (bỏ hoàn toàn các mốc cố định trước đó) để `previewIntervals` và lịch lưu DB khớp nhau 100%, dễ viết unit test đối chiếu.

- Tham số cố định: `desired_retention = 0.9`, `decay = -0.5`, `factor = 19 / 81` (`≈ 0.2345679`).
- **Bộ 19 trọng số mặc định chính thức FSRS-5 (`w0..w18`):**

```text
w = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621
]
```

- **Công thức khởi tạo cho thẻ mới** (với mức đánh giá `G` thuộc `{1, 2, 3, 4}`):
  - `S0(G) = w[G - 1]` (ngày)
  - `D0(G) = clamp(w4 - exp(w5 * (G - 1)) + 1, 1.0, 10.0)`
  - Khoảng cách hẹn kế tiếp (ngày): `I(S) = (S / factor) * (desired_retention^(1 / decay) - 1)` = `S` khi `desired_retention = 0.9`.

- **Vector kiểm thử cho thẻ mới (từ chính bộ 19 trọng số trên):**

| `rating` | Nhãn vi / en | Trạng thái sau chấm | `S0` (ngày) | `D0` | Khoảng hẹn kế tiếp |
|---:|---|---|---:|---:|---|
| `1` | Quên / Again | `learning` | `0.40255` | `7.1949` | `580 phút` (~9,7 giờ) |
| `2` | Khó / Hard | `review` | `1.18385` | `6.4883` | `1 ngày` |
| `3` | Nhớ / Good | `review` | `3.173` | `5.2824` | `3 ngày` |
| `4` | Dễ / Easy | `review` | `15.69105` | `3.2245` | `16 ngày` |

*(Ghi chú: Câu hỏi #3 trong SRS FR-20 chờ chủ dự án xác nhận giữa giữ nguyên FSRS-5 thuần `580 phút` hay thêm bước nhắc lại `10 phút` trong phiên khi bấm Quên.)*

- **Bất biến đơn điệu bắt buộc:** Với mọi trạng thái thẻ (thẻ mới và thẻ ôn lại sau khi làm tròn phút/ngày), nếu `interval(k) <= interval(k - 1)` thì ép tối thiểu `interval(k) = interval(k - 1) + 1 ngày` (hoặc `+ 10 phút` nếu cùng trong bước học trong ngày) để luôn thỏa mãn `1 < 2 < 3 < 4`.
- **Cập nhật thẻ đang ôn:** dùng công thức chuẩn FSRS-5 với `w6..w18` (kể cả cập nhật cùng ngày dùng `w17, w18`).

## 5. Vòng đời xóa mềm, khôi phục và xóa cứng

- Khi bản ghi nguồn (`error_logs`, `notes`, `items`) vào Thùng rác (`deleted_at IS NOT NULL`), thẻ tự ẩn khỏi hàng đợi nhưng `review_cards` vẫn giữ nguyên lịch ôn.
- **Hoàn tác** hoặc **Khôi phục** từ Thùng rác: thẻ tiếp tục đúng lịch ôn cũ.
- **Xóa vĩnh viễn** hoặc job nền dọn cứng sau 30 ngày: xóa cứng `review_cards` và `review_logs` tương ứng theo `(source_type, source_id)`.
- Xóa tài khoản (`users`): FK `ON DELETE CASCADE` xóa sạch toàn bộ dữ liệu ôn tập.

## 6. Quy ước giao diện và câu chữ

- **Chưa thêm mục "Ôn tập" lên thanh điều hướng chính** (chờ chốt câu hỏi #5 của SRS FR-20).
- Lối vào gồm: Tổng quan (`"X thẻ cần ôn"` khi `dueCount > 0`), trang Ghi chú (`"Luyện thẻ"` mở `/review?noteId={id}`), và `Ctrl+K` (`"Ôn tập thẻ"`).
- Không dùng các thuật ngữ `"SM-2"`, `"AI Quiz"`, `"10 hành động / 7 ngày"` trên giao diện người dùng.
- Mỗi lượt chấm ghi thêm 1 dòng `activity_logs` (`entity_type = "review_card"`, `action = "review_completed"`, không chứa nội dung thẻ) để tính vào mục tiêu ngày cùng bài xong và bài tập đã nộp.

## 7. Danh sách API

- `#69` — [`GET /api/review/due`](hang-doi.md): lấy hàng đợi thẻ đến hạn / thẻ mới, số liệu ngày và số lỗi thiếu mặt sau.
- `#70` — [`POST /api/review/grade`](cham-the.md): chấm 1 thẻ theo 4 mức FSRS-5 thuần, cập nhật lịch ôn, ghi log và trả số liệu mới.
