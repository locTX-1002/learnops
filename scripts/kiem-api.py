"""Đối chiếu spec API với SRS, ERD, test case: mã tham chiếu tồn tại, mã phản hồi khớp giữa bảng và sơ đồ, cột snake_case có trong ERD,
mỗi mã lỗi một tiêu đề (giống nhau giữa các spec và khớp ErrorTexts.resx của API)."""
import json, re, sys, pathlib, xml.etree.ElementTree as ET
root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).resolve().parents[1]
srs = (root/'docs/srs.md').read_text(encoding='utf-8')
tc = (root/'docs/test-cases-dot-1.md').read_text(encoding='utf-8')
erd = (root/'docs/erd.dbml').read_text(encoding='utf-8')
br_lines = '\n'.join(re.findall(r'\*\*Business rule:\*\*([^\n]*)', srs))
defined = {
    'FR': set(re.findall(r'^#+\s*(FR-\d+)\b', srs, re.M)) | set(re.findall(r'^\|\s*(FR-\d+)\b', srs, re.M)),
    'BR': set(re.findall(r'\b(BR-\d+)\b', br_lines)),
    'NFR': set(re.findall(r'^\|\s*(NFR-\d+)\b', srs, re.M)),
    'UC': set(re.findall(r'Luồng (UC-\d+)', srs)),
}
tcs = set(re.findall(r'^\|\s*(TC-\d+[a-z]?)\s*\|', tc, re.M))
cols = set(re.findall(r'^\s+(\w+)\s+[\w(),]+', erd, re.M)) | set(re.findall(r'Table (?:\w+\.)?(\w+)', erd))
issues = []
for p in sorted((root/'docs/api').rglob('*.md')):
    if p.name == 'README.md': continue
    t = p.read_text(encoding='utf-8'); rel = p.relative_to(root).as_posix()
    for k, s in defined.items():
        for ref in sorted(set(re.findall(rf'\b{k}-\d+\b', t)) - s):
            issues.append(f'{rel}: nhắc {ref} nhưng SRS không định nghĩa')
    for ref in sorted(set(re.findall(r'\bTC-\d+[a-z]?\b', t)) - tcs):
        issues.append(f'{rel}: nhắc {ref} không có trong test case')
    val = t.split('## Validation',1)[1].split('## Activity',1)[0] if '## Validation' in t else ''
    table_codes = set(re.findall(r'<td>(\d{3})</td>', val))
    ok_codes = set(re.findall(r'^(\d{3}) [A-Z]', t.split('## Response sample',1)[1].split('## Validation',1)[0], re.M)) if '## Response sample' in t else set()
    diagrams = t.split('## Activity',1)[1] if '## Activity' in t else ''
    diag_codes = set(re.findall(r'(?<![\d.≤≥<>] )(?<![\d.])([2-5]\d\d)(?![\d.%]| ?(?:KB|MB|ký tự|giây|phút|ms|ngày|email\b(?!_)|lần|dòng|mục))', diagrams))
    for c in sorted(table_codes - diag_codes):
        issues.append(f'{rel}: mã {c} có trong bảng Validation nhưng sơ đồ không có nhánh')
    for c in sorted(diag_codes - table_codes - ok_codes - {'401','429','500','503','504','502'}):
        issues.append(f'{rel}: sơ đồ có mã {c} nhưng bảng Validation/Response không có')
    # Mermaid coi ';' là hết câu lệnh: thông điệp trong sơ đồ tuần tự bị cắt, sơ đồ không dựng được.
    for block in re.findall(r'```mermaid\nsequenceDiagram(.*?)```', t, re.S):
        for line in block.split('\n'):
            if ';' in line and not line.strip().startswith('%%'):
                issues.append(f'{rel}: dấu ; trong thông điệp sơ đồ tuần tự làm mermaid lỗi: {line.strip()[:60]}')
    for col in sorted(set(re.findall(r'`([a-z]+(?:_[a-z]+)+)`', t))):
        if col not in cols and not col.endswith(('_failed','_conflict','_found','_large','_exceeded','_required','_invalid','_expired','_limit','_reached','_taken','_locked','_mismatch','_deleted','_used','_empty','in_progress')):
            issues.append(f'{rel}: `{col}` không phải cột/bảng trong ERD (kiểm lại nếu là mã lỗi)')
# Tiêu đề lỗi do API chọn theo mã (ApiProblemWriter), nên một mã chỉ có một tiêu đề ở mọi spec.
resx = root/'apps/api/src/LearnOps.Api/Common/Errors/ErrorTexts.resx'
api_titles = {d.get('name')[:-len('.title')]: d.findtext('value') for d in ET.parse(resx).getroot().iter('data')
              if d.get('name', '').endswith('.title')} if resx.exists() else {}
spec_titles = {}
for p in sorted((root/'docs/api').rglob('*.md')):
    rel = p.relative_to(root).as_posix()
    for block in re.findall(r'```json\n(.*?)```', p.read_text(encoding='utf-8'), re.S):
        if '"code"' not in block or '"status"' not in block:
            continue
        try:
            body = json.loads(block)
        except json.JSONDecodeError as e:
            issues.append(f'{rel}: mẫu lỗi không phải JSON hợp lệ ({e.msg}), không kiểm được tiêu đề')
            continue
        if isinstance(body, dict) and 'code' in body and 'title' in body:
            spec_titles.setdefault(body['code'], {}).setdefault(body['title'], []).append(rel)
for code, titles in sorted(spec_titles.items()):
    if len(titles) > 1:
        detail = '; '.join(f'"{t}" ({len(f)} chỗ: {", ".join(sorted(set(f))[:2])})' for t, f in titles.items())
        issues.append(f'mã {code} có nhiều tiêu đề trong spec: {detail}')
    if code in api_titles and set(titles) != {api_titles[code]}:
        lech = [t for t in titles if t != api_titles[code]]
        issues.append(f'mã {code}: spec ghi {lech}, ErrorTexts.resx ghi "{api_titles[code]}"')
for line in issues:
    print('LỖI: ' + line)
print(f'Kết quả kiểm spec API: {len(issues)} lỗi')
sys.exit(1 if issues else 0)
