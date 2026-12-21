"""Tóm tắt báo cáo độ bao phủ dạng Cobertura (.NET, Python coverage.py, Jest/Vitest, JaCoCo đều xuất được).

In theo từng file: % dòng, % nhánh, và các khoảng dòng chưa chạy, để biết NHÁNH nào chưa có test
(con số % chỉ là tín hiệu, không phải mục tiêu).

Chạy:
  python tom-tat-bao-phu.py <cobertura.xml ...> [--chi <mẫu>] [--git <ref>] [--min-dong N] [--min-nhanh N]
    --chi src/Modules/Signup     chỉ in file có đường dẫn chứa chuỗi này (lặp được)
    --git origin/main            chỉ in file đã đổi so với ref (git diff --name-only)
    --min-dong / --min-nhanh     thoát 1 nếu một file được in có % thấp hơn ngưỡng
Nhiều file xml (mỗi project test một file) được gộp: một dòng tính là đã chạy nếu chạy ở bất kỳ file nào.
"""
import argparse
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument('reports', nargs='+')
ap.add_argument('--chi', action='append', default=[])
ap.add_argument('--git')
ap.add_argument('--min-dong', type=float)
ap.add_argument('--min-nhanh', type=float)
args = ap.parse_args()

# file -> dòng -> số lần chạy ; file -> dòng -> (nhánh đã chạy, tổng nhánh)
hits = defaultdict(dict)
branches = defaultdict(dict)
for rep in args.reports:
    p = Path(rep)
    if not p.exists():
        sys.exit(f'Không thấy báo cáo {rep}. Đã chạy test với tùy chọn xuất cobertura chưa?')
    root = ET.parse(p).getroot()
    sources = [s.text or '' for s in root.iter('source')]
    for cls in root.iter('class'):
        name = cls.get('filename', '').replace('\\', '/')
        for src in sources:
            src = src.replace('\\', '/').rstrip('/') + '/'
            if name.startswith(src):
                name = name[len(src):]
        for line in cls.iter('line'):
            no = int(line.get('number'))
            hits[name][no] = max(hits[name].get(no, 0), int(line.get('hits', '0')))
            cond = line.get('condition-coverage')  # dạng "50% (1/2)"
            if line.get('branch') == 'True' and cond and '(' in cond:
                done, total = cond.split('(')[1].rstrip(')').split('/')
                old = branches[name].get(no, (0, int(total)))
                branches[name][no] = (max(old[0], int(done)), int(total))

changed = None
if args.git:
    out = subprocess.run(['git', 'diff', '--name-only', args.git], capture_output=True, text=True, check=False)
    if out.returncode != 0:
        sys.exit(f'git diff lỗi: {out.stderr.strip()}')
    changed = [c.strip() for c in out.stdout.splitlines() if c.strip()]


def wanted(name):
    if args.chi and not any(c in name for c in args.chi):
        return False
    if changed is not None and not any(name.endswith(c) or c.endswith(name) for c in changed):
        return False
    return True


def ranges(nums):
    nums, out, start = sorted(nums), [], None
    for i, n in enumerate(nums):
        if start is None:
            start = n
        if i + 1 == len(nums) or nums[i + 1] != n + 1:
            out.append(f'{start}' if start == n else f'{start}-{n}')
            start = None
    return out


fail, rows = False, []
for name in sorted(hits):
    if not wanted(name):
        continue
    lines = hits[name]
    covered = sum(1 for h in lines.values() if h > 0)
    br = branches.get(name, {})
    bdone, btotal = sum(d for d, _ in br.values()), sum(t for _, t in br.values())
    lp = covered * 100 / len(lines) if lines else 100.0
    bp = bdone * 100 / btotal if btotal else 100.0
    missed = ranges([n for n, h in lines.items() if h == 0])
    partial = [f'{n}({d}/{t})' for n, (d, t) in sorted(br.items()) if d < t]
    rows.append((name, lp, bp, missed, partial))
    if (args.min_dong is not None and lp < args.min_dong) or (args.min_nhanh is not None and bp < args.min_nhanh):
        fail = True

if not rows:
    print('Không có file nào khớp bộ lọc.')
for name, lp, bp, missed, partial in sorted(rows, key=lambda r: (r[2], r[1])):
    print(f'{lp:5.1f}% dòng  {bp:5.1f}% nhánh  {name}')
    if missed:
        print(f'        dòng chưa chạy: {", ".join(missed[:15])}{" ..." if len(missed) > 15 else ""}')
    if partial:
        print(f'        nhánh chạy thiếu (dòng(đã/tổng)): {", ".join(partial[:15])}{" ..." if len(partial) > 15 else ""}')
total_lines = sum(len(hits[r[0]]) for r in rows)
total_cov = sum(sum(1 for h in hits[r[0]].values() if h > 0) for r in rows)
print(f'Tổng: {total_cov}/{total_lines} dòng ({total_cov * 100 / max(total_lines, 1):.1f}%) trên {len(rows)} file')
sys.exit(1 if fail else 0)
