/** "Hoje": the day at a glance, quick capture and the daily notes. */
import { dateKey, weekDates } from '../../core/dates.ts';
import { dayTasks, suggestForToday, summary, type DayFilter, type Suggestion } from '../../core/day.ts';
import { describeDays, doneOn, habitStreak, habitsFor } from '../../core/habits.ts';
import { ASSET_KINDS, balance, dueState, money, moneyLine, monthSummary, overview, upcomingBills } from '../../core/finance.ts';
import { dueRow } from './finance.ts';
import { isReviewDue, weekPriorities } from '../../core/review.ts';
import { dailyCompletions, streak } from '../../core/stats.ts';
import { sparkBars } from '../components/charts.ts';
import { html, plural, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { store } from '../store.ts';
import { ui } from '../ui.ts';
import { greeting, longToday, weekday, dateLabel } from '../format.ts';
import { emptyState, linkButton, sectionHeading, type JoeyPose } from '../components/common.ts';
import { speechSupported } from '../features/voice.ts';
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

function ring(percent: number): Raw {
  const circumference = 2 * Math.PI * 26;
  return html`<svg class="ring" viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="32" cy="32" r="26" class="ring-track" />
    <circle
      cx="32"
      cy="32"
      r="26"
      class="ring-value"
      stroke-dasharray="${circumference}"
      stroke-dashoffset="${circumference * (1 - percent / 100)}"
    />
  </svg>`;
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

function moneyPanel(today: string): Raw {
  const finance = store.data.finance;
  const assets = finance.accounts.filter((a) => !a.archived && ASSET_KINDS.includes(a.kind));
  const upcoming = upcomingBills(finance, today, 60);
  if (!assets.length && !upcoming.length) return html``;
  const total = overview(finance, today).available;
  const cash = assets.filter((a) => a.kind === 'cash').reduce((sum, a) => sum + balance(finance, a, today), 0);
  const income = monthSummary(finance, today.slice(0, 7)).income;
  // Late and today/tomorrow first; when nothing is urgent, at least the next one.
  const urgent = upcoming.filter((d) => ['overdue', 'today', 'tomorrow'].includes(dueState(d.due, today)));
  const due = urgent.length ? urgent : upcoming.slice(0, 1);
  const stat = (label: string, value: number, tone = '') =>
    html`<div>
      <span class="small muted">${label}</span
      ><strong class="${tone || (value < 0 ? 'negative' : '')}">${money(value)}</strong>
    </div>`;
  return html`<section class="panel money-today" aria-labelledby="money-today-heading">
    ${sectionHeading('Dinheiro', linkButton('Finanças', 'finance'))}
    <div class="money-today-stats">
      ${stat('Total disponível', total)} ${assets.some((a) => a.kind === 'cash') ? stat('Em espécie', cash) : ''}
      ${stat('Entrou no mês', income, 'positive')}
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

/** One calm line under the day's summary (above the voice button, so it is seen without scrolling): available money and the next bill. Red only when it is due today or late. */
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
  return html`<button type="button" class="money-line" data-action="nav" data-view="finance" aria-label="Abrir Dinheiro">
    ${parts.map((p, i) => html`${i ? html`<i aria-hidden="true">·</i>` : ''}${p}`)}
  </button>`;
}

/** The big lime voice button (or the typed fallback when speech recognition is unavailable). */
function voicePanel(): Raw {
  if (ui.voice === 'typing')
    return html`<form class="voice-form" id="voice-form" autocomplete="off" aria-label="Escrever tarefa">
      <label class="sr-only" for="voice-text">O que você quer lembrar?</label>
      <input
        id="voice-text"
        name="text"
        class="input"
        maxlength="300"
        required
        placeholder="Ex.: pagar luz amanhã às 9h"
      />
      <button type="submit" class="button primary">Adicionar</button>
      <button type="button" class="text-button" data-voice="cancel">Cancelar</button>
      ${speechSupported() ? '' : html`<p class="small muted">Seu navegador não reconhece voz. Escreva aqui.</p>`}
    </form>`;
  const listening = ui.voice === 'listening';
  return html`<div class="voice">
    <button
      type="button"
      class="voice-button ${listening ? 'listening' : ''}"
      data-voice="start"
      aria-pressed="${String(listening)}"
      aria-label="${listening ? 'Ouvindo. Toque para parar' : 'Toque para falar uma tarefa'}"
    >
      ${icon('mic')}<span>${listening ? 'Ouvindo…' : 'Toque para falar'}</span>
    </button>
    <p class="voice-hint">Diga “adicionar tarefa” ou “lembrete às 15h”</p>
  </div>`;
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

  return html`<div class="today-minimal">
      <header class="today-hero">
        <p class="eyebrow">Hoje · ${longToday()}</p>
        <h1>${greeting()}, <span class="hero-line">${name ? name + '.' : 'Pronto para começar?'}</span></h1>
        <p class="lead">${headline(stats)}</p>
        ${moneyLineRow(today)}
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
      </header>
      ${voicePanel()}
      <section class="today-tasks" aria-labelledby="tasks-heading">
        <div class="section-heading">
          <h2 id="tasks-heading">${ui.dayFilter === 'today' ? 'O que importa hoje' : 'Na sua mesa'}</h2>
          ${
            tasks.length > TOP
              ? html`<button type="button" class="text-button" data-action="day-all" aria-expanded="${String(ui.dayShowAll)}">
                  ${ui.dayShowAll ? 'Ver só as 3' : `Ver todas (${tasks.length})`}
                </button>`
              : linkButton('Todas as tarefas', 'all')
          }
        </div>
        <div class="day-results">${taskList(shown, emptyDay(ui.dayFilter, stats))}</div>
        ${quickCapture()}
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
    </div>
    <details class="today-more" ${ui.todayMore ? 'open' : ''}>
      <summary>Mais do seu dia <span class="small muted">hábitos, dinheiro, notas e progresso</span></summary>
      <div class="today-more-body">
        <div class="heading-actions">
          <button type="button" class="button secondary" data-action="new-task">${icon('plus')}Nova tarefa</button>
          <button type="button" class="button ghost" data-action="day-assistant">
            ${icon('joey')}Organizar meu dia com o Joey
          </button>
        </div>
        <div class="hero-stats">
          <section class="hero-stat">
            <div class="progress-ring">
              ${ring(stats.percent)}<span><strong>${stats.percent}</strong>%</span>
            </div>
            <div>
              <strong>Hoje</strong>
              <span>${stats.total ? `${stats.done} de ${stats.total} concluídas` : 'Nada concluído ainda'}</span>
            </div>
          </section>
          <section class="hero-stat streak ${series.current ? 'active' : ''}">
            <span class="streak-icon">${icon('flame')}</span>
            <div>
              <strong>${series.current} ${series.current === 1 ? 'dia' : 'dias'}</strong>
              <span>${series.current ? 'seguidos concluindo tarefas' : 'Conclua uma tarefa para começar'}</span>
            </div>
          </section>
          <button
            type="button"
            class="hero-stat spark-card"
            data-action="nav"
            data-view="dashboard"
            aria-label="Abrir painel: ${weekTotal} concluídas em 7 dias"
          >
            ${sparkBars(recent, today)}
            <div><strong>${weekTotal}</strong><span>em 7 dias · ver painel</span></div>
          </button>
        </div>
        ${weekStrip(today)}
        <div class="columns">
          <div class="column-main">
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
          </div>
          <aside class="column-side" aria-label="Apoio do dia">
            ${moneyPanel(today)}
            <section class="panel note-panel">
              <label for="daily-note"
                ><h2>Intenção do dia</h2>
                <span class="small muted">O que faria hoje valer a pena?</span></label
              >
              <textarea id="daily-note" class="note" maxlength="5000" placeholder="Hoje, quero dar atenção a…">
${data.daily[today] || ''}</textarea>
            </section>
            <section class="panel note-panel">
              <label for="scratch"
                ><h2>Rascunho</h2>
                <span class="small muted">Tire da cabeça. Organize depois.</span></label
              >
              <textarea id="scratch" class="note" maxlength="20000" placeholder="Uma ideia, um lembrete, qualquer coisa…">
${data.scratch}</textarea>
              <div class="button-row">
                <button type="button" class="text-button" data-action="scratch-task">Virar tarefa${icon('arrow')}</button
                ><button type="button" class="text-button" data-action="scratch-page">Virar página${icon('arrow')}</button>
              </div>
            </section>
            <section class="panel">
              ${sectionHeading('Projetos', linkButton('Ver todos', 'projects'))}
              ${
                projects.length
                  ? html`<div class="mini-projects">${projects.map(projectCard)}</div>`
                  : html`<button type="button" class="tile tile-new" data-action="new-project">
                      ${icon('plus')}<span class="tile-title">Comece um projeto</span
                      ><span class="tile-text">Reúna tarefas e notas em torno de um objetivo.</span>
                    </button>`
              }
            </section>
          </aside>
        </div>
      </div>
    </details>`;
}
