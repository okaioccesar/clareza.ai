/**
 * Small SVG charts. Each chart carries an aria-label with its numbers, and bars/cells
 * have <title> tooltips. Colors come from CSS variables, so both themes work.
 */
import type { DayCount } from '../../core/stats.ts';
import { esc, html, raw, type Raw } from '../dom.ts';
import { axisDate, decimal, shortDate, weekday } from '../format.ts';

const plural = (n: number) => `${n} ${n === 1 ? 'tarefa' : 'tarefas'}`;

/** How chart values are written: tasks by default; finance passes money formatters. */
export interface ChartFormat {
  value: (n: number) => string;
  axis: (n: number) => string;
  average: (n: number) => string;
}
const TASKS: ChartFormat = { value: plural, axis: String, average: (n) => decimal(n) };

/** A "nice" axis maximum: 1, 2, 5, 10, 20, 50… */
function niceMax(value: number): number {
  if (value <= 4) return Math.max(value, 1);
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((m) => m * power).find((m) => m >= value)!;
}

/** Vertical bars over time, with gridlines, average line and today highlighted. */
export function barChart(
  days: DayCount[],
  today: string,
  label: string,
  compact = false,
  format: ChartFormat = TASKS,
): Raw {
  // A narrower canvas on phones keeps the axis text readable once the SVG is scaled down.
  const width = compact ? 360 : 960;
  const height = compact ? 220 : 260;
  const pad = { top: 12, right: 8, bottom: 26, left: format === TASKS ? 28 : 70 };
  const max = niceMax(Math.max(...days.map((d) => d.count)));
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const slot = plotW / days.length;
  const barW = Math.max(2, Math.min(28, slot * 0.62));
  const y = (value: number) => pad.top + plotH - (value / max) * plotH;
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const average = total / days.length;
  const ticks = [0, max / 2, max].filter((t, i, all) => all.indexOf(t) === i && Number.isInteger(t));
  // Real dates on the axis ("9 dez"), spaced so they never collide, even on a phone.
  const labelEvery =
    days.length <= 7
      ? 1
      : days.length <= 14
        ? compact
          ? 3
          : 2
        : days.length <= 31
          ? compact
            ? 7
            : 5
          : compact
            ? 30
            : 15;

  const bars = days.map((d, i) => {
    const x = pad.left + i * slot + (slot - barW) / 2;
    const h = Math.max(d.count ? 3 : 0, (d.count / max) * plotH);
    const name = `${weekday(d.date)}, ${shortDate(d.date)}: ${format.value(d.count)}`;
    return `<rect class="bar ${d.date === today ? 'today' : ''}" x="${x.toFixed(1)}" y="${(pad.top + plotH - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(6, barW / 2).toFixed(1)}"><title>${name}</title></rect>`;
  });
  const labels = days
    .map((d, i) =>
      (days.length - 1 - i) % labelEvery === 0
        ? `<text class="axis" x="${(pad.left + i * slot + slot / 2).toFixed(1)}" y="${height - 8}" text-anchor="middle">${axisDate(d.date)}</text>`
        : '',
    )
    .join('');
  const grid = ticks
    .map(
      (t) =>
        `<line class="grid" x1="${pad.left}" x2="${width - pad.right}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${pad.left - 8}" y="${y(t) + 4}" text-anchor="end">${format.axis(t)}</text>`,
    )
    .join('');
  const avg = average
    ? `<line class="average" x1="${pad.left}" x2="${width - pad.right}" y1="${y(average).toFixed(1)}" y2="${y(average).toFixed(1)}"><title>Média: ${format.average(average)} por dia</title></line>`
    : '';

  return html`<svg
    class="chart bar-chart"
    viewBox="0 0 ${width} ${height}"
    role="img"
    aria-label="${label}: ${format.value(total)} em ${days.length} dias, média de ${format.average(average)} por dia"
  >
    ${raw(grid + avg + bars.join('') + labels)}
  </svg>`;
}

/** GitHub-style consistency grid: columns are weeks, rows Monday→Sunday. */
export function heatmapChart(weeks: DayCount[][], label: string): Raw {
  const cell = 14;
  const gap = 4;
  const left = 22;
  const width = left + weeks.length * (cell + gap);
  const height = 7 * (cell + gap);
  const max = Math.max(1, ...weeks.flat().map((d) => d.count));
  const level = (count: number) =>
    count < 0 ? 'future' : count === 0 ? 'l0' : `l${Math.min(4, Math.ceil((count / max) * 4))}`;
  const cells = weeks
    .flatMap((week, w) =>
      week.map(
        (d, i) =>
          `<rect class="cell ${level(d.count)}" x="${left + w * (cell + gap)}" y="${i * (cell + gap)}" width="${cell}" height="${cell}" rx="4">${d.count >= 0 ? `<title>${shortDate(d.date)}: ${plural(d.count)}</title>` : ''}</rect>`,
      ),
    )
    .join('');
  const rows = ['S', '', 'Q', '', 'S', '', 'D']
    .map((l, i) => (l ? `<text class="axis" x="0" y="${i * (cell + gap) + cell - 3}">${l}</text>` : ''))
    .join('');
  const active = weeks.flat().filter((d) => d.count > 0).length;
  return html`<svg
    class="chart heatmap"
    viewBox="0 0 ${width} ${height}"
    role="img"
    aria-label="${label}: ${active} dias com tarefas concluídas nas últimas ${weeks.length} semanas"
  >
    ${raw(rows + cells)}
  </svg>`;
}

export interface Slice {
  label: string;
  value: number;
  color: string;
}

/** Donut with the total in the middle. Colors are CSS color names or variables. */
export function donutChart(
  slices: Slice[],
  centerLabel: string,
  format: ChartFormat = TASKS,
  centerValue?: string,
): Raw {
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const arcs = slices
    .filter((s) => s.value > 0)
    .map((s) => {
      const length = (s.value / total) * circumference;
      // A small gap between slices keeps them distinguishable without relying on color alone.
      const gap = slices.length > 1 ? Math.min(3, length / 3) : 0;
      const arc = `<circle cx="70" cy="70" r="${radius}" fill="none" style="stroke:${esc(s.color)}" stroke-width="18" stroke-dasharray="${(length - gap).toFixed(2)} ${(circumference - length + gap).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 70 70)"><title>${esc(s.label)}: ${format.value(s.value)}</title></circle>`;
      offset += length;
      return arc;
    })
    .join('');
  const summary = slices.map((s) => `${s.label} ${format.value(s.value)}`).join(', ');
  return html`<svg class="chart donut" viewBox="0 0 140 140" role="img" aria-label="${centerLabel}: ${summary}">
    <circle cx="70" cy="70" r="${radius}" fill="none" class="donut-track" stroke-width="18" />
    ${raw(arcs)}
    <text
      x="70"
      y="68"
      text-anchor="middle"
      class="donut-total ${String(centerValue ?? total).length > 4 ? 'long' : ''}"
    >
      ${centerValue ?? total}
    </text>
    <text x="70" y="86" text-anchor="middle" class="axis">${centerLabel}</text>
  </svg>`;
}

/** Horizontal bars with labels and values (rendered as HTML for crisp text). */
export function meterList(items: { label: string; value: number; highlight?: boolean }[]): Raw {
  const max = Math.max(1, ...items.map((i) => i.value));
  return html`<ul class="meters">
    ${items.map(
      (item) =>
        html`<li class="${item.highlight ? 'highlight' : ''}">
          <span class="meter-label">${item.label}</span>
          <span class="meter-track"><i style="width:${Math.round((item.value / max) * 100)}%"></i></span>
          <span class="meter-value">${item.value}</span>
        </li>`,
    )}
  </ul>`;
}

/** Tiny sparkline of the last days, used on the Today screen. */
export function sparkBars(days: DayCount[], today: string): Raw {
  const max = Math.max(1, ...days.map((d) => d.count));
  const bars = days
    .map((d, i) => {
      const h = Math.max(d.count ? 4 : 2, (d.count / max) * 36);
      return `<rect class="bar ${d.date === today ? 'today' : ''}" x="${i * 14}" y="${40 - h}" width="9" height="${h}" rx="3"><title>${shortDate(d.date)}: ${plural(d.count)}</title></rect>`;
    })
    .join('');
  return html`<svg class="chart spark" viewBox="0 0 ${days.length * 14 - 5} 40" aria-hidden="true">${raw(bars)}</svg>`;
}
