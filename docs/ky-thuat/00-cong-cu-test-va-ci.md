# 00 – Công cụ kiểm chất lượng test và CI

PR: chore/test-tooling · Đọc trước: [bản đồ học](README.md)

## 0. Tóm tắt trong 3 dòng
Test xanh chưa chứng minh test tốt. PR này thêm 4 công cụ độc lập để chứng minh: độ bao phủ (code nào chưa chạy), Stryker (test có bắt được lỗi cài vào không), `kiem-tc.py` (yêu cầu nào chưa có test), gitleaks (có lộ bí mật không). Điều quan trọng nhất: mỗi công cụ mù một chỗ, nên phải dùng cùng nhau.

## 1. Vì sao cần (bài toán)
Ở phiếu 4c1, agy viết 216 test, tất cả xanh. Lượt soát độc lập vẫn tìm ra hơn 15 mốc biên thiếu và 2 lỗi P1. Ở 4b, file `LoginLockoutService.cs` có **100% dòng và 100% nhánh** được chạy, vậy mà Stryker vẫn tìm ra một biên chưa có test: đổi `lockedUntil > now` thành `lockedUntil >= now` mà không test nào đỏ. Nghĩa là chưa ai kiểm "đúng giây hết khóa thì được đăng nhập chưa".

Repo chuẩn bị public, nên một khóa bí mật lọt vào commit là lộ cho cả thế giới.

## 2. Luồng một PR sau thay đổi này
```mermaid
sequenceDiagram
  autonumber
  participant D as Dev/agy
  participant G as GitHub
  participant A as ci-api
  participant T as ci-docs
  participant S as secret-scan
  D->>G: Mở PR
  par
    G->>A: format, build, migration, test + độ bao phủ, quét gói lỗi
    A-->>G: Tóm tắt dòng/nhánh chưa chạy + file báo cáo
  and
    G->>T: kiểm tài liệu, ERD, spec API, kiem-tc.py
  and
    G->>S: gitleaks quét các commit của PR
  end
  Note over D: Ở máy: Stryker trên file nghiệp vụ chính của phiếu (vài phút một file)
```

| Bước | Công cụ | Làm gì | Ở đâu | Hỏng thì sao |
|---|---|---|---|---|
| 1 | Độ bao phủ | Đếm dòng và nhánh được test chạy qua | `.github/workflows/ci-api.yml` bước "Test + độ bao phủ" | Chỉ là con số, không làm CI đỏ |
| 2 | `tom-tat-bao-phu.py` | In file thấp nhất trước, kèm số dòng chưa chạy | `scripts/tom-tat-bao-phu.py` | Thiếu báo cáo thì bỏ qua, không đỏ |
| 3 | `kiem-tc.py` | Test ghi mã TC phải có trong `docs/test-cases-dot-1.md` | `scripts/kiem-tc.py`, bước trong `ci-docs.yml` | CI đỏ, in tên test và mã sai |
| 4 | gitleaks | Quét bí mật trong commit mới | `.github/workflows/secret-scan.yml`, `.gitleaks.toml` | CI đỏ, giá trị bị che (`--redact`) |
| 5 | Stryker | Cài lỗi vào code, xem test có đỏ không | `apps/api/stryker-config.json`, chạy tay | Mutant còn sống = biên chưa test |

## 3. Code đã viết gì
| File | Vai trò |
|---|---|
| `apps/api/dotnet-tools.json` | Ghim `dotnet-stryker` 5.2.0 và `dotnet-reportgenerator-globaltool` 5.6.3 |
| `apps/api/Directory.Packages.props`, `LearnOps.Api.Tests.csproj` | Thêm `Microsoft.Testing.Extensions.CodeCoverage` 18.12.0 (của Microsoft) |
| `apps/api/stryker-config.json` | Cấu hình Stryker chế độ solution, chạy test qua MTP |
| `scripts/kiem-tc.py` | Đối chiếu tên test ↔ mã TC; hiểu `TC59a` là mục "a)" của TC-59 |
| `scripts/tom-tat-bao-phu.py` | Đọc file Cobertura, in % và dòng chưa chạy |
| `.gitleaks.toml` | Luật mặc định của gitleaks + bỏ qua giá trị giả trong test |
| `.github/workflows/*.yml` | Ghim action theo SHA, thêm độ bao phủ, `kiem-tc.py`, job gitleaks |
| `docs/quy-trinh/mau-phieu-viec.md`, `giao-viec-agy.md` | Bảng mốc biên bắt buộc, lệnh độ bao phủ và Stryker trong phiếu |

## 4. Các kỹ thuật dùng

### 4.1 Độ bao phủ dòng và nhánh
- **Là gì:** khi chạy test, công cụ đánh dấu dòng nào đã chạy. "Nhánh" là mỗi hướng đi của `if`, `&&`, `?:`: một `if` có 2 nhánh, phải có test đi cả hai.
- **Vì sao cần:** chỉ ra ngay code chưa từng được test chạm tới (ví dụ `TurnstileVerifier.cs` dòng 98–99 chưa chạy).
- **Cách khác:**

  | Cách | Ưu | Nhược | Vì sao không chọn |
  |---|---|---|---|
  | coverlet | Phổ biến, nhiều định dạng | Thêm gói bên thứ ba | Gói của Microsoft chạy thẳng với MTP đang dùng |
  | Dịch vụ Codecov/Coveralls | Biểu đồ đẹp, bình luận vào PR | Gửi mã nguồn và số liệu ra ngoài, cần token | Chưa cần; file báo cáo + tóm tắt là đủ |
  | Ép ngưỡng % (vd 80%) làm CI đỏ | Dễ đo | Dẫn tới viết test cho đủ số, không bắt lỗi | Con số chỉ là tín hiệu |
- **Có tối ưu hơn được không:** khi đông người, bật bình luận độ bao phủ vào PR chỉ cho file đã đổi.

### 4.2 Mutation testing bằng Stryker.NET
- **Là gì:** Stryker tự sửa code từng chỗ nhỏ (đổi `>` thành `>=`, `&&` thành `||`, xóa một khối), mỗi bản sửa gọi là một "mutant", rồi chạy test. Test đỏ là "giết" được mutant (tốt). Test vẫn xanh thì mutant "sống": chỗ đó sai mà không ai biết.
- **Vì sao cần:** là công cụ duy nhất trả lời câu "test có thật sự kiểm không". Độ bao phủ chỉ biết dòng đã chạy, không biết có assert hay không.
- **Đánh đổi:** chậm. Một file mất 6 phút 35 giây (186 test với Postgres thật), cả project mất hàng giờ. Vì vậy chỉ chạy trên file nghiệp vụ chính của từng phiếu, không chạy mỗi PR.
- **Giới hạn:** không đổi được logic nằm trong chuỗi SQL (ví dụ câu UPSERT khóa đăng nhập), phần đó vẫn phải thử ngược bằng tay.
- **Cách khác:** thử ngược bằng tay (đang làm: chính xác nhưng tốn công, dễ bỏ sót); không có công cụ mutation nào khác cho .NET được duy trì tốt bằng Stryker.

### 4.3 Đối chiếu yêu cầu ↔ test (`kiem-tc.py`)
- **Là gì:** ma trận truy vết. Mỗi test ghi mã TC ở đầu tên (`TC108_...`). Script đọc tài liệu test case và báo test nào ghi mã không có, TC nào chưa có test.
- **Vì sao cần:** độ bao phủ và Stryker đều không thấy yêu cầu bị quên hẳn, vì chưa có code thì không có gì để đo. Lần chạy đầu, script bắt được 9 tên test ghi mã con mà tài liệu chưa có dạng đó.
- **Cách khác:** công cụ quản lý test (TestRail, Xray) mạnh nhưng tốn tiền và tách khỏi repo.

### 4.4 Quét bí mật bằng gitleaks
- **Là gì:** dò chuỗi trông như khóa, token, mật khẩu trong commit.
- **Vì sao tự tải binary thay vì dùng action:** action bên thứ ba có thể bị chiếm quyền. Tải bản phát hành chính chủ rồi kiểm SHA-256 với file checksum của chính dự án đó thì đổi bản giả sẽ bị phát hiện.
- **`.gitleaks.toml`:** đã soát tay 8 chỗ gitleaks báo trong lịch sử, đều là giá trị giả (khóa test `0123456789abcdef...`, token mẫu cắt ngắn). Chỉ bỏ qua đúng từng giá trị đó (regex khớp nguyên giá trị), không bỏ qua cả thư mục; thử ngược: cài khóa `sk_live_...` vào một file trong `apps/api/tests` thì gitleaks báo.
- **Cách khác:** GitHub secret scanning bật sẵn khi repo public (bổ sung, không thay thế, vì nó chạy sau khi đã đẩy lên).

### 4.5 Ghim action theo SHA commit
- **Là gì:** `uses: actions/checkout@3d3c42e...  # v7.0.1` thay vì `@v7`. Tag có thể bị dời sang code khác, SHA thì không.
- **Vì sao:** chống tấn công chuỗi cung ứng (đã xảy ra với tj-actions/changed-files năm 2025). Dependabot vẫn tự mở PR cập nhật SHA và sửa comment phiên bản.

## 5. Các công cụ kết hợp với nhau thế nào
| Công cụ | Thấy | Mù |
|---|---|---|
| Độ bao phủ | Code chưa chạy | Code chạy mà không assert |
| Stryker | Assert lỏng, thiếu biên | Logic trong SQL, yêu cầu chưa có code |
| `kiem-tc.py` | Yêu cầu chưa có test | Test có nhưng yếu |
| gitleaks | Bí mật trong commit | Bí mật đã nằm ở nơi khác (log, ảnh) |
| Người/agy soát | Lỗi thiết kế | Không thay chạy thật |

## 6. Lỗi đã gặp và đã sửa trong lúc làm
| Lỗi | Vì sao | Phát hiện | Sửa | Giữ cho không tái phát |
|---|---|---|---|---|
| Stryker báo "Given path does not exist" | Đoán sai tên file solution | Chạy thật | Dùng `LearnOps.slnx` | Lệnh đã chạy thật ghi trong skill `test-tu-dong` |
| Stryker báo "Test projects cannot be specified when running Stryker in solution context" | Có file `.slnx` thì Stryker chạy chế độ solution | Chạy thật | Bỏ `test-projects`, khai `solution` + `project` | Như trên |
| Allowlist gitleaks bỏ qua cả `apps/api/tests/**/*.cs` | Lúc đầu chọn cách nhanh cho 8 giá trị giả | agy soát độc lập 22/12/2026 | Thay bằng regex đúng từng giá trị giả; quét lại mọi nhánh; cài khóa giả trông như thật vào thư mục test thì bị bắt | Allowlist chỉ theo giá trị, mỗi giá trị mới phải soát tay |
| `kiem-tc.py` báo 9 lỗi oan | Tài liệu ghi TC-59 với mục a) b) c), test ghi `TC59a` | Chạy trên code thật | Hiểu chữ cái là mục con khi dòng TC có "a)" | Thử ngược bằng mã giả TC999 vẫn bị bắt |
| Biên `locked_until == now` chưa có test | Test chỉ kiểm trước và sau mốc | Stryker (mutant còn sống ở `LoginLockoutService.cs` dòng 43) | Thêm test ở PR #21 | Bảng mốc biên bắt buộc cột "Biên thời gian (t−1s, t, t+1s)" |

## 7. Câu hỏi tự kiểm
1. File có 100% độ bao phủ nhánh thì có thể còn lỗi không? Cho ví dụ từ dự án.
   <details><summary>Đáp án</summary>Có. `LoginLockoutService.cs` 100% nhánh nhưng đổi `>` thành `>=` vẫn xanh vì không test nào đặt đồng hồ đúng bằng `locked_until`.</details>
2. Vì sao không chạy Stryker cho cả project ở mỗi PR?
   <details><summary>Đáp án</summary>Mỗi mutant chạy lại test với Postgres thật; một file đã mất khoảng 6,5 phút. Chạy trên file của phiếu là đủ và vừa thời gian.</details>
3. Mutant "sống" nhưng không phải lỗi thì xử lý sao?
   <details><summary>Đáp án</summary>Có thể là mutant tương đương (đổi mà hành vi không đổi). Ghi lý do vào báo cáo phiếu, không viết test giả để giết nó.</details>
4. Vì sao tự tải gitleaks và kiểm checksum thay vì dùng action có sẵn?
   <details><summary>Đáp án</summary>Bớt phụ thuộc bên thứ ba; checksum bảo đảm đúng bản phát hành chính chủ.</details>
5. (Phỏng vấn) Nhóm 10 người, nên ép ngưỡng độ bao phủ 80% không?
   <details><summary>Đáp án</summary>Ép ngưỡng dễ sinh test cho đủ số. Tốt hơn: báo độ bao phủ của phần code đổi trong PR, cộng mutation testing theo lịch cho module quan trọng, và review xem dòng chưa chạy có rủi ro không.</details>

## 8. Tài liệu tham khảo
- Stryker.NET: https://stryker-mutator.io/docs/stryker-net/configuration/
- Độ bao phủ với Microsoft.Testing.Platform: https://learn.microsoft.com/dotnet/core/testing/microsoft-testing-platform-extensions-code-coverage
- gitleaks: https://github.com/gitleaks/gitleaks
- Ghim action theo SHA: https://docs.github.com/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
