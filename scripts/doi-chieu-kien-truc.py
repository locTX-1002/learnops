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
# Hình C4 mức 2 vẽ tay (c4-muc-2.html) phải chứa mọi container và nhãn của bản mermaid.
_gon = lambda s: re.sub(r'[\W_]+', '', s.lower())
_hinh = _gon(re.sub(r"'\s*,\s*'", ' ', doc('docs/kien-truc/c4-muc-2.html')))
for _n in re.findall(r'-->\|"([^"]*)"\|', c4):
    if _gon(_n) not in _hinh: loi.append(f'hình C4 mức 2 thiếu nhãn: {_n}')
for _n in nodes:
    if _gon(_n[1]) not in _hinh: loi.append(f'hình C4 mức 2 thiếu container: {_n[1]}')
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
if m21 and 'so-do/anh/ngu-canh-c4-muc-1.png' in m21.group(1):  # sơ đồ vẽ bằng SVG, đọc chữ từ file nguồn
    khoi = [re.sub(r'<[^>]+>', ' ', doc('docs/so-do/ngu-canh.html'))]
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

# 3. Swimlane: vẽ bằng scripts/so-do/ve-swimlane.py; luật (lane >= 2 ô, 1 ô Kết thúc, ô thoi >= 2 nhánh,
#    mọi ô có lối ra, dòng <= 28 ký tự) nằm ở kiem_tra(); doc phải trỏ đủ 6 ảnh và ảnh phải tồn tại.
import importlib.util
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_spec = importlib.util.spec_from_file_location('ve_swimlane', os.path.join(ROOT, 'scripts', 'so-do', 've-swimlane.py'))
_ve = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(_ve)
loi += ['swimlane: ' + l for l in _ve.kiem_tra()]
_sw = so_do.get('docs/so-do/swimlane.md', '')
for _ten in _ve.SO_DO:
    if f'anh/{_ten}.png' not in _sw: loi.append(f'swimlane.md thiếu ảnh {_ten}')
    elif not os.path.exists(os.path.join(ROOT, 'docs', 'so-do', 'anh', _ten + '.png')): loi.append(f'thiếu file ảnh {_ten}.png, chạy ve-swimlane.py')
if mermaid(_sw): loi.append('swimlane.md còn khối mermaid cũ')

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
