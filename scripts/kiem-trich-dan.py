"""Kiểm trích dẫn `file:dòng` trong tài liệu còn chỉ đúng code không.

Cách làm: với mỗi trích dẫn, lấy commit gần nhất đã sửa dòng đó trong tài liệu (git blame), lấy nội dung
file code ở commit ấy, so với file hiện tại (cả thay đổi chưa commit). Dòng bị dời thì báo số dòng mới;
dòng bị sửa hay xóa thì báo cần đọc lại. Dòng tài liệu chưa commit thì chỉ kiểm số dòng nằm trong file.

Dùng: python scripts/kiem-trich-dan.py docs/ky-thuat/04c1-yeu-cau-dang-ky.md [tài liệu khác ...]
Không đưa tên tài liệu thì kiểm mọi file docs/ky-thuat/*.md.
Thêm --sua: tự ghi số dòng mới cho các trích dẫn chỉ bị dời (code không đổi); chỗ code đã sửa vẫn phải đọc lại.
--sua bỏ qua cả dòng tài liệu còn lỗi khác (đọc lại, không tìm thấy, ngoài phạm vi): ghi lại dòng đó làm nó
thành "chưa commit", lần chạy sau mất mốc blame và cảnh báo đọc lại biến mất.
"""
import difflib
import pathlib
import re
import subprocess
import sys

root = pathlib.Path(subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True,
                                   check=True).stdout.strip())
SRC = [root / 'apps/api/src/LearnOps.Api', root / 'apps/api', root]
cite_re = re.compile(r'`((?:[\w.-]+/)*[\w.-]+\.(?:cs|py|ts|tsx|sql|json|yml|dbml)):(\d+)(?:-(\d+))?`')
cont_re = re.compile(r',\s*`(\d+)(?:-(\d+))?`')


def git(*args):
    r = subprocess.run(['git', *args], cwd=root, capture_output=True, text=True, encoding='utf-8')
    return r.stdout if r.returncode == 0 else None


def find_file(name):
    for base in SRC:
        if (base / name).is_file():
            return base / name
    hits = [p for p in root.rglob(pathlib.Path(name).name)
            if not {'bin', 'obj', 'node_modules', '.git'} & set(p.parts) and p.as_posix().endswith(name)]
    return hits[0] if len(hits) == 1 else (None if not hits else 'NHIỀU')


def blame_commits(doc):
    out = git('blame', '--line-porcelain', '--', doc) or ''
    commits, cur = [], None
    for line in out.splitlines():
        if re.match(r'^[0-9a-f]{40} ', line):
            cur = line.split()[0]
        elif line.startswith('\t'):
            commits.append(None if cur.startswith('0000000') else cur)
    return commits


def line_map(old, new):
    """Trả dict: số dòng cũ (1-based) -> số dòng mới, chỉ cho dòng giữ nguyên nội dung."""
    m = {}
    for a, b, size in difflib.SequenceMatcher(None, old, new, autojunk=False).get_matching_blocks():
        for k in range(size):
            m[a + k + 1] = b + k + 1
    return m


def check(doc):
    rel = doc.relative_to(root).as_posix()
    lines = doc.read_text(encoding='utf-8').splitlines()
    commits = blame_commits(rel)
    issues, total, fixes = [], 0, {}
    blocked = set()  # dòng còn lỗi khác ngoài 'đã dời': không tự sửa, để người đọc lại
    for no, text in enumerate(lines, 1):
        for m in cite_re.finditer(text):
            name = m.group(1)
            ranges = [(int(m.group(2)), int(m.group(3) or m.group(2)))]
            for c in cont_re.finditer(text[m.end():m.end() + 40]):
                if c.start() == 0:
                    ranges.append((int(c.group(1)), int(c.group(2) or c.group(1))))
            path = find_file(name)
            if path is None or path == 'NHIỀU':
                total += len(ranges)
                issues.append(f'{rel}:{no}: {name} ' + ('không tìm thấy' if path is None else 'trùng tên, ghi đủ đường dẫn'))
                blocked.add(no)
                continue
            now = path.read_text(encoding='utf-8').splitlines()
            frel = path.relative_to(root).as_posix()
            commit = commits[no - 1] if no - 1 < len(commits) else None
            old_text = git('show', f'{commit}:{frel}') if commit else None
            mapping = line_map(old_text.splitlines(), now) if old_text is not None else None
            for a, b in ranges:
                total += 1
                if not 1 <= a <= b <= len(now):
                    issues.append(f'{rel}:{no}: {name}:{a}-{b} ngoài phạm vi (file có {len(now)} dòng)')
                    blocked.add(no)
                    continue
                if mapping is None:
                    continue
                moved = [mapping.get(k) for k in range(a, b + 1)]
                if all(x == k for x, k in zip(moved, range(a, b + 1))):
                    continue
                if None in moved:
                    issues.append(f'{rel}:{no}: {name}:{a}-{b} code trong khoảng này đã bị sửa từ {commit[:7]}, đọc lại')
                    blocked.add(no)
                else:
                    issues.append(f'{rel}:{no}: {name}:{a}-{b} đã dời thành {moved[0]}-{moved[-1]}')
                    fixes.setdefault(no, []).append((a, b, moved[0], moved[-1]))
    if FIX:
        for no in blocked & fixes.keys():
            issues.append(f'{rel}:{no}: chưa tự sửa số dòng vì dòng này còn lỗi khác; đọc lại rồi sửa tay cả dòng')
            del fixes[no]
    if FIX and fixes:
        for no, items in fixes.items():
            text = lines[no - 1]
            for a, b, na, nb in items:
                old = f'{a}-{b}' if a != b else f'{a}'
                new = f'{na}-{nb}' if na != nb else f'{na}'
                text = re.sub(rf'(?<![\d-]){old}(?=`)', new, text, count=1)
            lines[no - 1] = text
        doc.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        fixed = sum(len(v) for v in fixes.values())
        issues = [i for i in issues if 'đã dời' not in i or int(i.split(':')[1]) in blocked]
        print(f'Đã sửa {fixed} trích dẫn bị dời trong {rel}')
    return total, issues


FIX = '--sua' in sys.argv
sys.argv = [a for a in sys.argv if a != '--sua']
docs = [root / d for d in sys.argv[1:]] or sorted((root / 'docs/ky-thuat').glob('*.md'))
total, issues = 0, []
for d in docs:
    t, i = check(d.resolve())
    total += t
    issues += i
for i in issues:
    print('✗', i)
print(f'Kết quả kiểm trích dẫn: {total} trích dẫn, {len(issues)} lỗi')
sys.exit(1 if issues else 0)
