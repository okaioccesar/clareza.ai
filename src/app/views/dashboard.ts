/** "Painel": progress over time, consistency and where the effort goes. */
import { dateKey } from '../../core/dates.ts';
import {
  byArea,
  byPeriod,
  byWeekday,
  dailyCompletions,
  heatmap,
  onTimeRate,
  overview,
  describeChange,
  PERIODS,
  streak,
  weeklyComparison,
} from '../../core/stats.ts';
import { html, type Raw } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { find, store } from '../store.ts';
import { ui } from '../ui.ts';
import { decimal } from '../format.ts';
import { pageHeading } from '../components/common.ts';
import { barChart, heatmapChart, meterList } from '../components/charts.ts';
import { paletteKey } from '../../core/palette.ts';

const RANGES = [7, 14, 30, 90] as const;
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const SHORT_WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function kpi(symbol: IconName, label: string, value: string, detail: Raw | string, tone = ''): Raw {
  return html`<section class="kpi ${tone}">
    <span class="kpi-icon">${icon(symbol)}</span>
    <span class="kpi-label">${label}</span>
    <strong class="kpi-value">${value}</strong>
    <span class="kpi-detail">${detail}</span>
  </section>`;
}

function changeBadge(current: number, previous: number): Raw {
  const { direction, text } = describeChange(current, previous);
  return direction === 'none' ? html`${text}` : html`<span class="trend ${direction}">${text}</span>`;
}

/**
 * Areas as a ranked list with bars (Pedido 030, item 5): easier to read than a donut whose
 * slices share close greens. Each row keeps the area's own dot color.
 */
function areaBars(rows: { label: string; value: number; color: string }[]): Raw {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  return html`<ul class="area-bars legend-list">
    ${rows.map(
      (r) =>
        html`<li class="area-${r.color}">
          <span class="area-bar-label"><i class="dot ${r.color}"></i><span>${r.label}</span></span>
          <span class="meter-track"><i style="width:${Math.round((r.value / max) * 100)}%"></i></span>
          <strong>${r.value}</strong>
          <span class="small muted area-bar-share">${Math.round((r.value / total) * 100)}%</span>
        </li>`,
    )}
  </ul>`;
}

export function dashboardView(): Raw {
  const data = store.data;
  const today = dateKey();
  const range = ui.statsRange;
  const days = dailyCompletions(data, range, today);
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const week = weeklyComparison(data, today);
  const series = streak(data, today);
  const punctual = onTimeRate(data, 30, today);
  const open = overview(data, today);
  const areas = byArea(data, 30, today);
  const periods = byPeriod(data, 30, today);
  const weekdays = byWeekday(data, 56, today);
  const bestDay = weekdays.indexOf(Math.max(...weekdays));
  const bestPeriod = periods.indexOf(Math.max(...periods));
  const hasHistory = data.tasks.some((t) => t.done && t.completedAt);

  const slices = areas.slice(0, 6).map(({ areaId, count }) => {
    const area = find.area(areaId);
    return { label: area?.title ?? 'Sem área', value: count, color: area ? paletteKey(area.color) : 'none' };
  });

  return html`${pageHeading(
      '',
      'Seu progresso, em números.',
      hasHistory
        ? 'Cada tarefa concluída conta. Veja o ritmo, a constância e onde está seu esforço.'
        : 'Conclua tarefas e o painel começa a mostrar seu ritmo.',
    )}
    <div class="kpis">
      ${kpi('check', 'Concluídas em 7 dias', String(week.current), changeBadge(week.current, week.previous), 'brand')}
      ${kpi('flame', 'Sequência', `${series.current} ${series.current === 1 ? 'dia' : 'dias'}`, `melhor: ${series.best} ${series.best === 1 ? 'dia' : 'dias'}`)}
      ${kpi('target', 'No prazo (30 dias)', punctual === null ? '—' : `${punctual}%`, punctual === null ? 'nenhuma tarefa com prazo concluída' : 'das tarefas com prazo')}
      ${kpi('list', 'Em aberto', String(open.open), open.late ? html`<span class="trend down">${open.late} atrasada${open.late === 1 ? '' : 's'}</span>` : `${open.upcoming} nos próximos 7 dias`)}
    </div>

    <section class="panel chart-panel">
      <div class="section-heading">
        <div>
          <h2>Tarefas concluídas</h2>
          <p class="small muted">${total} em ${range} dias · média de ${decimal(total / range)} por dia</p>
        </div>
        <div class="segmented" role="group" aria-label="Período">
          ${RANGES.map((r) => html`<button type="button" data-action="stats-range" data-range="${r}" aria-pressed="${r === range}">${r}d</button>`)}
        </div>
      </div>
      ${barChart(days, today, 'Tarefas concluídas por dia', window.matchMedia?.('(max-width: 760px)').matches)}
      <p class="chart-legend">
        <span class="legend-swatch bar"></span>Concluídas<span class="legend-swatch today"></span>Hoje<span
          class="legend-swatch average"
        ></span
        >Média
      </p>
    </section>

    <div class="dashboard-grid">
      <section class="panel">
        <div class="section-heading">
          <div>
            <h2>Constância</h2>
            <p class="small muted">Últimas 16 semanas</p>
          </div>
        </div>
        <div class="heatmap-wrap">${heatmapChart(heatmap(data, 16, today), 'Constância')}</div>
        <p class="chart-legend">
          Menos<span class="legend-cell l0"></span><span class="legend-cell l1"></span
          ><span class="legend-cell l2"></span><span class="legend-cell l3"></span
          ><span class="legend-cell l4"></span>Mais
        </p>
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <h2>Por área da vida</h2>
            <p class="small muted">Concluídas nos últimos 30 dias</p>
          </div>
        </div>
        ${
          slices.length
            ? areaBars(slices)
            : html`<p class="muted chart-empty">As áreas aparecem aqui quando você concluir tarefas ligadas a elas.</p>`
        }
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <h2>Quando você rende mais</h2>
            <p class="small muted">Horário das conclusões, 30 dias</p>
          </div>
        </div>
        ${meterList(PERIODS.map((label, i) => ({ label, value: periods[i]!, highlight: hasHistory && i === bestPeriod && periods[i]! > 0 })))}
        ${
          hasHistory && periods[bestPeriod]! > 0
            ? html`<p class="insight">
                ${icon('sparkle')}<span
                  >Seu melhor período é <strong>${PERIODS[bestPeriod]!.toLowerCase()}</strong>.</span
                >
              </p>`
            : ''
        }
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <h2>Dias da semana</h2>
            <p class="small muted">Últimas 8 semanas</p>
          </div>
        </div>
        ${meterList([1, 2, 3, 4, 5, 6, 0].map((d) => ({ label: SHORT_WEEKDAYS[d]!, value: weekdays[d]!, highlight: hasHistory && d === bestDay && weekdays[d]! > 0 })))}
        ${hasHistory && weekdays[bestDay]! > 0 ? html`<p class="insight">${icon('sparkle')}<span>${WEEKDAYS[bestDay]} é o seu dia mais produtivo.</span></p>` : ''}
      </section>
    </div>`;
}
