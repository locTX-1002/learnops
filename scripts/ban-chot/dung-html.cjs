// Gộp tài liệu LearnOps thành 1 file HTML để Word mở rồi lưu DOCX/PDF.
// Khối mermaid thay bằng ảnh PNG đã xuất (docs/so-do/anh), heading lùi 1 cấp dưới tiêu đề phần.
const fs = require('fs'), path = require('path');
const [, , markedDir, repo, danhSach, outFile] = process.argv;
const { marked } = require(markedDir);
const ANH = path.join(repo, 'docs/so-do/anh');
const TAM = path.dirname(danhSach); // ảnh tam-* (spec API, STRIDE) nằm cạnh danh-sach.json
const ds = JSON.parse(fs.readFileSync(danhSach, 'utf8'));

// Kích thước PNG từ header (IHDR), để giới hạn ảnh vừa trang A4 dọc lề 2 cm.
function kichThuoc(f) { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; }
function img(ten, chuThich, scale = 2) {
  const f = path.join(ten.startsWith('tam-') ? TAM : ANH, ten + '.png');
  let [w, h] = kichThuoc(f); w /= scale; h /= scale;
  const k = Math.min(1, 640 / w, 800 / h);
  const url = 'file:///' + f.replace(/\\/g, '/');
  return `<p class="hinh"><img src="${url}" width="${Math.round(w * k)}" height="${Math.round(h * k)}" alt="${chuThich}"></p>` +
    (chuThich ? `<p class="chuthich">${chuThich}</p>` : '');
}

// Link nội bộ (file .md, neo) không dùng được trong DOCX: giữ chữ, bỏ link. Link http giữ nguyên.
const renderer = new marked.Renderer();
const linkGoc = renderer.link.bind(renderer);
renderer.link = (href, title, text) => /^https?:/.test(href || '') ? linkGoc(href, title, text) : text;
marked.setOptions({ gfm: true, renderer, headerIds: false, mangle: false });

function md(file, { lui = 1 } = {}) {
  let t = fs.readFileSync(path.join(repo, file), 'utf8').replace(/\r\n/g, '\n');
  const anh = ds.filter(d => d.file === file);
  t = t.replace(/<details>[\s\S]*?<\/details>\n?/g, '');  // bản mermaid chỉ để đối chiếu, không in
  let i = 0;
  t = t.replace(/```mermaid\n[\s\S]*?\n```/g, () => {
    const d = anh[i++]; return '\n' + img(d.ten, 'Hình: ' + d.tieu_de) + '\n';
  });
  if (i !== anh.length) throw new Error('số sơ đồ lệch ở ' + file);
  // Ảnh vẽ ngoài mermaid: ![chú thích](.../so-do/anh/ten.png)
  t = t.replace(/!\[([^\]]*)\]\((?:[^)]*\/)?anh\/([\w-]+)\.png\)/g, (_, c, ten) => img(ten, c));
  // Lùi heading ngoài khối code
  let trongCode = false;
  t = t.split('\n').map(l => {
    if (/^```/.test(l)) trongCode = !trongCode;
    return !trongCode && /^#{1,5} /.test(l) ? '#'.repeat(lui) + l : l;
  }).join('\n');
  return marked.parse(t);
}

const adrs = fs.readdirSync(path.join(repo, 'docs/adr')).filter(f => f.endsWith('.md')).sort();
const readme = fs.readFileSync(path.join(repo, 'README.md'), 'utf8').replace(/\r\n/g, '\n');
const bangPhienBan = readme.split('## Tài liệu')[1].split('\n\n')[1];

const css = `
@page { size: 21cm 29.7cm; margin: 2cm; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10pt; line-height: 1.35; }
h1 { font-size: 20pt; color: #0b3d6e; page-break-before: always; }
h2 { font-size: 15pt; color: #0b3d6e; }
h3 { font-size: 12.5pt; } h4 { font-size: 11pt; } h5, h6 { font-size: 10pt; }
table { border-collapse: collapse; width: 100%; margin: 4pt 0 8pt; }
th, td { border: 1px solid #9aa5b1; padding: 3pt 4pt; vertical-align: top; font-size: 8.5pt; }
th { background: #e6edf5; }
code { font-family: Consolas, monospace; font-size: 8.5pt; }
pre { font-family: Consolas, monospace; font-size: 8pt; background: #f3f4f6; padding: 4pt; }
.hinh { text-align: center; margin: 6pt 0 0; }
.chuthich { text-align: center; font-style: italic; font-size: 8.5pt; color: #555; margin-top: 2pt; }
.bia { font-size: 30pt; font-weight: bold; color: #0b3d6e; margin-top: 120pt; }
.phude { font-size: 14pt; color: #333; }
`;

// Ngày xuất theo giờ Việt Nam, phiên bản ERD đọc từ đầu file DBML: không ghi cứng để khỏi lệch khi dựng lại.
const ngay = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const erdBan = fs.readFileSync(path.join(repo, 'docs/erd.dbml'), 'utf8').split(/\r?\n/)[1].replace(/^\/\/\s*/, '');
const apiReadme = fs.readFileSync(path.join(repo, 'docs/api/README.md'), 'utf8').replace(/\r\n/g, '\n');
const apiFiles = [...new Set([...apiReadme.split('## Danh sách API')[1].split('\n## ')[0].matchAll(/\]\(([\w-]+\/[\w-]+\.md)\)/g)].map(m => 'docs/api/' + m[1]))];
let h = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>LearnOps - Bộ tài liệu đợt 1</title><style>${css}</style></head><body>`;
h += `<p class="bia">LearnOps</p><p class="phude">Bộ tài liệu đặc tả và thiết kế đợt 1</p>`;
h += `<p>Người viết: Lộc · Bản xuất ngày ${ngay} · Nguồn: repo <code>learnops</code>, thư mục <code>docs/</code> (bản Markdown là bản gốc; file này chỉ để đọc, in, ghi chú).</p>`;
h += `<p><b>Phiên bản và trạng thái duyệt</b></p>` + marked.parse(bangPhienBan);
h += `<p style="page-break-before:always;font-size:16pt;font-weight:bold;color:#0b3d6e">Mục lục</p><p>[[MUC_LUC]]</p>`;

h += `<h1>Phần 1. Đặc tả yêu cầu (SRS)</h1>` + md('docs/srs.md') + md('docs/lo-trinh-mau.md');
h += `<h1>Phần 2. Sơ đồ nghiệp vụ</h1>` + ['use-case', 'swimlane', 'tuan-tu', 'trang-thai'].map(f => md(`docs/so-do/${f}.md`)).join('');
h += `<h1>Phần 3. Cơ sở dữ liệu (ERD)</h1>` +
  `<p>Bản gốc: <code>docs/erd.dbml</code> (${erdBan}). Kiểm bằng <code>scripts/kiem-erd</code>: cú pháp, chạy SQL thật trên PGlite, pg_catalog. Ảnh dưới đây dựng tự động từ file DBML; cột <code>sessions.device_id</code> thuộc đợt 2 dù bảng <code>sessions</code> thuộc đợt 1.</p>` +
  `<h2>Bảng đợt 1 (MVP)</h2>` + img('erd-01-dot-1', 'Hình: ERD đợt 1') +
  `<h2>Bảng đợt 2–3 và các bảng đợt 1 liên quan</h2>` + img('erd-02-dot-2-3', 'Hình: ERD đợt 2–3');
h += `<h1>Phần 4. Kiến trúc</h1>` + md('docs/kien-truc/c4.md') + adrs.map(f => md('docs/adr/' + f)).join('');
h += `<h1>Phần 5. Bảo mật (STRIDE)</h1>` + md('docs/bao-mat/stride-dang-nhap.md');
// Spec API: mỗi file có tiêu đề "# METHOD /url", lùi 2 cấp để nằm dưới "Phần 6"; [TOC] của template không dùng được trong DOCX.
h += `<h1>Phần 6. Thiết kế API</h1>` + md('docs/api/README.md') +
  apiFiles.map(f => md(f, { lui: 1 }).replace(/<p>\[TOC\]<\/p>/g, '')).join('');
h += `<h1>Phần 7. Test case đợt 1</h1>` + md('docs/test-cases-dot-1.md');
h += `<h1>Phần 8. Giao diện</h1><h2>Wireframe (kiểu tuyến tàu)</h2>` +
  ['dashboard', 'roadmap', 'templates', 'note'].map(s =>
    `<h3>Màn ${{ dashboard: 'Tổng quan', roadmap: 'Sửa lộ trình', templates: 'Lộ trình mẫu', note: 'Soạn ghi chú' }[s]}</h3>` +
    img(`wireframe-${s}-desktop`, 'Máy tính, rộng 1280 px', 1) + img(`wireframe-${s}-mobile`, 'Điện thoại, rộng 360 px')).join('') +
  md('docs/moodboard.md');
h += `</body></html>`;
fs.writeFileSync(outFile, h);
console.log('ok', (h.length / 1024).toFixed(0) + ' KB', 'adr', adrs.length, 'api', apiFiles.length);
