// Renders the old Step Up icons (public/icons). The Joey social image now comes from scripts/og-image.cjs.
// Usage: node scripts/brand-assets.cjs public   (needs Playwright with Chromium installed)
const { chromium } = require('playwright');
const out = process.argv[2];
const mark = (fill, top) =>
  `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><rect x="3" y="19" width="7.5" height="10" rx="2.5" fill="${fill}"/><rect x="12.25" y="12" width="7.5" height="17" rx="2.5" fill="${fill}"/><rect x="21.5" y="4" width="7.5" height="25" rx="2.5" fill="${top}"/></svg>`;
const icon = (
  size,
  inset,
  radius,
) => `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;background:#B0532F;border-radius:${radius}px;display:grid;place-items:center">
  <div style="width:${size - inset * 2}px;height:${size - inset * 2}px">${mark('#FBF6EF', '#FBF6EF')}</div></div></body></html>`;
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
  await browser.close();
})();
