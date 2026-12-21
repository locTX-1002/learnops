# Tách khối mermaid trong các file .md thành file .mmd, đặt tên theo file + tiêu đề gần nhất
import io, re, sys, os, json, unicodedata
root, out = sys.argv[1], sys.argv[2]
files = ['docs/srs.md','docs/kien-truc/c4.md','docs/so-do/use-case.md','docs/so-do/swimlane.md','docs/so-do/tuan-tu.md','docs/so-do/trang-thai.md',
         'docs/bao-mat/stride-dang-nhap.md','docs/api/README.md']
# Spec API theo đúng thứ tự bảng "Danh sách API" (dung-html.cjs đọc cùng thứ tự)
api_readme = io.open(os.path.join(root, 'docs/api/README.md'), encoding='utf-8').read()
api_list = api_readme.split('## Danh sách API', 1)[1].split('\n## ', 1)[0]
files += ['docs/api/' + p for p in dict.fromkeys(re.findall(r'\]\(([\w-]+/[\w-]+\.md)\)', api_list))]
def slug(s):
    s = unicodedata.normalize('NFD', s.replace('đ','d').replace('Đ','D'))
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+','-',s).strip('-')[:50]
ds=[]
for f in files:
    lines = io.open(os.path.join(root,f),encoding='utf-8').read().splitlines()
    head, i, n, an = '', 0, 0, False
    while i < len(lines):
        l = lines[i]
        if l.startswith('#'): head = l.lstrip('#').strip()
        if l.strip().startswith('<details'): an = True
        if l.strip().startswith('</details>'): an = False
        if l.strip() == '```mermaid' and not an:
            j = i+1
            while lines[j].strip() != '```': j += 1
            n += 1
            # Spec API trùng tên file giữa các nhóm (tao.md...): thêm tiền tố. Ảnh của chúng chỉ để dựng DOCX, không lên git.
            goc = os.path.splitext(os.path.basename(f))[0]
            if f.startswith(('docs/api/', 'docs/bao-mat/')):
                goc = 'tam-' + slug(os.path.splitext(f.replace('docs/', '', 1))[0])
            ten = f"{goc}-{n:02d}-{slug(head)}"[:80]
            io.open(os.path.join(out, ten+'.mmd'),'w',encoding='utf-8').write('\n'.join(lines[i+1:j])+'\n')
            ds.append({'file':f,'ten':ten,'tieu_de':head})
            i = j
        i += 1
json.dump(ds, io.open(os.path.join(out,'danh-sach.json'),'w',encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(ds))
