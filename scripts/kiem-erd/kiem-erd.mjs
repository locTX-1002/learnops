// Kiểm ERD 3 tầng: cú pháp DBML (@dbml/core) -> chạy SQL trên PostgreSQL thật (PGlite) -> dò lỗi logic bằng pg_catalog.
// Dùng: node kiem-erd.mjs <file.dbml> [file-sql-them.sql]
// Cài công cụ đã ghim bản: npm ci --ignore-scripts (trong thư mục này).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const tools = here;
// --strict: cảnh báo cũng tính là lỗi (dùng trong CI).
const strict = process.argv.includes('--strict');
const [dbmlPath, extraPath] = process.argv.slice(2).filter(a => a !== '--strict').map(p => p && resolve(p));
if (!dbmlPath) { console.log('Dùng: node kiem-erd.mjs [--strict] <file.dbml> [file-sql-them.sql]'); process.exit(2); }

if (!existsSync(join(tools, 'node_modules', '@electric-sql', 'pglite')) || !existsSync(join(tools, 'node_modules', '@dbml', 'core'))) {
  console.log('Chưa cài công cụ: chạy "npm ci --ignore-scripts" trong scripts/kiem-erd.');
  process.exit(2);
}

let loi = 0, canhBao = 0;
const bad = m => { loi++; console.log('  ✗ ' + m); };
const warn = m => { canhBao++; console.log('  ! ' + m); };
const ok = m => console.log('  ✓ ' + m);

// Tầng 1: cú pháp
console.log('Tầng 1 - Cú pháp DBML');
// Dùng thư viện @dbml/core (không kéo theo trình kết nối DB như @dbml/cli), không chạy lệnh ngoài.
const { exporter } = await import('@dbml/core');
const dbml = readFileSync(dbmlPath, 'utf8');
let sql;
try {
  sql = exporter.export(dbml, 'postgres');
  ok('@dbml/core chuyển được sang SQL PostgreSQL');
} catch (e) {
  const diags = e?.diags?.map(d => `dòng ${d.location?.start?.line}: ${d.message}`).join('\n') || e.message;
  bad('DBML lỗi cú pháp:\n' + diags); process.exit(1);
}

// Tầng 2: chạy thật
console.log('Tầng 2 - Chạy schema trên PostgreSQL (PGlite)');
const pgDir = join(tools, 'node_modules', '@electric-sql', 'pglite', 'dist');
const { PGlite } = await import(pathToFileURL(join(pgDir, 'index.js')).href);
const wanted = [...dbml.matchAll(/\b(citext|unaccent|pgcrypto|pg_trgm|uuid_ossp|hstore|ltree|btree_gin|btree_gist|vector)\b/g)].map(m => m[1]);
const extensions = {};
for (const n of new Set(wanted)) {
  const f = n === 'vector' ? join(pgDir, 'vector', 'index.js') : join(pgDir, 'contrib', n + '.js');
  if (existsSync(f)) extensions[n] = (await import(pathToFileURL(f).href))[n];
}
const db = await PGlite.create({ extensions });
for (const n of Object.keys(extensions)) await db.exec(`create extension if not exists ${n}`);
try { await db.exec(sql); ok('schema tạo được (' + (sql.match(/CREATE TABLE/g) || []).length + ' bảng)'); }
catch (e) { bad('schema lỗi: ' + e.message); process.exit(1); }
if (extraPath) {
  try { await db.exec(readFileSync(extraPath, 'utf8')); ok('SQL thêm chạy được: ' + extraPath); }
  catch (e) { bad('SQL thêm lỗi: ' + e.message); }
}

// Tầng 3: logic
console.log('Tầng 3 - Logic');
const q = async s => (await db.query(s)).rows;
const noPk = await q(`select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where c.relkind='r' and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_%' and not exists (select 1 from pg_constraint k where k.conrelid=c.oid and k.contype='p')`);
noPk.length ? bad('bảng không có khóa chính: ' + noPk.map(r => r.relname).join(', ')) : ok('bảng nào cũng có khóa chính');
// Index phải bắt đầu bằng cột đầu của khóa ngoại, không có điều kiện WHERE (partial) và còn hiệu lực.
// Không đòi phủ đủ mọi cột của FK ghép: cột đầu (vd roadmap_id) đã xác định các cột còn lại (user_id).
const fkNoIdx = await q(`select c.conrelid::regclass::text t, a.attname col from pg_constraint c
  join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
  where c.contype='f' and not exists (
    select 1 from pg_index i where i.indrelid=c.conrelid and i.indkey[0]=c.conkey[1] and i.indpred is null and i.indisvalid)`);
fkNoIdx.length ? warn('khóa ngoại thiếu index (lọc/xóa dây chuyền sẽ quét cả bảng): ' + fkNoIdx.map(r => r.t + '.' + r.col).join(', ')) : ok('khóa ngoại nào cũng có index');
const noAct = await q(`select conrelid::regclass::text t, conname from pg_constraint where contype='f' and confdeltype='a'`);
noAct.length ? warn(`${noAct.length} khóa ngoại chưa khai ON DELETE (xóa cứng cha sẽ bị chặn): ` + noAct.map(r => r.t).join(', ')) : ok('mọi khóa ngoại đã khai ON DELETE');
const acts = await q(`select confdeltype d, count(*)::int n from pg_constraint where contype='f' group by 1`);
console.log('    ON DELETE: ' + acts.map(r => ({ a: 'no action', r: 'restrict', c: 'cascade', n: 'set null', d: 'set default' })[r.d] + '=' + r.n).join(', '));
const softNoPartial = await q(`select i.indexrelid::regclass::text idx, c.relname t from pg_index i join pg_class c on c.oid=i.indrelid
  where i.indisunique and not i.indisprimary and i.indpred is null
  and not exists (select 1 from pg_index pk where pk.indrelid=c.oid and pk.indisprimary and pk.indkey[0] = any(i.indkey::int2[]))
  and exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='deleted_at')`);
softNoPartial.length ? warn('unique trên bảng xóa mềm mà không có điều kiện WHERE deleted_at IS NULL (kiểm lại có cố ý không): ' + softNoPartial.map(r => r.idx).join(', ')) : ok('không có unique thiếu điều kiện trên bảng xóa mềm');

// Phụ thuộc giữa các đợt (nếu Note bảng ghi "Đợt N")
// Quy ước: Note của bảng (một dòng '...' hay nhiều dòng '''...''') MỞ ĐẦU bằng "Đợt N"; nhắc "Đợt N" giữa câu
// (vd. "đợt 2 sẽ thêm cột") không phải đợt của bảng nên cố ý không bắt. Soát 21/12/2026: mọi bảng có ghi đợt đều đúng quy ước.
const dot = {};
for (const m of dbml.matchAll(/Table ([\w.]+) \{([\s\S]*?)\n\}/g)) { const d = m[2].match(/Note: '+\s*Đợt (\d)/); if (d) dot[m[1]] = +d[1]; }
if (Object.keys(dot).length) {
  const later = [], refs = [];
  for (const m of dbml.matchAll(/Ref(?:\s+\w+)?:\s*((?:\w+\.)?\w+)\.\(?([\w, ]+)\)?\s*[<>-]\s*((?:\w+\.)?\w+)\./g)) refs.push([m[1], m[2], m[3]]);
  for (const t of dbml.matchAll(/Table ([\w.]+) \{([\s\S]*?)\n\}/g))
    for (const c of t[2].matchAll(/\n\s*(\w+) [^\n]*ref: [<>-] ((?:\w+\.)?\w+)\./g)) refs.push([t[1], c[1], c[2]]);
  for (const [from, cols, to] of refs) {
    if (dot[from] && dot[to] && dot[to] > dot[from]) {
      const tbl = dbml.match(new RegExp(`Table ${from.replace('.', '\\.')} \\{([\\s\\S]*?)\\n\\}`))[1];
      const colNote = tbl.match(new RegExp(`\\n\\s*${cols.split(',')[0].trim()} [^\\n]*Đợt (\\d)`));
      if (!colNote || +colNote[1] < dot[to]) later.push(`${from}.${cols} (đợt ${dot[from]}) → ${to} (đợt ${dot[to]})`);
    }
  }
  later.length ? bad('bảng đợt trước trỏ sang bảng đợt sau (migration đợt trước không chạy được): ' + later.join('; ')) : ok('không có khóa ngoại trỏ sang bảng của đợt sau');
}

console.log(`\nKết quả: ${loi} lỗi, ${canhBao} cảnh báo`);
process.exit(loi || (strict && canhBao) ? 1 : 0);
