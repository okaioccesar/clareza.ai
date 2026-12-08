// Renders the Step Up icons (public/icons) and social image (public/og.png).
// Usage: node scripts/brand-assets.cjs public   (needs Playwright with Chromium installed)
const { chromium } = require('playwright');
const out = process.argv[2];
const mark = (fill, top) =>
  `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><rect x="3" y="19" width="7.5" height="10" rx="2.5" fill="${fill}"/><rect x="12.25" y="12" width="7.5" height="17" rx="2.5" fill="${fill}"/><rect x="21.5" y="4" width="7.5" height="25" rx="2.5" fill="${top}"/></svg>`;
const fonts = `<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700..800&family=Inter:wght@500;600&display=block" rel="stylesheet">`;
const icon = (
  size,
  inset,
  radius,
) => `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;background:#C6F24E;border-radius:${radius}px;display:grid;place-items:center">
  <div style="width:${size - inset * 2}px;height:${size - inset * 2}px">${mark('#121310', '#121310')}</div></div></body></html>`;
const og = `<html><head>${fonts}<style>
 body{margin:0;width:1200px;height:630px;background:#121310;color:#F1F2EC;font-family:Inter;overflow:hidden;position:relative}
 .glow{position:absolute;right:-180px;top:-220px;width:760px;height:760px;border-radius:50%;background:radial-gradient(circle,rgba(198,242,78,.35),transparent 65%)}
 .wrap{position:absolute;left:88px;top:84px;right:88px;bottom:84px;display:flex;flex-direction:column;justify-content:space-between}
 .brand{display:flex;align-items:center;gap:18px;font:800 44px 'Bricolage Grotesque';letter-spacing:-2px}
 .badge{display:grid;place-items:center;width:64px;height:64px;border-radius:16px;background:#C6F24E}
 .badge svg{width:44px;height:44px}
 h1{margin:0;font:800 92px/0.98 'Bricolage Grotesque';letter-spacing:-4.5px;max-width:720px}
 h1 span{color:#C6F24E}
 p{margin:18px 0 0;font:500 28px Inter;color:#A3A59B}
 .bars{position:absolute;right:88px;bottom:84px;display:flex;align-items:flex-end;gap:16px}
 .bars i{display:block;width:46px;border-radius:12px;background:rgba(241,242,236,.14)}
 .bars i:last-child{background:#C6F24E}
</style></head><body><div class="glow"></div><div class="wrap">
 <div class="brand"><span class="badge">${mark('#121310', '#121310')}</span>Step Up</div>
 <div><h1>Suba um degrau <span>por dia.</span></h1><p>Tarefas, rotinas e progresso em um só lugar.</p></div></div>
 <div class="bars">${[70, 110, 90, 150, 130, 200, 260].map((h) => `<i style="height:${h}px"></i>`).join('')}</div>
</body></html>`;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [name, size, inset, radius] of [
    ['icon-192', 192, 34, 42],
    ['icon-512', 512, 92, 112],
    ['icon-maskable-512', 512, 140, 0],
    ['apple-touch-icon', 180, 32, 0],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(icon(size, inset, radius));
    await page.screenshot({ path: `${out}/icons/${name}.png`, omitBackground: true });
  }
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(og, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${out}/og.png` });
  await browser.close();
})();
