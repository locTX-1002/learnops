"""Đối chiếu SRS ↔ C4 ↔ ADR: tên thành phần, node/mũi tên Mermaid flowchart, mục bắt buộc của ADR, mã BR/FR/TC được trích.
Chạy: python scripts/doi-chieu-kien-truc.py (từ thư mục gốc repo). Mã thoát 1 khi có lỗi."""
import glob, io, re, sys

def doc(p): return io.open(p, encoding='utf-8').read()

c4 = doc('docs/kien-truc/c4.md')
adrs = {f: doc(f) for f in sorted(glob.glob('docs/adr/*.md'))}
adr = ''.join(adrs.values())
srs = doc('docs/srs.md')
tc = ''.join(doc(f) for f in glob.glob('docs/test-cases-*.md'))
loi = []

for ten in ['Google', 'GitHub', 'email', 'LLM', 'Have I Been Pwned', 'Next.js', 'API', 'PostgreSQL', 'FastAPI', 'kho']:
    if ten.lower() not in c4.lower(): loi.append(f'SRS 2.1 có, C4 thiếu: {ten}')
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

for l in loi: print('✗', l)
print(f'Kết quả đối chiếu: {len(loi)} lỗi')
sys.exit(1 if loi else 0)
