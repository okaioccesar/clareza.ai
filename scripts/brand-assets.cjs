// Renders the Joey app icons in the "Grafite Dourado" theme (Pedido 041): a matte gold kangaroo
// head on soft graphite. Writes public/favicon.svg and public/icons/*.png (same names and sizes).
// The social image (public/og.png) comes from scripts/og-image.cjs.
// Usage: node scripts/brand-assets.cjs   (needs Playwright with Chromium installed)
// After changing the icons, bump "?v=joey4" (index.html, manifest, sw.js, legal pages) so phones refetch them.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const GRAPHITE = '#1F1F1D';
const GOLD = '#C9A55A';
// Joey's head (1000 units tall), the same shape the icons have used since Pedido 039.
const HEAD =
  'M172.2 993.4C172.7 984.5 173.7 982.3 183.5 968.6C226.0 909.3 245.8 855.4 252.5 780.5C254.2 761.0 254.3 756.1 253.5 743.6C249.0 679.7 249.0 679.4 249.4 641.9C250.0 588.8 252.3 573.6 265.4 539.6C272.7 520.5 272.6 520.4 240.5 501.3C170.5 459.7 123.5 411.6 81.6 338.6C24.8 239.7 -16.6 66.3 5.6 20.5C18.0 -5.1 65.4 -8.3 123.3 12.5C289.4 72.4 380.3 170.1 436.4 349.5C446.6 382.2 448.2 383.8 466.5 381.0C491.8 377.0 496.7 371.8 507.1 338.5C526.6 275.9 565.6 216.1 630.5 149.6C653.6 125.9 690.1 84.8 726.0 41.9C746.9 17.0 747.5 16.6 771.6 16.2C809.0 15.6 812.2 24.1 806.0 108.3C798.8 205.4 754.7 313.7 684.8 405.4C666.3 429.6 666.3 429.3 680.3 441.5C701.2 459.9 716.3 478.1 736.0 508.8C765.7 554.9 768.1 558.1 791.4 581.4C808.8 598.7 824.4 612.3 850.8 633.4C907.3 678.3 909.0 681.0 908.2 727.1C907.3 785.6 893.7 821.1 863.6 843.7C823.7 873.6 811.9 877.5 761.8 876.9C725.1 876.5 727.0 876.9 684.3 859.5C653.0 846.7 635.0 843.6 606.1 846.0C555.2 850.3 550.6 856.6 545.8 927.2C545.1 938.4 545.7 954.6 547.5 973.7C547.9 978.6 548.3 986.7 548.3 991.7L548.3 1000.8L360.1 1000.8L171.8 1000.8L172.2 993.4Z';

/** The icon as SVG (64x64 box). `scale` shrinks the head for the maskable safe zone. */
function svg({ radius = 0, scale = 1 } = {}) {
  const s = 0.055 * scale;
  const x = 32 - 454 * s; // the head is ~908 units wide: center it
  const y = 64 - 1000.8 * s; // the neck touches the bottom edge
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${GRAPHITE}"/><path transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(4)})" fill="${GOLD}" d="${HEAD}"/></svg>`;
}

(async () => {
  fs.writeFileSync(path.join(root, 'public/favicon.svg'), svg({ radius: 14 }));
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, size, options] of [
    ['icon-192', 192, {}],
    ['icon-512', 512, {}],
    ['icon-maskable-512', 512, { scale: 0.78 }],
    ['apple-touch-icon', 180, {}],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0">${svg(options).replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`,
    );
    await page.screenshot({ path: path.join(root, `public/icons/${name}.png`) });
  }
  await browser.close();
})();
