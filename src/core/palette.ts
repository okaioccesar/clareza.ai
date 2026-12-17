/**
 * Joey palette for projects, areas and money categories (Pedido 030, item 6; Branco Puro,
 * Pedido 045).
 *
 * Saved data is never rewritten here: a color outside the palette (an old gold, lime or terracotta,
 * a custom hex from the color picker, a name from an import) is only mapped to the closest Joey
 * tone when it is SHOWN. Branco Puro has no color at all: the tones are greys, from near-black to
 * light grey (the dark theme shows them inverted, see views.css [data-cat]).
 */
import { COLORS, type Color } from './model.ts';

/** Money category greys (hex, saved as-is), from #1a1a1a to #b5b5b5. */
export const CATEGORY_PALETTE = [
  '#1a1a1a',
  '#363636',
  '#4f4f4f',
  '#666666',
  '#7d7d7d',
  '#8f8f8f',
  '#a3a3a3',
  '#b5b5b5',
] as const;

/** "Outros": the lightest grey. */
export const NEUTRAL = '#b5b5b5';

/** Color names that older versions or imports may carry. */
const NAMED: Record<string, Color> = {
  lima: 'green',
  lime: 'green',
  terracota: 'rose',
  terracotta: 'rose',
  tijolo: 'rose',
  vinho: 'rose',
  wine: 'rose',
  verde: 'green',
  oliva: 'green',
  olive: 'green',
  teal: 'purple',
  cyan: 'purple',
  mint: 'purple',
  menta: 'purple',
  salvia: 'purple',
  sálvia: 'purple',
  sage: 'purple',
  indigo: 'blue',
  violet: 'rose',
  sky: 'blue',
  yellow: 'orange',
  amber: 'orange',
  ambar: 'orange',
  mostarda: 'orange',
  dourado: 'orange',
  gold: 'orange',
  brown: 'orange',
  red: 'rose',
  pink: 'rose',
  coral: 'rose',
  argila: 'rose',
  gray: 'blue',
  grey: 'blue',
  slate: 'blue',
  ardosia: 'blue',
  ardósia: 'blue',
};

/**
 * Older palettes, 14 tones each, in the same order (gold/terracotta/orange, olive, sand, brick, dark
 * sage, light sage, wine, dark slate, stone, moss, dark wine, slate, bronze, neutral). A saved old tone
 * is shown as the grey of the same position in OLD_TO_GREY.
 */
const OLD_PALETTES = [
  // Lime era.
  ['#e0662a', '#6cc800', '#c9a45c', '#b5532d', '#2f9467', '#5fc9a0', '#f0846a', '#c08a00', '#85877e', '#5f7d4a', '#c8412b', '#4f8a00', '#7cb518', '#9a9c93'],
  // Terracota Neutro (Pedido 039).
  ['#c0603a', '#6b7a2e', '#d39a6a', '#9c3f2c', '#5e7f66', '#8fa58a', '#b5656a', '#c8962e', '#8d8479', '#4f5e33', '#7d4a52', '#66737d', '#a0782a', '#9a9089'],
  // Grafite Dourado (Pedido 041).
  ['#b08a3e', '#6b7a3a', '#c2a878', '#8e3b36', '#5e7a64', '#93a88f', '#8e4a52', '#4e5a63', '#8c8880', '#4f5a33', '#6e3a40', '#6b7782', '#8a6a2a', '#9a9893'],
];
/** Position in an old palette → index in CATEGORY_PALETTE (same role as the default categories). */
const OLD_TO_GREY = [0, 2, 4, 1, 3, 6, 5, 2, 4, 1, 3, 0, 3, 7];

/**
 * Reference hues for the five category keys, used only to MAP a saved hex to a key (order of COLORS:
 * slate, olive, gold, wine, sage). What is shown for each key is a grey from tokens.css.
 */
const KEY_TONES: Record<Color, string> = {
  blue: '#66727c',
  green: '#6b7a3a',
  orange: '#b08a3e',
  rose: '#8e4a52',
  purple: '#5f8a68',
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function rgb(hex: string): [number, number, number] {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** Hue (0–360), saturation and lightness (0–1). */
function hsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

/**
 * Blue and purple hues are first turned to their Joey counterpart (blue → sage, purple → wine),
 * then the closest tone wins. Against the grey palette this means the closest lightness.
 */
function closest(hex: string, tones: readonly string[]): string {
  let [h, s, l] = hsl(hex);
  if (s >= 0.15) {
    if (h >= 190 && h < 260)
      h = 137; // blue → sage
    else if (h >= 260 && h < 330) h = 357; // purple/magenta → wine
  }
  let best = tones[0]!;
  let score = Infinity;
  for (const tone of tones) {
    const [th, ts, tl] = hsl(tone);
    const greyish = s < 0.15 || ts < 0.15;
    const dh = greyish ? (s < 0.15 && ts < 0.15 ? 0 : 1) : Math.min(Math.abs(h - th), 360 - Math.abs(h - th)) / 180;
    const value = dh * 4 + Math.abs(s - ts) + Math.abs(l - tl) * 1.5;
    if (value < score) [best, score] = [tone, value];
  }
  return best;
}

/** The category key to SHOW for any saved value (keys pass through; the rest is mapped). */
export function paletteKey(value: unknown): Color {
  if (COLORS.includes(value as Color)) return value as Color;
  if (typeof value !== 'string') return 'blue';
  const name = value.trim().toLowerCase();
  if (NAMED[name]) return NAMED[name];
  if (!HEX.test(name)) return 'blue';
  const tone = closest(name, Object.values(KEY_TONES));
  return (Object.keys(KEY_TONES) as Color[]).find((key) => KEY_TONES[key] === tone)!;
}

/** The hex to SHOW for a money category color: palette tones pass through, anything else is mapped. */
export function paletteHex(value: unknown): string {
  if (typeof value !== 'string' || !HEX.test(value.trim())) return NEUTRAL;
  const hex = value.trim().toLowerCase();
  if ((CATEGORY_PALETTE as readonly string[]).includes(hex)) return hex;
  for (const old of OLD_PALETTES) {
    const index = old.indexOf(hex);
    if (index >= 0) return CATEGORY_PALETTE[OLD_TO_GREY[index]!]!;
  }
  return closest(hex, CATEGORY_PALETTE);
}

/** True for a blue or purple tone (used by tests to prove nothing blue is shown). */
export function isBlueOrPurple(hex: string): boolean {
  const [h, s] = hsl(hex);
  return s >= 0.15 && h >= 190 && h < 330;
}

/**
 * Display keys without collisions (Pedido 036, item 1). Items keep their order (the order of the
 * areas, or of the projects); the first one to land on a tone keeps it and a later one that maps
 * to the same tone moves to the next free tone of the palette. Only for SHOWING: the saved color
 * is untouched. With more items than tones, the extra ones keep their mapped tone.
 */
export function distinctKeys(items: readonly { id: string; color?: unknown }[]): Map<string, Color> {
  const used = new Set<Color>();
  const result = new Map<string, Color>();
  for (const item of items) {
    let key = paletteKey(item.color);
    if (used.has(key)) {
      const start = COLORS.indexOf(key);
      const free = COLORS.map((_, i) => COLORS[(start + i + 1) % COLORS.length]!).find((c) => !used.has(c));
      if (free) key = free;
    }
    used.add(key);
    result.set(item.id, key);
  }
  return result;
}
