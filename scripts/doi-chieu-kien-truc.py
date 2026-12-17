"""Đối chiếu SRS ↔ C4 ↔ ADR ↔ sơ đồ ↔ test case: tên thành phần, node/mũi tên Mermaid, mục bắt buộc của ADR, mã được trích,
link gãy, sơ đồ bối cảnh, quy tắc vẽ swimlane/tuần tự, bất biến kiến trúc (CLAUDE.md mục 3), truy vết TC.
Chạy: python scripts/doi-chieu-kien-truc.py (từ thư mục gốc repo). Mã thoát 1 khi có lỗi."""
import glob, io, re, sys

def doc(p): return io.open(p, encoding='utf-8').read()

c4 = doc('docs/kien-truc/c4.md')
adrs = {f.replace('\\', '/'): doc(f) for f in sorted(glob.glob('docs/adr/*.md'))}
adr = ''.join(adrs.values())
srs = doc('docs/srs.md')
tc = ''.join(doc(f) for f in glob.glob('docs/test-cases-*.md'))
loi = []

for ten in ['Next.js', 'API', 'PostgreSQL', 'FastAPI', 'kho']:
    if ten.lower() not in c4.lower(): loi.append(f'C4 mức 2 thiếu container: {ten}')
# Node flowchart theo quy ước C4: id["Tên<br/>[Công nghệ]<br/>Vai trò"]:::lop  hoặc  id[("...")]:::db
nodes = re.findall(r'(\w+)\[\(?"([^"<]+)<br/>\[([^\]]+)\][^"]*"\)?\]:::(\w+)', c4)
if not nodes: loi.append('không đọc được node nào trong sơ đồ C4')
for _id, ten, cn, lop in nodes:
    if lop in ('cont', 'db'):
        chinh = cn.split(',')[0].strip()
        if chinh.lower() not in adr.lower(): loi.append(f'container chưa có trong ADR: {ten} - {chinh}')
khai = {n[0] for n in nodes} | set(re.findall(r'subgraph (\w+)', c4))
for a, b in re.findall(r'(\w+) -->\|"[^"]*"\| (\w+)', c4):
    for x in (a, b):
        if x not in khai: loi.append(f'mũi tên dùng node chưa khai: {x}')
if not re.search(r'-->\|', c4): loi.append('không có mũi tên nào có nhãn')
for f, t in adrs.items():
    for muc in ['## Bối cảnh', '## Phương án', '## Quyết định', '## Hệ quả', '## Khi nào xem lại']:
        if muc not in t: loi.append(f'{f} thiếu {muc}')
    if '## Phương án' in t and len(re.findall(r'^\d\. ', t.split('## Phương án')[1].split('##')[0], re.M)) < 2:
        loi.append(f'{f} ít hơn 2 phương án')
    if 'Xấu:' not in t: loi.append(f'{f} không nêu mặt xấu')
for ma in sorted(set(re.findall(r'\b(?:BR|FR|NFR|TC)-\d+', c4 + adr))):
    if ma not in srs and ma not in tc: loi.append(f'trích mã không có trong SRS/test case: {ma}')

# --- Thêm ở vòng 13: các lỗi người review bắt được mà bản cũ bỏ sót ---
import os, unicodedata
so_do = {f.replace('\\', '/'): doc(f) for f in sorted(glob.glob('docs/so-do/*.md'))}
mermaid = lambda t: re.findall(r'```mermaid\n(.*?)```', t, re.S)

# 1. Sơ đồ bối cảnh nằm trong SRS 2.1, coi hệ thống là hộp kín (không lộ container bên trong).
m21 = re.search(r'- \*\*2\.1 Bối cảnh:\*\*(.*?)(?=\n- \*\*2\.2)', srs, re.S)
khoi = mermaid(m21.group(1)) if m21 else []
if not khoi: loi.append('SRS 2.1 chưa có sơ đồ bối cảnh')
for k in khoi:
    for ten in ['Google', 'GitHub', 'email', 'LLM', 'Have I Been Pwned', 'Turnstile']:
        if ten.lower() not in k.lower(): loi.append(f'sơ đồ bối cảnh thiếu hệ thống ngoài: {ten}')
    for trong in ['Next.js', 'PostgreSQL', 'FastAPI', 'BFF', '.NET']:
        if trong in k: loi.append(f'sơ đồ bối cảnh lộ thành phần bên trong: {trong}')

# 2. Link tương đối trong docs/ và README phải trỏ tới file có thật, neo (#...) phải khớp một tiêu đề.
def slug(h):
    h = re.sub(r'[`*_]', '', h.strip().lower())
    return re.sub(r'\s', '-', re.sub(r'[^\w\s-]', '', h))
for f in glob.glob('docs/**/*.md', recursive=True) + ['README.md']:
    for dich in re.findall(r'\]\(([^)\s]+)\)', re.sub(r'`[^`\n]*`', '', doc(f))):
        if re.match(r'[a-z][a-z0-9+.-]*:', dich): continue
        duong, _, neo = dich.partition('#')
        tep = os.path.normpath(os.path.join(os.path.dirname(f), duong)) if duong else f
        if not os.path.exists(tep): loi.append(f'{f}: link gãy {dich}'); continue
        if neo and tep.endswith('.md'):
            if slug(neo) not in {slug(h) for h in re.findall(r'^#+ (.+)$', doc(tep), re.M)}:
                loi.append(f'{f}: neo không có {dich}')

# 3. Swimlane: không lane 1 ô, Kết thúc ngoài lane, ô ≤ 28 ký tự, ô thoi ≥ 2 nhánh, mọi ô (trừ kết thúc) có lối ra.
for k in mermaid(so_do.get('docs/so-do/swimlane.md', '')):
    o = dict(re.findall(r'^\s*(\w+)[\[\{(]+"([^"]+)"', k, re.M))
    for ten, body in re.findall(r'subgraph (\w+)\[[^\]]*\]\n(.*?)\n\s*end', k, re.S):
        so = len(re.findall(r'^\s*\w+[\[\{(]', body, re.M))
        if so < 2: loi.append(f'swimlane: lane {ten} chỉ có {so} ô')
        if re.search(r'\(\["', body): loi.append(f'swimlane: ô Kết thúc nằm trong lane {ten}')
    for i, nhan in o.items():
        if len(nhan) > 28: loi.append(f'swimlane: ô {i} dài {len(nhan)} ký tự: {nhan}')
    canh = []
    for dong in re.findall(r'^\s*(\w+ .*-->.*)$', k, re.M):
        chuoi = re.split(r'\s*--(?: "[^"]*" --)?>\s*', dong)
        canh += list(zip(chuoi, chuoi[1:]))
    ra = {}
    for a, b in canh: ra.setdefault(a, set()).add(b)
    ket = {i for i in o if re.search(rf'^\s*{i}\(\["', k, re.M)}
    for i in o:
        if i in ket: continue
        if i not in ra: loi.append(f'swimlane: ô {i} ({o[i]}) không có lối ra')
        if re.search(rf'^\s*{i}\{{', k, re.M) and len(ra.get(i, ())) < 2: loi.append(f'swimlane: ô thoi {i} ít hơn 2 nhánh')

# 4. Sơ đồ tuần tự: trình duyệt/tab không gọi thẳng API (SRS 2.1, ADR-0003).
for k in mermaid(so_do.get('docs/so-do/tuan-tu.md', '')):
    pt = dict(re.findall(r'participant (\w+) as (.+)', k))
    may = [p for p, t in pt.items() if re.match(r'Trình duyệt|Tab', t)]
    api = [p for p, t in pt.items() if 'API' in t]
    for a in may:
        for b in api:
            if re.search(rf'^\s*{a}-+>>{b}:', k, re.M): loi.append(f'tuần tự: {pt[a]} gọi thẳng {pt[b]}, bỏ qua BFF')

# 5. Bất biến kiến trúc (CLAUDE.md mục 3) không bị ADR/C4 nói ngược.
if re.search(r'web -->\|[^|]*bff[^|]*\| db', c4) and re.search(r'(Next\.js|BFF)[^\n]*không truy cập DB', adr): loi.append('ADR ghi BFF "không truy cập DB" trong khi C4 cho BFF chạm schema bff')
if re.search(r'BFF kiểm mỗi request', c4 + adr): loi.append('ghi "BFF kiểm mỗi request": API mới là nơi kiểm sessions.revoked_at')
if 'single-flight' not in adrs.get('docs/adr/0003-dang-nhap-bff.md', ''): loi.append('ADR-0003 chưa nêu làm mới token single-flight')
if not re.search(r'X-Forwarded-For', adr): loi.append('chưa có ADR về truyền IP thật BFF → API')

# 6. Truy vết: mọi TC trong file test có trong SRS (ma trận hoặc luồng UC).
for ma in sorted(set(re.findall(r'^\| (TC-\d+[a-z]?) \| (?!–)', tc, re.M))):  # bỏ qua TC đã bỏ (cột Tầng = –)
    if not re.search(rf'{ma}\b', srs): loi.append(f'{ma} có trong test case nhưng SRS không dẫn')

for l in loi: print('✗', l)
print(f'Kết quả đối chiếu: {len(loi)} lỗi')
sys.exit(1 if loi else 0)
