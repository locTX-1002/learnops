// DBML -> Mermaid erDiagram, tách theo đợt (đọc "Đợt N" đầu Note của bảng)
const fs = require('fs');
const { Parser } = require(process.argv[2]);
const src = fs.readFileSync(process.argv[3], 'utf8');
const out = process.argv[4];
let db; try { db = new Parser().parse(src, 'dbmlv2'); } catch (e) { db = Parser.parse(src, 'dbml'); }
const tables = [], byKey = {};
for (const s of db.schemas) for (const t of s.tables) {
  const name = (s.name === 'public' ? '' : s.name + '_') + t.name;
  const m = /Đợt (\d)/.exec(t.note || ''); const dot = m ? +m[1] : 1;
  const o = { name, dot, t }; tables.push(o); byKey[s.name + '.' + t.name] = o;
}
const refs = [];
for (const s of db.schemas) for (const r of s.refs) {
  const [a, b] = r.endpoints;
  const A = byKey[(a.schemaName || 'public') + '.' + a.tableName], B = byKey[(b.schemaName || 'public') + '.' + b.tableName];
  if (!A || !B) continue;
  const one = e => e.relation === '1';
  // Mermaid: bên "1" ||--o{ bên "nhiều"
  const [p, c] = one(a) && !one(b) ? [A, B] : one(b) && !one(a) ? [B, A] : [A, B];
  const card = one(a) && one(b) ? '||--o|' : '||--o{';
  refs.push({ p, c, card, label: (one(a) && !one(b) ? b : a).fieldNames.join(',') });
}
const ty = f => String(f.type.type_name).replace(/[^A-Za-z0-9_()]/g, '_');
function render(set, file) {
  const names = new Set(set.map(x => x.name));
  let s = 'erDiagram\n';
  for (const o of set) {
    s += `  ${o.name} {\n`;
    for (const f of o.t.fields) {
      const k = f.pk ? ' PK' : (refs.some(r => r.c === o && r.label.split(',').includes(f.name)) ? ' FK' : '');
      s += `    ${ty(f)} ${f.name}${k}\n`;
    }
    s += '  }\n';
  }
  for (const r of refs) if (names.has(r.p.name) && names.has(r.c.name)) s += `  ${r.p.name} ${r.card} ${r.c.name} : "${r.label}"\n`;
  fs.writeFileSync(file, s);
  return set.length;
}
const d1 = tables.filter(x => x.dot === 1);
const later = tables.filter(x => x.dot > 1);
// đợt 2–3 kèm bảng đợt 1 mà chúng trỏ tới (chỉ tên, để thấy quan hệ)
const nb = new Set(later);
for (const r of refs) { if (later.includes(r.c) || later.includes(r.p)) { nb.add(r.p); nb.add(r.c); } }
console.log('dot1', render(d1, out + '/erd-01-dot-1.mmd'), 'dot2-3', render([...nb], out + '/erd-02-dot-2-3.mmd'),
  'tong', tables.length, tables.map(x => x.name + ':' + x.dot).join(' '));
