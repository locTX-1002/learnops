# Phiếu 4c1b – Giữ nội dung email đã mã hóa khi gửi lại (sửa P1-1, ADR-0008)

Nhánh: `feat/api-signup` (commit tiếp theo của PR #22 của repo cũ; repo hiện tại: PR #2) · Worktree: `F:/learnops-wt/api-signup` · Người làm: agy · Người review: Claude · Trạng thái: Xong (review vòng 2 đã sửa, 21/12/2026)

## 1. Mục tiêu
Lần gửi lại sau khi gửi lần đầu không rõ kết quả phải gửi **đúng nội dung cũ** (cùng link, cùng mã) với cùng `Idempotency-Key`, không dựng mã mới.

## 2. Nguồn bắt buộc đọc
- `docs/adr/0008-giu-noi-dung-email-khi-gui-lai.md` (toàn bộ, đây là quyết định)
- `docs/erd.dbml` bảng `email_outbox`; ADR-0006 mục gửi email
- Code: `Modules/Platform/Email/*` (nhất là `EmailDispatcher.SendAsync`, `RecordFailureAsync`, `CloseDeadEmailsAsync`), `Modules/Platform/Contracts/IEmailComposer.cs`, `Modules/Accounts/Signup/*`, `Program.cs` phần kiểm cấu hình lúc khởi động
- Test: `EmailDispatcherTests.cs`, `SignupTests.cs`, `ApiFactory.cs`
- `AGENTS.md` bảng Nhật ký sửa lỗi

## 3. Phạm vi
**Làm:** cột `content_sealed`, migration, mã hóa/giải mã, đổi luồng gửi, xóa nội dung khi xong, cấu hình `EMAIL_CONTENT_KEY`, test, cập nhật ERD và tài liệu kỹ thuật 04c1.
**Không làm:** đổi khóa có khóa cũ (`_PREVIOUS`); API khác.

## 4. Quyết định kỹ thuật đã chốt
- Đúng như ADR-0008 mục Quyết định. Thêm:
- Lớp `EmailContentSealer` (Platform/Email): `byte[] Seal(Guid outboxId, EmailContent)`, `EmailContent? Unseal(Guid outboxId, byte[])` (trả null khi lỗi xác thực, phiên bản lạ, độ dài sai; không ném). Dùng `System.Security.Cryptography.AesGcm` (không thêm gói). Nội dung tuần tự hóa bằng `System.Text.Json`.
- AAD = `outboxId.ToByteArray()`. Nonce `RandomNumberGenerator.Fill`, mỗi lần seal một nonce mới.
- Khóa đọc từ `EMAIL_CONTENT_KEY` vào `EmailOptions.ContentKey`; `FindError()` báo lỗi khi thiếu, không phải base64, hoặc khác 32 byte. Khóa giữ dạng `byte[]`, không log.
- `SendAsync`:
  - có `content_sealed`: `Unseal`; null → ghi `failed`, `last_error = "content_unreadable"`, xóa `content_sealed`, không gửi, log Warning không kèm nội dung.
  - chưa có: compose → seal → `StillClaimed(...).ExecuteUpdateAsync(SetProperty(ContentSealed, sealed))`; số dòng = 0 → không gửi, return (không tính lỗi).
  - `handedToProvider = true` chỉ đặt **sau** khi ghi xong.
- Xóa `content_sealed` ở: ghi `sent`; `RecordFailureAsync` khi `isLast`; `CloseDeadEmailsAsync` (cả `failed` và `expired`). Các nhánh trả về `queued`/`deferred` giữ nguyên.
- Migration: tên `EmailOutboxContentSealed`, chỉ `AddColumn` nullable (không đổi dữ liệu cũ).
- ERD: thêm cột vào `email_outbox` kèm note theo ADR-0008; sửa note bảng ("không lưu token gốc" → nói rõ ngoại lệ bản mã hóa trong lúc gửi). Tăng phiên bản ERD ở đầu file nếu có ghi phiên bản.
- `ApiFactory`: đặt `EMAIL_CONTENT_KEY` giả 32 byte.

## 5. File được sửa
`Modules/Platform/Email/{EmailContentSealer.cs (mới), EmailDispatcher.cs, EmailOptions.cs, OutboxEmail.cs hoặc nơi khai entity}`, cấu hình EF của `email_outbox`, `Migrations/*` (mới), `Program.cs` (nếu cần đăng ký DI), `tests/**/*`, `docs/erd.dbml`, `docs/ky-thuat/04c1-yeu-cau-dang-ky.md`, `AGENTS.md`, `.env.example` (đã thêm, không sửa thêm).

## 6. Test phải có
| TC | Tình huống | Kết quả mong đợi |
|---|---|---|
| TC-05c (mới, ghi TC05c) | Lần 1: sender ném lỗi **sau khi** nhận (giả lập mơ hồ), API "dừng"; hết hạn nhận, lần 2 gửi | Lần 2 gửi đúng cùng subject/HTML/text (cùng mã 6 số, cùng link) và cùng Idempotency-Key; `signup_requests` của email chỉ có **1** dòng |
| – | Lần 1 sender lỗi thường (`EmailSendException`), lần 2 gửi được | Nội dung lần 2 giống hệt lần 1; sau khi `sent`, `content_sealed` = null |
| – | Hết 3 lượt → `failed` | `content_sealed` = null |
| – | Dòng quá hạn trong lúc chờ thử lại → `expired` | `content_sealed` = null |
| – | Bản mã bị sửa 1 byte (hoặc khóa khác) | `failed`, `last_error = content_unreadable`, sender **không** được gọi, không tạo `signup_requests` mới |
| – | Mất việc giữa compose và ghi (đổi `claimed_until` trước khi ghi) | Sender không được gọi |
| – | `EmailContentSealer`: seal/unseal đúng; AAD khác id → null; phiên bản lạ → null; mảng ngắn hơn 29 byte → null; 2 lần seal cùng nội dung ra bản mã khác nhau | như mô tả |
| – | `EmailOptions.FindError`: thiếu khóa, không phải base64, 31 byte, 33 byte → lỗi; 32 byte → null | như mô tả |
| – | Log khi gửi lại không chứa mã 6 số, link, tiêu đề | `AssertLogsDoNotContain` |

### 6.1 Bảng mốc biên (bắt buộc)
| Quy tắc | Dưới ngưỡng | Đúng ngưỡng | Vượt ngưỡng | Biên thời gian (t−1s, t, t+1s) | Tên test |
|---|---|---|---|---|---|
| Độ dài khóa 32 byte | 31 | 32 | 33 | – | `EmailContentSealerTests.EmailOptions_FindError_bien_do_dai_khoa_31_32_33_byte`, `Sealer_constructor_sai_do_dai_khoa_nem_ArgumentException`, `WebApplicationFactory_EMAIL_CONTENT_KEY_31_byte_khong_khoi_dong_va_khong_lo_gia_tri` |
| Độ dài bản mã tối thiểu 1+12+16 = 29 byte | 28 | 29 (bản mã rỗng hợp lệ nếu nội dung rỗng; không xảy ra) | – | – | `EmailContentSealerTests.Unseal_bien_do_dai_toi_thieu_28_va_29_byte` |
| Lượt gửi tối đa 3 | lần 2 giữ nội dung | lần 3 lỗi → xóa | – | – | `EmailDispatcherTests.Loi_thi_thu_lai_sau_1_va_5_phut_roi_bo`, `Ben_gui_chet_o_lan_thu_3_thi_bo` |
| Hạn nhận việc 2 phút | claimed_until − 1s chưa nhận lại | đúng claimed_until | + 1s nhận lại, dùng nội dung cũ | `claimed_until − 1s`, `== claimed_until`, `claimed_until + 1s` | `EmailDispatcherTests.Claimed_until_bien_tru_1s_dung_moc_va_cong_1s_dung_noi_dung_cu` |
| Hạn `expires_at` | − 1s còn gửi được (nội dung cũ) | đúng hạn → expired, xóa | – | `expires_at − 1s`, `== expires_at` | `EmailDispatcherTests.Expires_at_bien_tru_1s_van_gui_noi_dung_cu_va_dung_moc_thi_expired_xoa_content_sealed` |

## 7. Lệnh kiểm (tất cả phải qua)
```bash
cd apps/api
dotnet build -warnaserror && dotnet format --verify-no-changes && dotnet test
dotnet ef migrations has-pending-model-changes --project src/LearnOps.Api
cd ../.. && PYTHONIOENCODING=utf-8 python scripts/kiem-tai-lieu.py && PYTHONIOENCODING=utf-8 python scripts/doi-chieu-kien-truc.py && PYTHONIOENCODING=utf-8 python scripts/kiem-api.py
```
Thử ngược bắt buộc (ghi kết quả vào báo cáo): (1) bỏ nhánh dùng lại `content_sealed` (luôn compose) → test TC05c phải đỏ; (2) đặt `handedToProvider = true` trước khi ghi → test "mất việc" phải đỏ; (3) bỏ AAD → test AAD phải đỏ.

## 8. Tiêu chí xong
- Đủ test mục 6, bảng 6.1 điền tên test, lệnh mục 7 qua, 3 lần thử ngược đỏ đúng chỗ rồi trả lại.
- Tài liệu `docs/ky-thuat/04c1-yeu-cau-dang-ky.md`: thêm vào mục 2 (luồng), 4 (kỹ thuật AES-GCM: là gì, vì sao, cách khác A/B/C), 6 (dòng lỗi P1-1 đã sửa), 8 (2 câu tự kiểm).
- Dòng P1-1 trong bảng Nhật ký sửa lỗi của `AGENTS.md`.
- Không commit, không push. Câu hỏi ghi mục 9.

## 9. Câu hỏi của agy

## 10. Kết quả review (Claude + agy soát lần hai, 21/12/2026) – agy sửa hết
Kiểm độc lập của Claude: 253/253 test x2, 5 lần thử ngược đỏ. agy soát lần hai (chế độ plan) tìm ra:

1. **P2 – Composer không kiểm còn giữ việc trước khi vô hiệu mã cũ.** Bên A treo quá 2 phút, bên B nhận lại, gửi mã B; A tỉnh dậy, `SignupRequestFactory` vô hiệu mã B. Sửa:
   - `QueuedEmail` mang thêm `ClaimedUntil` (thời điểm nhận việc của lần này).
   - Thêm vào `IEmailOutbox` (Platform/Contracts) hàm `Task<bool> HoldClaimAsync(Guid outboxId, DateTimeOffset claimedUntil, CancellationToken)`: chạy `SELECT 1 FROM email_outbox WHERE id = @id AND status = 'sending' AND claimed_until = @c FOR UPDATE` trên **kết nối/transaction hiện tại** của `LearnOpsDbContext` trong scope.
   - `SignupRequestFactory.CreateAsync`: ngay sau `BeginTransaction`, gọi `HoldClaimAsync`; `false` → rollback, ném `EmailClaimLostException` (Platform/Contracts). Dispatcher bắt riêng exception này: log "mất quyền giữ việc", return, không gọi `RecordFailureAsync`, không gửi.
   - Kiểm lại module boundary test (Accounts chỉ dùng Platform.Contracts).
   - Test: claim bị đổi trước khi composer vào transaction → không tạo `signup_requests`, không vô hiệu mã cũ của dòng trước, sender không gọi. Thử ngược: bỏ lời gọi `HoldClaimAsync` → test đỏ.
2. **P3 – Nhánh giải mã lỗi không kiểm số dòng cập nhật** (`EmailDispatcher.cs`, nhánh `unsealed is null`): `updated == 0` thì log mất quyền giữ việc, chỉ log "đánh dấu lỗi" khi `updated > 0`.
3. **P3 – AAD gồm cả byte phiên bản** (ADR-0008 đã sửa): AAD = `[0x01] + outboxId.ToByteArray()` (17 byte). Chưa có dữ liệu thật nên đổi luôn. Test: sửa byte phiên bản thành `0x02` rồi ép bỏ kiểm phiên bản là không cần; chỉ cần test AAD cũ (chỉ id) không giải mã được bản mới.
4. **P3 – Test lỏng / thiếu biên:**
   - Unseal: JSON hỏng, `null`, `{}` mã hóa bằng khóa thật (dùng hàm test nội bộ hoặc `AesGcm` trực tiếp trong test) → null; lật 1 byte vùng nonce → null.
   - Khởi động `WebApplicationFactory` với `EMAIL_CONTENT_KEY` thiếu / 31 byte → host không khởi động (`OptionsValidationException`); khóa base64 có khoảng trắng đầu/cuối → chạy được.
   - `Loi_thi_thu_lai_sau_1_va_5_phut_roi_bo`: so **byte** `ContentSealed` giữ nguyên giữa lần 1 và lần 2.
   - Mốc `claimed_until − 1s` và `== claimed_until`: assert thêm `Attempts == 1`, `Status == Sending`.
5. **P3 – Tài liệu:** điền cột "Tên test" bảng 6.1 phiếu này; sửa trích dẫn lệch dòng trong `docs/ky-thuat/04c1-yeu-cau-dang-ky.md` bằng `python ../test-tooling/scripts/kiem-trich-dan.py --sua docs/ky-thuat/04c1-yeu-cau-dang-ky.md` (chạy từ gốc repo), chỗ báo "đã bị sửa, đọc lại" thì sửa tay; trích dẫn `EmailContentSealer.cs` kèm số dòng. Thêm mục 6 tài liệu: lỗi P2 claim trong composer. Thêm dòng nhật ký `AGENTS.md`.
6. **P3 – Xóa mảng khóa tạm** trong `PlatformSetup.cs`: lấy `keyBytes`, tạo sealer, `CryptographicOperations.ZeroMemory(keyBytes)` trong `finally`.

File được sửa thêm: `Modules/Platform/Contracts/{IEmailComposer.cs, IEmailOutbox.cs, EmailClaimLostException.cs (mới)}`, `Modules/Platform/Email/EmailOutbox.cs`, `Modules/Accounts/Signup/SignupRequestFactory.cs`.
Lệnh kiểm như mục 7, test 2 lần liền, chạy lại kiem-trich-dan.py phải 0 lỗi.

