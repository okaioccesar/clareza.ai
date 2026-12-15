/** "Hoje": the day at a glance, quick capture and the daily notes. */
import { dateKey, weekDates } from '../../core/dates.ts';
import { dayTasks, suggestForToday, summary, type DayFilter, type Suggestion } from '../../core/day.ts';
import { describeDays, doneOn, habitStreak, habitsFor } from '../../core/habits.ts';
import { ASSET_KINDS, billsForToday, dueState, money, moneyLine, monthSummary } from '../../core/finance.ts';
import { dueRow } from './finance.ts';
import { isReviewDue, weekPriorities } from '../../core/review.ts';
import { dailyCompletions, streak } from '../../core/stats.ts';
import { html, plural, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { store } from '../store.ts';
import { ui, type TodaySection } from '../ui.ts';
import { greeting, longToday, weekday, dateLabel } from '../format.ts';
import { emptyState, linkButton, sectionHeading, type JoeyPose } from '../components/common.ts';
import { filterTasks, quickCapture, taskList, taskRow } from '../components/tasks.ts';
import { projectCard } from '../components/cards.ts';
import { profile } from '../session.ts';

const EMPTY: Record<DayFilter, [string, string, JoeyPose]> = {
  today: ['Um dia livre para começar.', 'Toque no botão e fale, ou escreva abaixo. Eu coloco no dia certo.', 'sentado'],
  focus: ['O que merece sua atenção?', 'Fixe uma tarefa com o alfinete e ela aparece aqui.', 'em-pe'],
  late: ['Prazos em dia.', 'Nada atrasado. Bom trabalho!', 'pulando'],
  done: ['Tudo que você concluir aparece aqui.', 'Cada passo conta.', 'sentado'],
};

/** Every task of the day is done: Joey jumps. */
const DAY_DONE: [string, string, JoeyPose] = ['Dia concluído!', 'Você deu mais um pulo hoje.', 'pulando'];

/** How many tasks the minimal "Hoje" shows before "ver todas". */
const TOP = 3;

function emptyDay(filter: DayFilter, stats: ReturnType<typeof summary>): Raw {
  const [title, text, mood] = filter === 'today' && stats.total > 0 && !stats.open ? DAY_DONE : EMPTY[filter];
  return emptyState(title, text, undefined, undefined, mood);
}

function weekStrip(today: string): Raw {
  return html`<div class="week-strip" aria-label="Dias desta semana">
    ${weekDates().map((date) => {
      const busy = store.data.tasks.some((t) => t.date === date && !t.done);
      return html`<button
        type="button"
        data-action="open-day"
        data-date="${date}"
        class="${date === today ? 'current' : ''} ${date < today ? 'past' : ''}"
        ${date === today ? html`aria-current="date"` : ''}
        aria-label="Abrir ${dateLabel(date)} na semana"
      >
        <span>${weekday(date)}</span><strong>${Number(date.slice(-2))}</strong><i class="${busy ? 'busy' : ''}"></i>
      </button>`;
    })}
  </div>`;
}

function headline(stats: ReturnType<typeof summary>): string {
  if (!stats.total) return 'Nada marcado para hoje. Um bom momento para planejar.';
  const parts = [plural(stats.open, 'tarefa em aberto', 'tarefas em aberto')];
  if (stats.late) parts.push(plural(stats.late, 'atrasada', 'atrasadas'));
  if (stats.done) parts.push(plural(stats.done, 'concluída', 'concluídas'));
  return parts.join(' · ');
}

const REASON: Record<Suggestion['reason'], string> = {
  doing: 'Em andamento',
  priority: 'Prioridade da semana',
  soon: '',
  milestone: 'Marco desta semana',
  high: 'Prioridade alta',
  oldest: 'Esperando há um tempo',
};

function reasonText(s: Suggestion): string {
  if (s.reason !== 'soon') return REASON[s.reason];
  if (s.days < 0) return s.days === -1 ? 'Venceu ontem' : `Venceu há ${-s.days} dias`;
  return s.days === 1 ? 'Vence amanhã' : `Vence em ${s.days} dias`;
}

function habitsPanel(today: string): Raw {
  const data = store.data;
  const habits = habitsFor(data.habits, today);
  const total = data.habits.filter((h) => !h.archived).length;
  if (!total)
    return html`<section class="panel habits-panel empty" aria-labelledby="habits-heading">
      <div class="section-heading"><h2 id="habits-heading">Hábitos</h2></div>
      <p class="small muted">
        Leitura, treino, oração… Marque o que fez hoje e a sequência cresce. Diferente de tarefa, hábito não acumula
        atraso: um dia sem marcar só zera a sequência.
      </p>
      <button type="button" class="button secondary" data-action="habit-new">${icon('plus')}Criar hábito</button>
    </section>`;
  const done = habits.filter((h) => doneOn(h, today)).length;
  return html`<section class="panel habits-panel" aria-labelledby="habits-heading">
    <div class="section-heading">
      <h2 id="habits-heading">Hábitos de hoje <span class="count">${done}/${habits.length}</span></h2>
      <button type="button" class="text-button" data-action="habit-new">${icon('plus')}Hábito</button>
    </div>
    ${
      habits.length
        ? html`<ul class="habit-list">
            ${habits.map((h) => {
              const checked = doneOn(h, today);
              const series = habitStreak(h, today);
              return html`<li class="habit ${checked ? 'done' : ''}" style="--habit:var(--${h.color})">
                <button
                  type="button"
                  class="habit-check"
                  data-action="habit-toggle"
                  data-id="${h.id}"
                  aria-pressed="${checked}"
                  aria-label="${checked ? 'Desmarcar' : 'Marcar'} ${h.title} hoje"
                >
                  ${icon('check')}
                </button>
                <button type="button" class="habit-main" data-action="habit-edit" data-id="${h.id}">
                  <strong>${h.title}</strong>
                  <small>${describeDays(h.days)} · ${series.week.done}/${series.week.planned} na semana</small>
                </button>
                <span
                  class="habit-streak ${series.current ? 'active' : ''}"
                  title="Recorde: ${plural(series.best, 'dia', 'dias')}"
                  >${icon('flame')}${series.current}</span
                >
              </li>`;
            })}
          </ul>`
        : html`<p class="small muted">Nenhum hábito planejado para hoje. Aproveite o descanso.</p>`
    }
  </section>`;
}

function suggestionsPanel(today: string, openToday: number, priorities: string[]): Raw {
  if (openToday >= 5) return html``;
  const suggestions = suggestForToday(store.data, today, 5 - openToday, priorities);
  if (!suggestions.length) return html``;
  return html`<section class="panel suggestions" aria-labelledby="suggestions-heading">
    <div class="section-heading">
      <h2 id="suggestions-heading">${openToday ? 'Para completar o dia' : 'Sugestões para hoje'}</h2>
      <button
        type="button"
        class="text-button"
        data-action="plan-all"
        data-ids="${suggestions.map((s) => s.task.id).join()}"
      >
        Trazer todas${icon('arrow')}
      </button>
    </div>
    <p class="small muted">Montei a partir dos seus prazos, prioridades e do que está em andamento.</p>
    <ul class="suggestion-list">
      ${suggestions.map(
        (s) =>
          html`<li>
            <button type="button" class="suggestion-main" data-action="edit-task" data-id="${s.task.id}">
              <strong>${s.task.title}</strong
              ><small class="${s.days < 0 && s.reason === 'soon' ? 'late' : ''}">${reasonText(s)}</small>
            </button>
            <button type="button" class="button secondary small-button" data-action="plan-today" data-id="${s.task.id}">
              Hoje
            </button>
          </li>`,
      )}
    </ul>
  </section>`;
}

/** Money on "Hoje": the month's in and out and what is due. The balance is only in the top line. */
function moneyPanel(today: string): Raw {
  const finance = store.data.finance;
  const assets = finance.accounts.filter((a) => !a.archived && ASSET_KINDS.includes(a.kind));
  const { upcoming, urgent } = billsForToday(finance, today);
  if (!assets.length && !upcoming.length) return html``;
  const month = monthSummary(finance, today.slice(0, 7));
  // Late and today/tomorrow first; when nothing is urgent, at least the next one.
  const due = urgent.length ? urgent : upcoming.slice(0, 1);
  const stat = (label: string, value: number, tone = '') =>
    html`<div><span class="small muted">${label}</span><strong class="${tone}">${money(value)}</strong></div>`;
  return html`<section class="panel money-today" aria-labelledby="money-today-heading">
    ${sectionHeading('Dinheiro', linkButton('Abrir', 'finance'))}
    <div class="money-today-stats">
      ${stat('Entrou no mês', month.income, 'positive')} ${stat('Saiu no mês', month.expenses)}
    </div>
    ${
      due.length
        ? html`${urgent.length ? '' : html`<p class="small muted money-next">Próximo vencimento</p>`}
            <ul class="bills">
              ${due.map((d) => dueRow(d, today))}
            </ul>`
        : html`<p class="small muted">Nenhum vencimento nos próximos 60 dias.</p>`
    }
  </section>`;
}

/** "Hoje" or "dia 18" (or "dia 5/1" in another month) for the money line. */
function dueDay(due: string, today: string): string {
  const state = dueState(due, today);
  if (state === 'overdue') return 'atrasada';
  if (state === 'today') return 'hoje';
  if (state === 'tomorrow') return 'amanhã';
  const [, month, day] = due.split('-').map(Number);
  return due.slice(0, 7) === today.slice(0, 7) ? `dia ${day}` : `dia ${day}/${month}`;
}

/** One calm line under the day's summary (seen without scrolling): available money and the next bill. Red only when it is due today or late. */
function moneyLineRow(today: string): Raw {
  const line = moneyLine(store.data.finance, today);
  if (!line) return html``;
  const parts: Raw[] = [];
  if (line.available !== null)
    parts.push(html`<span>Disponível <strong class="money">${money(line.available)}</strong></span>`);
  if (line.next)
    parts.push(
      html`<span class="${line.alert ? 'money-line-alert' : ''}"
        >Próxima conta: ${line.next.title} ${dueDay(line.next.due, today)}</span
      >`,
    );
  return html`<button
    type="button"
    class="money-line"
    data-action="nav"
    data-view="finance"
    aria-label="Abrir Dinheiro"
  >
    ${parts}
  </button>`;
}

/** One calm line about the rhythm (replaces the streak card and its mini chart); opens the Painel. */
function rhythmLine(days: number, week: number, where = 'rhythm-top'): Raw {
  if (!days && !week) return html``;
  const parts: string[] = [];
  if (days) parts.push(days === 1 ? '1 dia seguido' : `${days} dias seguidos`);
  parts.push(`${week === 1 ? '1 tarefa concluída' : `${week} tarefas concluídas`} nos últimos 7 dias`);
  return html`<button
    type="button"
    class="rhythm-line ${where} ${days ? 'active' : ''}"
    data-action="nav"
    data-view="dashboard"
    aria-label="Abrir painel: ${parts.join(', ')}"
  >
    ${icon('flame')}<span>${parts.join(' · ')}</span>
  </button>`;
}

/** Phone only (CSS): a tappable header that opens or closes one section of "Mais do seu dia". */
function sectionToggle(key: TodaySection, title: string): Raw {
  const open = ui.todaySections[key];
  return html`<button
    type="button"
    class="section-toggle"
    data-action="today-section"
    data-section="${key}"
    aria-expanded="${String(open)}"
    aria-controls="today-section-${key}"
  >
    <span>${title}</span>${icon('chevron')}
  </button>`;
}

export function todayView(): Raw {
  const data = store.data;
  const today = dateKey();
  const stats = summary(data, today);
  const tasks = filterTasks(dayTasks(data, ui.dayFilter, today), ui.dayFilter === 'done' ? 'done' : 'open');
  const shown = ui.dayShowAll ? tasks : tasks.slice(0, TOP);
  const priorities = weekPriorities(data, today);
  const projects = data.projects.filter((p) => !p.archived).slice(0, 3);
  const name = profile.firstName;
  const filters: [DayFilter, string, number][] = [
    ['today', 'Todas', stats.open],
    ['focus', 'Fixadas', stats.focus],
    ['late', 'Atrasadas', stats.late],
    ['done', 'Concluídas', stats.done],
  ];

  const series = streak(data, today);
  const recent = dailyCompletions(data, 7, today);
  const weekTotal = recent.reduce((sum, d) => sum + d.count, 0);

  const assistant = html`<button type="button" class="joey-action" data-action="day-assistant">
    <span class="joey-action-face" aria-hidden="true">${icon('joey')}</span
    ><span><strong>Organizar meu dia com o Joey</strong><small>Ele sugere a ordem e o que dá para hoje</small></span
    >${icon('arrow')}
  </button>`;

  return html`<div class="today-grid">
    <div class="today-main">
      <header class="today-hero">
        <p class="eyebrow">${longToday()}</p>
        <h1>${greeting()}${name ? `, ${name}` : ''}.</h1>
        <p class="hero-sub">Pronto para começar?</p>
        <p class="lead">${headline(stats)}</p>
        ${moneyLineRow(today)}
        ${
          stats.total
            ? html`<div class="day-progress-row">
                <div
                  class="day-progress"
                  role="progressbar"
                  aria-label="Progresso de hoje"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow="${stats.percent}"
                >
                  <i style="width:${stats.percent}%"></i>
                </div>
                <span class="day-progress-label">${stats.percent}% do dia</span>
              </div>`
            : ''
        }
        ${rhythmLine(series.current, weekTotal)}
      </header>
      <section class="today-tasks" aria-labelledby="tasks-heading">
        <div class="section-heading">
          <h2 id="tasks-heading">${ui.dayFilter === 'today' ? 'O que importa hoje' : 'Na sua mesa'}</h2>
          ${
            tasks.length > TOP
              ? html`<button
                  type="button"
                  class="text-button"
                  data-action="day-all"
                  aria-expanded="${String(ui.dayShowAll)}"
                >
                  ${ui.dayShowAll ? 'Ver só as 3' : `Ver todas (${tasks.length})`}
                </button>`
              : linkButton('Todas as tarefas', 'all')
          }
        </div>
        <div class="day-results">${taskList(shown, emptyDay(ui.dayFilter, stats))}</div>
        ${quickCapture(undefined, true)}
        <div class="tabs" role="group" aria-label="Filtrar tarefas do dia">
          ${filters.map(
            ([key, label, count]) =>
              html`<button
                type="button"
                data-day-filter="${key}"
                data-focus-key="day-filter-${key}"
                aria-pressed="${ui.dayFilter === key}"
              >
                ${label}<span class="count">${count}</span>
              </button>`,
          )}
        </div>
      </section>
      <section class="today-more" aria-labelledby="today-more-heading">
        <h2 id="today-more-heading" class="today-more-title">Mais do seu dia</h2>
        ${assistant}
        <section class="week-block" aria-label="Sua semana">
          <h2 class="today-block-title">Sua semana</h2>
          ${weekStrip(today)} ${rhythmLine(series.current, weekTotal, 'rhythm-more')}
        </section>
        ${
          isReviewDue(data, today)
            ? html`<section class="callout">
                <span class="callout-icon">${icon('sparkle')}</span>
                <div>
                  <strong>Hora de revisar a semana</strong>
                  <p>Veja o que você concluiu, reorganize o que ficou e escolha três prioridades.</p>
                </div>
                <button type="button" class="button primary" data-action="nav" data-view="review">
                  Começar revisão
                </button>
              </section>`
            : ''
        }
        ${
          priorities.length
            ? html`<section class="panel priorities" aria-labelledby="priorities-heading">
                ${sectionHeading('Prioridades da semana', linkButton('Revisão', 'review'))}
                <div class="task-list">${priorities.map(taskRow)}</div>
              </section>`
            : ''
        }
        ${habitsPanel(today)}
        ${suggestionsPanel(
          today,
          stats.open,
          priorities.map((t) => t.id),
        )}
      </section>
    </div>
    <aside class="column-side today-side" aria-label="Apoio do dia">
      ${moneyPanel(today)}
      <button
        type="button"
        class="today-extra-toggle"
        data-action="today-extra"
        aria-expanded="${String(ui.todayExtra)}"
        aria-controls="today-extra"
      >
        ${ui.todayExtra ? 'Mostrar menos' : 'Mostrar mais'}<small>Intenção, rascunho, projetos</small>${icon('chevron')}
      </button>
      <div id="today-extra" class="today-extra ${ui.todayExtra ? 'open' : ''}">
        <section class="panel note-panel collapsible ${ui.todaySections.note ? 'open' : ''}">
          ${sectionToggle('note', 'Intenção do dia')}
          <div class="section-body" id="today-section-note">
            <label for="daily-note"
              ><h2>Intenção do dia</h2>
              <span class="small muted">O que faria hoje valer a pena?</span></label
            >
            <textarea id="daily-note" class="note" maxlength="5000" placeholder="Hoje, quero dar atenção a…">
${data.daily[today] || ''}</textarea>
          </div>
        </section>
        <section class="panel note-panel collapsible ${ui.todaySections.scratch ? 'open' : ''}">
          ${sectionToggle('scratch', 'Rascunho')}
          <div class="section-body" id="today-section-scratch">
            <label for="scratch"
              ><h2>Rascunho</h2>
              <span class="small muted">Tire da cabeça. Organize depois.</span></label
            >
            <textarea id="scratch" class="note" maxlength="20000" placeholder="Uma ideia, um lembrete, qualquer coisa…">
${data.scratch}</textarea>
            <div class="button-row">
              <button type="button" class="text-button" data-action="scratch-task">Virar tarefa${icon('arrow')}</button
              ><button type="button" class="text-button" data-action="scratch-page">
                Virar página${icon('arrow')}
              </button>
            </div>
          </div>
        </section>
        <section class="panel collapsible ${ui.todaySections.projects ? 'open' : ''}">
          ${sectionToggle('projects', 'Projetos')}
          <div class="section-body" id="today-section-projects">
            ${sectionHeading('Projetos', linkButton('Ver todos', 'projects'))}
            ${
              projects.length
                ? html`<div class="mini-projects">${projects.map(projectCard)}</div>`
                : html`<button type="button" class="tile tile-new" data-action="new-project">
                    ${icon('plus')}<span class="tile-title">Comece um projeto</span
                    ><span class="tile-text">Reúna tarefas e notas em torno de um objetivo.</span>
                  </button>`
            }
          </div>
        </section>
      </div>
    </aside>
  </div>`;
}
