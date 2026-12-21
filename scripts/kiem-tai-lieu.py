"""Kiểm truy vết test case và trạng thái tài liệu (bổ sung cho doi-chieu-kien-truc.py).

Mỗi phép kiểm ở đây sinh ra từ một lỗi người review bắt được sau khi script cũ báo sạch (vòng 19, 21/12/2026):
- TC nhắc trong SRS/STRIDE/API mà file test case không có, hoặc TC có mà ma trận SRS không trỏ tới.
- Đầu file ghi "Đã duyệt" với ngày duyệt sớm hơn ngày ra bản (c4.md 0.4).
- README ghi phiên bản khác đầu file.

Chạy: python scripts/kiem-tai-lieu.py (từ gốc repo). Thoát 1 nếu có lỗi.
"""

import re
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TC_FILE = ROOT / "docs" / "test-cases-dot-1.md"
SRS = ROOT / "docs" / "srs.md"
README = ROOT / "README.md"

errors: list[str] = []


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def tc_base(tc: str) -> str:
    """TC-03a -> TC-03."""
    return re.match(r"TC-\d+", tc).group()


def tc_num(tc: str) -> int:
    return int(re.search(r"\d+", tc).group())


def later_phase_frs(srs: str) -> set[str]:
    """FR mà dòng Ưu tiên không có Đợt 1: test case của nó chưa viết trong file đợt 1."""
    result = set()
    for match in re.finditer(r"^### (FR-\d+)[^\n]*\n(.*?)(?=^### |\Z)", srs, re.M | re.S):
        priorities = " ".join(re.findall(r"\*\*Ưu tiên:\*\*[^\n]*", match.group(2)))
        if priorities and "Đợt 1" not in priorities:
            result.add(match.group(1))
    return result


def matrix_rows(srs: str) -> dict[str, set[str]]:
    """Mọi hàng bảng trong mục "Ma trận truy vết": cột đầu -> các TC trong hàng."""
    section = re.search(r"^## \d+\. Ma trận truy vết\n(.*?)(?=^## )", srs, re.M | re.S)
    if not section:
        errors.append("srs.md: không tìm thấy mục Ma trận truy vết")
        return {}
    rows = {}
    for line in section.group(1).splitlines():
        cells = [c.strip() for c in line.split("|")]
        if len(cells) > 3 and "TC-" in line:
            rows.setdefault(cells[1], set()).update(re.findall(r"TC-\d+[a-z]?", line))
    return rows


def check_test_cases() -> None:
    srs, tcs = read(SRS), read(TC_FILE)
    defined_rows = re.findall(r"^\| (TC-\d+[a-z]?) \|([^\n]*)", tcs, re.M)
    defined = [tc for tc, _ in defined_rows]
    for tc in sorted({tc for tc in defined if defined.count(tc) > 1}):
        errors.append(f"{TC_FILE.name}: {tc} định nghĩa nhiều lần")

    retired = {tc_base(tc) for tc, rest in defined_rows if "Bỏ ở vòng" in rest}
    defined_base = {tc_base(tc) for tc in defined}

    scope_line = next((l for l in tcs.splitlines() if "Bỏ phần đợt 2" in l), "")
    skipped = {tc_base(tc) for tc in re.findall(r"TC-\d+", scope_line.split("Bỏ phần đợt 2", 1)[-1])}

    rows = matrix_rows(srs)
    later = later_phase_frs(srs)
    allowed_missing = set(skipped)
    for key, row_tcs in rows.items():
        if key in later:
            allowed_missing |= {tc_base(tc) for tc in row_tcs}

    in_matrix = {tc_base(tc) for row_tcs in rows.values() for tc in row_tcs}
    for tc in sorted(in_matrix - defined_base - allowed_missing, key=tc_num):
        errors.append(f"srs.md ma trận: {tc} không có trong {TC_FILE.name} (và không thuộc FR đợt sau)")
    for tc in sorted(defined_base - in_matrix - retired, key=tc_num):
        errors.append(f"{TC_FILE.name}: {tc} không có trong ma trận truy vết của srs.md")

    others = [ROOT / "docs" / "bao-mat" / "stride-dang-nhap.md", ROOT / "docs" / "lo-trinh-mau.md", ROOT / "docs" / "kien-truc" / "c4.md"]
    others += sorted((ROOT / "docs" / "adr").glob("*.md"))
    others += sorted((ROOT / "docs" / "api").rglob("*.md")) + sorted((ROOT / "docs" / "so-do").glob("*.md"))
    # TC có hậu tố (TC-03a) phải khớp đúng mã; TC đã bỏ không được nhắc lại ở tài liệu khác.
    defined_full = set(defined)
    def is_known(tc: str) -> bool:
        base = tc_base(tc)
        if base in retired:
            return False
        if base in allowed_missing:
            return True
        return tc in defined_full if tc != base else base in defined_base

    for path in others:
        for tc in sorted({t for t in re.findall(r"TC-\d+[a-z]?", read(path)) if not is_known(t)}, key=tc_num):
            errors.append(f"{path.relative_to(ROOT).as_posix()}: nhắc {tc} nhưng không có test case này (hoặc đã bỏ)")


def parse_date(text: str) -> datetime:
    return datetime.strptime(text, "%d/%m/%Y")


def current_version(head: str) -> str | None:
    match = re.search(r"(?:Phiên bản: |^[Bb]ản |^// [^\n]*?[Bb]ản )v?(\d+\.\d+)", head, re.M)
    return match.group(1) if match else None


def check_status_dates() -> None:
    """Bản hiện tại được ghi là đã duyệt thì ngày duyệt không được sớm hơn ngày ra bản.

    Nhận cả "**Đã duyệt** (Lộc, ngày)" (hiểu là bản hiện tại), "**v1.12 Đã duyệt** (Lộc, ngày)"
    và "0.3 **đã duyệt** (Lộc, ngày)". Câu duyệt của bản cũ thì bỏ qua.
    Cố ý chặt: chỉ đọc 6 dòng đầu (dòng trạng thái của mọi tài liệu) và bắt buộc "Lộc, " để
    câu duyệt luôn ghi người duyệt. Câu như "riêng vòng 19 đã duyệt" là duyệt một vòng, không
    phải duyệt bản, nên không tính. Soát 21/12/2026: không câu duyệt bản nào nằm ngoài mẫu này.
    """
    approval = re.compile(
        r"(?:\*\*v?(?P<v1>\d+\.\d+) [Đđ]ã duyệt\*\*|(?P<v2>\d+\.\d+) \*\*[Đđ]ã duyệt\*\*|\*\*[Đđ]ã duyệt\*\*)"
        r" \(Lộc, (?P<date>\d{2}/\d{2}/\d{4})"
    )
    for path in sorted((ROOT / "docs").rglob("*.md")):
        head = "\n".join(read(path).splitlines()[:6])
        version_date = re.search(r"(?:Ngày: |^Bản [\d.]+ · )(\d{2}/\d{2}/\d{4})", head, re.M)
        current = current_version(head)
        if not version_date:
            continue
        for match in approval.finditer(head):
            approved_version = match.group("v1") or match.group("v2") or current
            if approved_version != current:
                continue
            if parse_date(match.group("date")) < parse_date(version_date.group(1)):
                errors.append(
                    f"{path.relative_to(ROOT).as_posix()}: ghi bản {current} đã duyệt ngày {match.group('date')} "
                    f"nhưng bản này ra ngày {version_date.group(1)}"
                )


def check_readme_versions() -> None:
    """Phiên bản cao nhất ghi ở cột trạng thái của README phải là bản hiện tại ở đầu file tài liệu."""
    for line in read(README).splitlines():
        link = re.match(r"\| \[[^\]]+\]\((docs/[^)#]+\.(?:md|dbml))\)", line)
        if not link:
            continue
        path = ROOT / link.group(1)
        versions = re.findall(r"\bv?(\d+\.\d+)\b", line.split("|")[2])
        if not versions or not path.exists():
            continue
        head = "\n".join(read(path).splitlines()[:6])
        newest = max(versions, key=lambda v: tuple(int(x) for x in v.split(".")))
        current = current_version(head)
        if current is None:
            if not re.search(rf"(?<![\d.]){re.escape(newest)}(?![\d])", head):
                errors.append(f"README.md: {link.group(1)} ghi bản {newest}, đầu file không có bản này")
        elif newest != current:
            errors.append(f"README.md: {link.group(1)} ghi bản {newest}, đầu file đang là bản {current}")


def main() -> int:
    check_test_cases()
    check_status_dates()
    check_readme_versions()
    for error in errors:
        print(f"LỖI: {error}")
    print(f"Kết quả kiểm tài liệu: {len(errors)} lỗi")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
