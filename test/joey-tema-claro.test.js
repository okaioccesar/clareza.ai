// Pedido 032: the light theme is light everywhere (side bar, bottom bar, toasts) and readable.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tokens = fs.readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const layout = fs.readFileSync(new URL('../src/styles/layout.css', import.meta.url), 'utf8');
const components = fs.readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');

/** The tokens of one block: the light :root (first) or the dark theme (second). */
function block(index) {
  const parts = tokens.split(/^:root\[data-theme='dark'\]/m);
  const source = index === 0 ? parts[0] : parts[1];
  return Object.fromEntries([...source.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
}

function luminance(hex) {
  const [r, g, b] = hex
    .replace('#', '')
    .match(/../g)
    .map((c) => parseInt(c, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => m - n);
  return (y + 0.05) / (x + 0.05);
};

/** The CSS rule for a selector (first match). */
const rule = (css, selector) => css.slice(css.indexOf(selector + ' {')).split('}')[0];

test('tema claro: barra lateral e navegação inferior claras, com tokens que mudam com o tema', () => {
  const light = block(0);
  const dark = block(1);
  assert.ok(luminance(light['--rail']) > 0.8, 'lateral clara no tema claro');
  assert.ok(luminance(dark['--rail']) < 0.05, 'lateral continua escura no tema escuro');
  assert.ok(contrast(light['--rail-text'], light['--rail']) >= 4.5, 'texto da lateral legível');
  assert.match(rule(layout, '.sidebar'), /background: var\(--rail\)/);
  assert.match(layout, /\.tabbar \{[^}]*background: var\(--rail\)/);
  // No fixed white-on-dark translucency left in the rail: everything goes through tokens.
  assert.doesNotMatch(layout.slice(0, layout.indexOf('.sidebar-backdrop')), /rgb\(255 255 255/);
  assert.match(rule(components, '.toast'), /background: var\(--toast-bg\)/);
  assert.ok(luminance(light['--toast-bg']) > 0.8, 'toast claro no tema claro');
});

test('Grafite Dourado: textos com contraste AA e texto legível sobre o dourado', () => {
  const light = block(0);
  const dark = block(1);
  for (const name of ['--muted', '--faint', '--text-2', '--link', '--terra-strong', '--danger', '--warning', '--late'])
    for (const surface of ['--bg', '--surface', '--surface-2'])
      assert.ok(
        contrast(light[name], light[surface]) >= 4.5,
        `${name} sobre ${surface}: ${contrast(light[name], light[surface]).toFixed(2)}`,
      );
  for (const name of ['--text', '--muted', '--faint', '--link', '--terra-strong', '--late'])
    for (const surface of ['--bg', '--surface', '--surface-2'])
      assert.ok(contrast(dark[name], dark[surface]) >= 4.5, `escuro: ${name} sobre ${surface}`);
  for (const theme of [light, dark]) {
    assert.ok(contrast(theme['--on-terra'], theme['--terra']) >= 4.5, 'texto sobre o botão dourado');
    assert.ok(contrast(theme['--accent-text'], theme['--accent']) >= 4.5, 'botão principal');
    assert.ok(contrast(theme['--chip-on-text'], theme['--chip-on-bg']) >= 4.5, 'filtro selecionado');
    assert.ok(contrast(theme['--bar'], theme['--border']) >= 3, 'barra fina visível');
  }
  assert.equal(light['--bg'], '#ffffff', 'fundo branco puro');
  assert.equal(light['--surface'], '#ffffff', 'cartões brancos');
  assert.equal(dark['--bg'], '#161616');
  assert.equal(light['--text'], '#1f1f1d', 'texto grafite');
  assert.equal(light['--accent'], '#b08a3e', 'dourado fosco');
  assert.equal(dark['--accent'], '#c9a55a');
  // Dark pair is neutral graphite, not brown: red, green and blue channels within 6 of each other.
  for (const name of ['--bg', '--bg-sunken', '--surface', '--surface-2', '--border', '--rail']) {
    const [r, g, b] = dark[name].replace('#', '').match(/../g).map((c) => parseInt(c, 16));
    assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 6, `escuro sem marrom: ${name} ${dark[name]}`);
  }
});

test('sem neon: nenhum lima nos estilos, tokens nem paleta', () => {
  const styles = ['tokens', 'base', 'components', 'layout', 'views', 'landing']
    .map((name) => fs.readFileSync(new URL(`../src/styles/${name}.css`, import.meta.url), 'utf8'))
    .join('\n');
  const palette = fs.readFileSync(new URL('../src/core/palette.ts', import.meta.url), 'utf8');
  const beforeOld = palette.slice(0, palette.indexOf('const OLD_PALETTE'));
  for (const lime of ['b4ff00', 'c6ff3d', '6cc800', '7cb518', '4f8a00', '3e6e00', 'c6f24e'])
    assert.doesNotMatch(styles + beforeOld, new RegExp(lime, 'i'), lime);
  assert.doesNotMatch(styles, /--volt/);
});

test('sem terracota: nenhum tom do tema anterior nos estilos, paleta, páginas, ícones e scripts', () => {
  const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const files = [
    ...['tokens', 'base', 'components', 'layout', 'views', 'landing'].map((name) => `src/styles/${name}.css`),
    'src/index.html',
    'src/privacidade.html',
    'src/termos.html',
    'src/theme.ts',
    'src/core/finance.ts',
    'src/app/views/finance.ts',
    'public/favicon.svg',
    'public/manifest.webmanifest',
    'scripts/brand-assets.cjs',
    'scripts/og-image.cjs',
  ];
  const palette = read('src/core/palette.ts');
  // Old tones may only appear in the list that maps saved old colors (OLD_PALETTES).
  const current = palette.slice(0, palette.indexOf('const OLD_PALETTES'));
  for (const file of files)
    for (const terra of ['b0532f', 'c0603a', 'd98a66', 'b85a35', 'a04b2b', 'f4f1ec', '1a1614'])
      assert.doesNotMatch(read(file), new RegExp(terra, 'i'), `${terra} em ${file}`);
  for (const terra of ['b0532f', 'c0603a', 'd98a66'])
    assert.doesNotMatch(current, new RegExp(terra, 'i'), `${terra} na paleta`);
  assert.doesNotMatch(read('scripts/brand-assets.cjs'), /Step Up/i, 'gera os ícones do Joey, não os antigos');
});
