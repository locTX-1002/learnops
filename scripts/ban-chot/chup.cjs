const puppeteer = require(process.argv[2] + '/puppeteer');
const repo = process.argv[3].replace(/\\/g, '/');
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  for (const [w, ten] of [[1280, 'desktop'], [360, 'mobile']]) {
    for (const id of ['dashboard', 'roadmap', 'templates', 'note']) {
      await p.setViewport({ width: w, height: 800, deviceScaleFactor: w < 500 ? 2 : 1 });
      await p.goto('about:blank'); // nạp lại hẳn trang; chỉ đổi #hash thì ảnh có lúc bị cắt
      await p.goto('file:///' + repo + '/docs/wireframe/index.html#' + id, { waitUntil: 'networkidle0' });
      // Điện thoại: kéo khung cao bằng nội dung để thanh menu dưới không che giữa ảnh
      if (w < 500) await p.setViewport({ width: w, height: Math.max(800, await p.evaluate(() => document.documentElement.scrollHeight)), deviceScaleFactor: 2 });
      await p.screenshot({ path: `${repo}/docs/so-do/anh/wireframe-${id}-${ten}.png`, fullPage: true });
    }
  }
  // Sơ đồ ngữ cảnh SRS 2.1 vẽ bằng SVG tay (mermaid không xếp được bố cục C4 gọn)
  await p.setViewport({ width: 1640, height: 900, deviceScaleFactor: 2 });
  await p.goto('file:///' + repo + '/docs/so-do/ngu-canh.html', { waitUntil: 'networkidle0' });
  await p.screenshot({ path: `${repo}/docs/so-do/anh/ngu-canh-c4-muc-1.png`, clip: { x: 0, y: 0, width: 1640, height: 900 } });
  await p.setViewport({ width: 1360, height: 980, deviceScaleFactor: 2 });
  await p.goto('file:///' + repo + '/docs/so-do/use-case.html', { waitUntil: 'networkidle0' });
  await p.screenshot({ path: `${repo}/docs/so-do/anh/use-case-dot-1.png`, clip: { x: 0, y: 0, width: 1360, height: 980 } });
  await p.setViewport({ width: 1280, height: 500, deviceScaleFactor: 2 });
  await p.goto('file:///' + repo + '/docs/so-do/trang-thai-muc-hoc.html', { waitUntil: 'networkidle0' });
  await p.screenshot({ path: `${repo}/docs/so-do/anh/trang-thai-muc-hoc.png`, clip: { x: 0, y: 0, width: 1280, height: 500 } });
  await p.setViewport({ width: 1700, height: 980, deviceScaleFactor: 2 });
  await p.goto('file:///' + repo + '/docs/kien-truc/c4-muc-2.html', { waitUntil: 'networkidle0' });
  await p.screenshot({ path: `${repo}/docs/so-do/anh/c4-muc-2-container.png`, clip: { x: 0, y: 0, width: 1700, height: 980 } });
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
