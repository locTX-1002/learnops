"""In nhật ký sửa lỗi thành một bảng để đọc trước khi code.

Mỗi lỗi là một file trong docs/quy-trinh/nhat-ky-sua-loi/ (tên YYYY-MM-DD-<phiếu>-<số>.md),
nên hai PR thêm lỗi cùng lúc không bao giờ conflict như bảng chung trong AGENTS.md trước đây.

Chạy: python scripts/nhat-ky-sua-loi.py            # bảng đầy đủ
      python scripts/nhat-ky-sua-loi.py --phong    # chỉ cột Cách phòng (đọc nhanh trước khi code)
Thoát 1 nếu có file sai tên hoặc thiếu trường.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIR = ROOT / "docs" / "quy-trinh" / "nhat-ky-sua-loi"
FIELDS = ["Ngày", "Phiếu", "Nguyên nhân", "Cách sửa", "Cách phòng"]
NAME = re.compile(r"^\d{4}-\d{2}-\d{2}-[a-z0-9-]+-\d{2}\.md$")


def doc(path: Path) -> dict[str, str]:
    text = path.read_text(encoding="utf-8")
    title = re.search(r"^# (.+)$", text, re.M)
    data = {"Lỗi": title.group(1).strip() if title else ""}
    for m in re.finditer(r"^\| (Ngày|Phiếu|Nguyên nhân|Cách sửa|Cách phòng) \| (.*) \|$", text, re.M):
        data[m.group(1)] = m.group(2).strip()
    return data


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    loi, rows = [], []
    for p in sorted(DIR.glob("*.md")):
        if p.name == "README.md":
            continue
        d = doc(p)
        thieu = [f for f in ["Lỗi", *FIELDS] if not d.get(f)]
        if not NAME.match(p.name):
            loi.append(f"{p.name}: tên phải dạng YYYY-MM-DD-<phiếu>-<số>.md")
        if thieu:
            loi.append(f"{p.name}: thiếu {', '.join(thieu)}")
        rows.append(d)
    if "--phong" in sys.argv:
        for d in rows:
            print(f"- [{d.get('Phiếu', '?')}] {d.get('Cách phòng', '')}")
    else:
        print("| Ngày | Phiếu | Lỗi | Nguyên nhân | Cách sửa | Cách phòng |")
        print("|---|---|---|---|---|---|")
        for d in rows:
            print("| " + " | ".join(d.get(k, "") for k in ["Ngày", "Phiếu", "Lỗi", "Nguyên nhân", "Cách sửa", "Cách phòng"]) + " |")
    for x in loi:
        print("LỖI:", x, file=sys.stderr)
    print(f"Kết quả nhật ký sửa lỗi: {len(rows)} lỗi đã ghi, {len(loi)} vấn đề định dạng", file=sys.stderr)
    return 1 if loi else 0


if __name__ == "__main__":
    sys.exit(main())
