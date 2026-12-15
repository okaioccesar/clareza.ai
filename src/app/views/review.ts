/** "Revisão da semana": wins, late tasks, reflection and next week's three priorities. */
import { dateKey, weekStart } from '../../core/dates.ts';
import type { Task } from '../../core/model.ts';
import { reviewWeekStart, weekReview } from '../../core/review.ts';
import { effectiveArea } from '../../core/workspace.ts';
import { html, plural, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { find, store } from '../store.ts';
import { dateLabel, rangeLabel } from '../format.ts';
import { colorDot, pageHeading } from '../components/common.ts';
import { contextLabel } from '../components/tasks.ts';

export interface ReviewDraft {
  week: string;
  wins: string;
  adjust: string;
  priorities: string[];
  selected: Set<string>;
  /** Filter typed over the priority candidates. */
  query: string;
}

let draft: ReviewDraft | null = null;

/**
 * Which week is being closed, in words: on Monday the review looks back at the week that ended
 * ("Semana passada · 7 – 13 de dez."); from Tuesday on it is the current one ("Esta semana · …").
 */
export function reviewWeekLabel(start: string, end: string, today = dateKey()): string {
  return `${start < weekStart(today) ? 'Semana passada' : 'Esta semana'} · ${rangeLabel(start, end)}`;
}

/** The draft for the week under review, created from the saved review when there is one. */
export function reviewDraft(): ReviewDraft {
  const week = reviewWeekStart(dateKey());
  if (draft?.week !== week) {
    const saved = store.data.reviews[week];
    draft = {
      week,
      wins: saved?.wins ?? '',
      adjust: saved?.adjust ?? '',
      priorities: [...(saved?.priorities ?? [])],
      selected: new Set(),
      query: '',
    };
  }
  // Drop selections for tasks that were completed or deleted meanwhile.
  draft.priorities = draft.priorities.filter((id) => find.task(id) && !find.task(id)!.done);
  return draft;
}

export function resetReviewDraft() {
  draft = null;
}

const normalizeText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Open tasks offered as candidates for next week's priorities. Without a search, the list
 * takes turns between projects and areas so one big project does not fill it alone.
 */
export function candidates(): Task[] {
  const { priorities: chosen, query } = reviewDraft();
  const data = store.data;
  const archived = new Set(data.projects.filter((p) => p.archived).map((p) => p.id));
  const open = data.tasks
    .filter((t) => !t.done && !archived.has(t.projectId))
    .sort(
      (a, b) =>
        Number(b.priority === 'high') - Number(a.priority === 'high') ||
        Number(b.pinned) - Number(a.pinned) ||
        (a.date || '9999').localeCompare(b.date || '9999'),
    );
  const selected = chosen.map((id) => find.task(id)).filter((t): t is Task => !!t);
  const rest = open.filter((t) => !chosen.includes(t.id));
  const terms = normalizeText(query.trim());
  if (terms) {
    const context = (t: Task) =>
      normalizeText(
        [t.title, find.project(t.projectId)?.title ?? '', find.area(effectiveArea(data, t))?.title ?? ''].join(' '),
      );
    return [...selected, ...rest.filter((t) => context(t).includes(terms)).slice(0, 20)];
  }
  const groups = new Map<string, Task[]>();
  for (const t of rest) {
    const key = t.projectId || 'area:' + effectiveArea(data, t);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const mixed: Task[] = [];
  const queues = [...groups.values()];
  while (mixed.length < 12 && queues.some((q) => q.length)) {
    for (const queue of queues) if (queue.length && mixed.length < 12) mixed.push(queue.shift()!);
  }
  return [...selected, ...mixed];
}

export function candidateList(): Raw {
  const state = reviewDraft();
  const list = candidates();
  if (!list.length)
    return html`<p class="small muted">Nenhuma tarefa encontrada. Escreva uma nova prioridade abaixo.</p>`;
  return html`${list.map((t) => {
    const chosen = state.priorities.includes(t.id);
    return html`<label class="review-item ${chosen ? 'chosen' : ''}"
      ><input
        type="checkbox"
        class="check small"
        data-review-priority="${t.id}"
        ${chosen ? 'checked' : ''}
        ${!chosen && state.priorities.length >= 3 ? 'disabled' : ''}
      />
      <span class="task-main"
        ><span class="task-title">${t.title}</span
        ><span class="task-meta"
          >${t.date ? html`<span class="due">${icon('calendar')}${dateLabel(t.date)}</span>` : ''}${contextLabel(t)}</span
        ></span
      ></label
    >`;
  })}`;
}

function step(number: number, title: string, description: string, body: Raw): Raw {
  return html`<section class="panel review-step">
    <div class="step-heading">
      <span class="step-number">${number}</span>
      <div>
        <h2>${title}</h2>
        <p class="small muted">${description}</p>
      </div>
    </div>
    ${body}
  </section>`;
}

export function reviewView(): Raw {
  const state = reviewDraft();
  const today = dateKey();
  const review = weekReview(store.data, state.week, today);
  const saved = store.data.reviews[state.week];
  const shown = review.completed.slice(-8).reverse();

  const wins = review.completed.length
    ? html`<div class="review-stat">
          <strong>${review.completed.length}</strong
          ><span>${review.completed.length === 1 ? 'tarefa concluída' : 'tarefas concluídas'}</span>
        </div>
        ${
          review.byArea.length > 1 || review.byArea[0]?.areaId
            ? html`<div class="chips">
                ${review.byArea.map(({ areaId, count }) => {
                  const area = find.area(areaId);
                  return html`<span class="chip static"
                    >${area ? colorDot(area.color) : ''}${area?.title ?? 'Sem área'} · ${count}</span
                  >`;
                })}
              </div>`
            : ''
        }
        <ul class="done-list">
          ${shown.map((t) => html`<li>${icon('check')}<span>${t.title}</span></li>`)}
        </ul>
        ${review.completed.length > shown.length ? html`<p class="small muted">e mais ${review.completed.length - shown.length}.</p>` : ''}`
    : html`<p class="muted">
        Nenhuma tarefa concluída nesta semana ainda. Tudo bem: a revisão também serve para recomeçar.
      </p>`;

  const late = review.late.length
    ? html`<div class="review-late">
        <label class="select-all"
          ><input
            type="checkbox"
            class="check small"
            data-review-all
            ${state.selected.size === review.late.length ? 'checked' : ''}
          />Selecionar todas (${review.late.length})</label
        >
        <div class="task-list compact">
          ${review.late.map(
            (t) =>
              html`<label class="review-item"
                ><input
                  type="checkbox"
                  class="check small"
                  data-review-select="${t.id}"
                  ${state.selected.has(t.id) ? 'checked' : ''}
                />
                <span class="task-main"
                  ><span class="task-title">${t.title}</span
                  ><span class="task-meta"
                    ><span class="due late">${icon('calendar')}${dateLabel(t.date)}</span>${contextLabel(t)}</span
                  ></span
                ></label
              >`,
          )}
        </div>
        <div class="bulk-bar">
          <span class="small muted" id="review-selected"
            >${plural(state.selected.size, 'selecionada', 'selecionadas')}</span
          >
          <select class="select" id="review-target" aria-label="Novo prazo">
            <option value="today">Para hoje</option>
            <option value="tomorrow">Para amanhã</option>
            <option value="next-monday">Para a próxima segunda</option>
            <option value="none">Sem prazo</option>
          </select>
          <button
            type="button"
            class="button secondary"
            data-action="review-reschedule"
            ${state.selected.size ? '' : 'disabled'}
          >
            Reagendar
          </button>
        </div>
      </div>`
    : html`<p class="muted">${icon('check')} Nenhuma tarefa atrasada. Seus prazos estão em dia.</p>`;

  const reflection = html`<div class="fields two">
    <label class="field"
      >O que funcionou?<textarea
        class="input"
        id="review-wins"
        rows="3"
        maxlength="5000"
        placeholder="Algo que deu certo e vale repetir…"
      >
${state.wins}</textarea>
    </label>
    <label class="field"
      >O que quero ajustar?<textarea
        class="input"
        id="review-adjust"
        rows="3"
        maxlength="5000"
        placeholder="Um ajuste pequeno para a próxima semana…"
      >
${state.adjust}</textarea>
    </label>
  </div>`;

  const priorities = html`<p class="small muted" id="review-priority-count">
      ${state.priorities.length} de 3 escolhidas
    </p>
    <label class="search-field review-search"
      >${icon('search')}<span class="sr-only">Buscar tarefas</span
      ><input
        id="review-priority-search"
        type="search"
        placeholder="Buscar por tarefa, projeto ou área…"
        value="${state.query}"
        autocomplete="off"
    /></label>
    <div class="task-list compact" id="review-candidates">${candidateList()}</div>
    <form class="capture" id="review-new-priority">
      <span class="capture-icon" aria-hidden="true">${icon('plus')}</span
      ><label class="sr-only" for="review-priority-title">Nova prioridade</label
      ><input
        id="review-priority-title"
        maxlength="200"
        placeholder="Ou escreva uma nova prioridade…"
        ${state.priorities.length >= 3 ? 'disabled' : ''}
      /><button type="submit" class="capture-submit" aria-label="Adicionar prioridade">${icon('arrow')}</button>
    </form>`;

  return html`${pageHeading(reviewWeekLabel(review.start, review.end), 'Feche a semana com o Joey.', 'Quatro passos rápidos: reconhecer, reorganizar, refletir e escolher.')}
    <div class="review">
      ${step(1, 'O que você concluiu', 'Reconheça o que andou.', wins)}
      ${step(2, 'O que ficou para trás', 'Escolha um novo prazo para o que ainda importa.', late)}
      ${step(3, 'Reflexão', 'Duas perguntas, respostas curtas.', reflection)}
      ${step(4, 'Três prioridades', 'O que mais importa na próxima semana? Elas aparecem em Hoje.', priorities)}
      <div class="review-footer">
        <span class="small muted"
          >${saved?.savedAt ? 'Salva em ' + new Date(saved.savedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + '.' : 'Ainda não salva.'}</span
        >
        <button type="button" class="button primary" data-action="review-save">
          ${icon('check')}${saved?.savedAt ? 'Atualizar revisão' : 'Concluir revisão'}
        </button>
      </div>
    </div>`;
}
