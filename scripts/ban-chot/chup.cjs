const puppeteer = require(process.argv[2] + '/puppeteer');
const repo = process.argv[3].replace(/\\/g, '/');
(async () => {
  const b = await puppeteer.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  for (const [w, ten] of [[1280, 'desktop'], [360, 'mobile']]) {
    await p.setViewport({ width: w, height: 800, deviceScaleFactor: w < 500 ? 2 : 1 });
    for (const id of ['dashboard', 'roadmap', 'note']) {
      await p.goto('file:///' + repo + '/docs/wireframe/index.html#' + id, { waitUntil: 'networkidle0' });
      await p.screenshot({ path: `${repo}/docs/so-do/anh/wireframe-${id}-${ten}.png`, fullPage: true });
    }
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
