"""Đối chiếu test case đã duyệt (docs/test-cases-dot-1.md) với test tự động trong apps/api/tests.

- Lỗi (exit 1): test ghi mã TC không có trong tài liệu, hoặc ghi mã TC đã bỏ.
- Báo cáo: TC nào đã có test, TC nào chưa (chưa có không phải lỗi, vì nhiều chức năng chưa code).

Cách gắn test với TC: đặt mã ở đầu tên test, ví dụ `TC108_...`, `TC05c_TC79_...`, `TC133_a_b_c_d_...`
(viết tắt cho TC-133a..d). Chạy: python scripts/kiem-tc.py [--chua-co] [--fr FR-01]
"""
import argparse
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parents[1]
doc = root / 'docs/test-cases-dot-1.md'
tests_dir = root / 'apps/api/tests'

ap = argparse.ArgumentParser()
ap.add_argument('--chua-co', action='store_true', help='in danh sách TC chưa có test')
ap.add_argument('--fr', help='chỉ in nhóm có tiêu đề chứa chuỗi này, vd FR-01')
args = ap.parse_args()


def norm(num, suffix=''):
    return f'TC-{int(num):02d}{suffix}'


# 1. Đọc tài liệu: mã, loại, nhóm, đã bỏ hay chưa.
cases, section = {}, ''
for line in doc.read_text(encoding='utf-8').splitlines():
    if line.startswith('## '):
        section = line[3:].strip()
        continue
    m = re.match(r'^\|\s*TC-(\d+)([a-z]?)\s*\|\s*([^|]*)\|(.*)$', line)
    if m:
        tc = norm(m.group(1), m.group(2))
        removed = m.group(3).strip() in ('–', '-') and 'Bỏ' in m.group(4)
        cases[tc] = {'kind': m.group(3).strip(), 'section': section, 'removed': removed, 'tests': [],
                     'items': set(re.findall(r'(?:^|[\s|(])([a-h])\)', m.group(4)))}

# 2. Quét tên test: mã TC đứng đầu tên phương thức hoặc nối nhau bằng dấu _.
issues = []
name_re = re.compile(r'public\s+(?:async\s+)?(?:Task|void)\s+(TC\w+)\s*\(')
for f in sorted(tests_dir.rglob('*.cs')):
    if any(p in ('bin', 'obj') for p in f.parts):
        continue
    rel = f.relative_to(root).as_posix()
    for lineno, line in enumerate(f.read_text(encoding='utf-8').splitlines(), 1):
        m = name_re.search(line)
        if not m:
            continue
        name = m.group(1)
        found = []
        for t in re.finditer(r'TC(\d+)([a-z]?)((?:_[a-z](?=_|$))*)', name):
            num, suf, extra = t.group(1), t.group(2), t.group(3)
            found.append(norm(num, suf))
            found += [norm(num, x) for x in extra.split('_') if x]
        for tc in found:
            # TC-133 viết chung cho TC-133a..: chấp nhận khi tài liệu chỉ có bản có hậu tố.
            targets = [tc] if tc in cases else [k for k in cases if k.startswith(tc) and k[len(tc):].isalpha()]
            # TC59a: tài liệu có TC-59 với mục "a)" trong cùng dòng thì là mục con hợp lệ.
            base, sub = tc.rstrip('abcdefgh'), tc[len(tc.rstrip('abcdefgh')):]
            if not targets and sub and base in cases and sub in cases[base]['items']:
                targets = [base]
            if not targets:
                issues.append(f'{rel}:{lineno}: test {name} ghi {tc} nhưng tài liệu không có mã này')
            for k in targets:
                if cases[k]['removed']:
                    issues.append(f'{rel}:{lineno}: test {name} ghi {k}, mã này đã bỏ trong tài liệu')
                cases[k]['tests'].append(f'{rel}:{lineno}')

# 3. Báo cáo theo nhóm.
live = {k: v for k, v in cases.items() if not v['removed']}
covered = [k for k, v in live.items() if v['tests']]
print(f'Test case còn hiệu lực: {len(live)} · đã có test tự động: {len(covered)} '
      f'({len(covered) * 100 // max(len(live), 1)}%)')
by_section = {}
for k, v in live.items():
    by_section.setdefault(v['section'], []).append(k)
for sec, tcs in by_section.items():
    if args.fr and args.fr not in sec:
        continue
    done = [t for t in tcs if live[t]['tests']]
    print(f'- {sec}: {len(done)}/{len(tcs)}')
    if args.chua_co:
        missing = [f"{t} ({live[t]['kind']})" for t in tcs if not live[t]['tests']]
        if missing:
            print('    chưa có: ' + ', '.join(missing))

for i in issues:
    print('LỖI ' + i)
print(f'Kết quả đối chiếu test case: {len(issues)} lỗi')
sys.exit(1 if issues else 0)
