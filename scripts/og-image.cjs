// Renders the Joey social image (public/og.png, 1200x630) in the Terracota Neutro theme (Pedido 040).
// The kangaroo is the official standing pose (public/joey/em-pe.svg, same shape as the brand file), recolored terracota.
// Usage: node scripts/og-image.cjs   (needs Playwright with Chromium installed)
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const joey = fs
  .readFileSync(path.join(root, 'public/joey/em-pe.svg'), 'utf8')
  .replace(/fill="#[0-9a-f]{3,6}"/gi, 'fill="#B0532F"');
const page = `<html><head>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Inter:wght@500&display=block" rel="stylesheet">
<style>
 body{margin:0;width:1200px;height:630px;background:#F4F1EC;color:#2B2622;overflow:hidden;position:relative;font-family:Inter}
 .text{position:absolute;left:96px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;max-width:640px}
 h1{margin:0;font:800 220px/0.9 'Bricolage Grotesque';letter-spacing:-10px}
 p{margin:28px 0 0;font:500 40px/1.25 Inter;color:#5E554E;letter-spacing:-0.5px}
 .roo{position:absolute;right:120px;top:50px;height:530px}
 .roo svg{height:100%;width:auto;display:block}
</style></head><body>
 <div class="text"><h1>joey</h1><p>Sua voz, suas tarefas.<br>Simples e rápido.</p></div>
 <div class="roo">${joey}</div>
</body></html>`;

(async () => {
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await tab.setContent(page, { waitUntil: 'networkidle' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: path.join(root, 'public/og.png') });
  await browser.close();
})();
