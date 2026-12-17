/** Task lists, the kanban board, filters and quick capture. */
import type { Task } from '../../core/model.ts';
import { STATUSES } from '../../core/model.ts';
import { dateKey } from '../../core/dates.ts';
import { DUE_GROUP_LABEL, compareTasks, groupByDue } from '../../core/day.ts';
import { effectiveArea, ruleOf } from '../../core/workspace.ts';
import { html, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { find, store } from '../store.ts';
import { ui } from '../ui.ts';
import { STATUS_LABEL, dateLabel } from '../format.ts';
import { describe } from '../../core/recurrence.ts';
import { colorDot, emptyState } from './common.ts';
import { filterByLabel, labelsOf } from '../../core/labels.ts';
import { labelPill } from '../features/labels.ts';

/** Project (or, when absent, area) label shown next to a task. */
export function contextLabel(task: { projectId: string; areaId: string }): Raw | '' {
  const project = find.project(task.projectId);
  if (project) return html`<span class="tag">${colorDot(project)}${project.title}</span>`;
  const area = find.area(effectiveArea(store.data, task));
  return area ? html`<span class="tag">${colorDot(area)}${area.title}</span>` : '';
}

/** The task's labels as small colored pills (Pedido 046). */
export function labelPills(task: Task): Raw | '' {
  const labels = labelsOf(store.data, task);
  return labels.length ? html`<span class="label-pills">${labels.map(labelPill)}</span>` : '';
}

function dueLabel(task: Task): Raw | '' {
  if (!task.date) return '';
  const late = !task.done && task.date < dateKey();
  // Late without color (Pedido 045): alert icon, bold and underline, and the word for screen readers.
  return html`<span class="due ${late ? 'late' : ''}" title="${late ? 'Atrasada' : ''}"
    >${late ? html`${icon('alert')}<span class="sr-only">Atrasada: </span>` : task.time ? icon('clock') : icon('calendar')}${dateLabel(task.date)}${task.time ? ' · ' + task.time : ''}</span
  >`;
}

function badges(task: Task): Raw {
  const doneSteps = task.subtasks.filter((s) => s.done).length;
  return html`${task.subtasks.length ? html`<span class="meta-badge" title="Subtarefas concluídas">${icon('check')}${doneSteps}/${task.subtasks.length}</span>` : ''}${
    task.repeat !== 'none'
      ? html`<span class="meta-badge" title="${describe(ruleOf(task))}">${icon('repeat')}</span>`
      : ''
  }${task.notes ? html`<span class="meta-badge" title="Tem notas">${icon('file')}</span>` : ''}`;
}

export function taskRow(task: Task): Raw {
  const high = task.priority === 'high';
  return html`<div
    class="task-row ${task.done ? 'done' : ''}"
    data-task-row="${task.id}"
    draggable="true"
    data-drag-task="${task.id}"
  >
    <input
      type="checkbox"
      class="check"
      data-action="toggle-task"
      data-id="${task.id}"
      aria-label="${task.done ? 'Reabrir' : 'Concluir'} ${task.title}"
      ${task.done ? 'checked' : ''}
    />
    <div class="task-main">
      <button type="button" class="task-title" data-action="edit-task" data-id="${task.id}">${task.title}</button>
      <div class="task-meta">${labelPills(task)}${dueLabel(task)}${contextLabel(task)}${badges(task)}</div>
    </div>
    <div class="task-actions">
      ${high ? html`<span class="priority" title="Alta prioridade">${icon('flag')}<span class="sr-only">Alta prioridade</span></span>` : ''}
      <button
        type="button"
        class="icon-button small pin ${task.pinned ? 'active' : ''}"
        data-action="pin-task"
        data-id="${task.id}"
        aria-pressed="${task.pinned}"
        aria-label="${task.pinned ? 'Desafixar' : 'Fixar'} tarefa"
        title="${task.pinned ? 'Desafixar de Hoje' : 'Fixar em Hoje'}"
      >
        ${icon('pin')}
      </button>
      <button
        type="button"
        class="icon-button small"
        data-action="edit-task"
        data-id="${task.id}"
        aria-label="Editar ${task.title}"
      >
        ${icon('more')}
      </button>
    </div>
  </div>`;
}

export function taskList(tasks: Task[], empty?: Raw): Raw {
  if (!tasks.length)
    return (
      empty ??
      emptyState('Nenhuma tarefa por aqui.', 'Crie uma tarefa ou ajuste os filtros.', {
        action: 'new-task',
        label: 'Nova tarefa',
      })
    );
  return html`<div class="task-list">${tasks.map(taskRow)}</div>`;
}

/** "Lista" grouped by deadline: Atrasadas / Hoje / Próximas / Sem data (+ Concluídas, faded, when shown). */
export function groupedTaskList(tasks: Task[]): Raw {
  if (!tasks.length) return taskList(tasks);
  return html`<div class="task-groups">
    ${groupByDue(tasks).map(
      (group) =>
        html`<section class="task-group ${group.key}" aria-label="${DUE_GROUP_LABEL[group.key]}">
          <h3 class="task-group-title">
            ${DUE_GROUP_LABEL[group.key]} <span class="count">${group.tasks.length}</span>
          </h3>
          <div class="task-list">${group.tasks.map(taskRow)}</div>
        </section>`,
    )}
  </div>`;
}

export function board(tasks: Task[], status = ui.status): Raw {
  // The status filter picks what shows: "done" keeps only that column; "open" keeps the
  // Concluída column as a drop target (to finish by dragging) but hides finished cards.
  const columns = status === 'done' ? STATUSES.filter((s) => s === 'done') : STATUSES;
  return html`<div class="board" style="--board-columns: ${columns.length}">
    ${columns.map((column) => {
      const hidden = status === 'open' && column === 'done';
      const cards = hidden ? [] : tasks.filter((t) => t.status === column);
      return html`<section class="board-column" data-drop-status="${column}">
        <div class="column-heading">
          <i class="status-dot ${column}"></i>
          <h3>${STATUS_LABEL[column]}</h3>
          ${hidden ? '' : html`<span class="count">${cards.length}</span>`}
          <button
            type="button"
            class="icon-button small"
            data-action="new-task"
            data-status="${column}"
            aria-label="Adicionar em ${STATUS_LABEL[column]}"
          >
            ${icon('plus')}
          </button>
        </div>
        ${
          cards.length
            ? cards.map(card)
            : html`<p class="column-empty">
                ${hidden ? 'Arraste uma tarefa para cá para concluir. Para ver as concluídas, use "Mostrar concluídas".' : 'Arraste uma tarefa para cá.'}
              </p>`
        }
      </section>`;
    })}
  </div>`;
}

function card(task: Task): Raw {
  return html`<article class="card ${task.done ? 'done' : ''}" draggable="true" data-drag-task="${task.id}">
    <button type="button" class="card-title" data-action="edit-task" data-id="${task.id}">${task.title}</button>
    ${task.notes ? html`<p>${task.notes.slice(0, 90)}</p>` : ''}
    <div class="task-meta">
      ${labelPills(task)}${dueLabel(task)}${contextLabel(task)}${task.priority === 'high' ? html`<span class="priority">${icon('flag')}Alta</span>` : ''}
    </div>
  </article>`;
}

/** Applies the toolbar filters (status, project, text) and the standard sort. */
export function filterTasks(tasks: Task[], status = ui.status): Task[] {
  const query = ui.query.toLocaleLowerCase('pt-BR');
  const label = store.data.labels.some((l) => l.id === ui.labelFilter) ? ui.labelFilter : '';
  return filterByLabel(tasks, label)
    .filter((t) => status === 'all' || (status === 'done' ? t.done : !t.done))
    .filter((t) => !ui.projectFilter || t.projectId === ui.projectFilter)
    .filter(
      (t) =>
        !query ||
        `${t.title} ${t.notes} ${find.project(t.projectId)?.title || ''}`.toLocaleLowerCase('pt-BR').includes(query),
    )
    .sort(compareTasks);
}

export function toolbar(showProjectFilter = true): Raw {
  return html`<div class="toolbar">
    <div class="segmented" role="group" aria-label="Modo de exibição">
      <button type="button" data-action="set-mode" data-mode="list" aria-pressed="${ui.mode === 'list'}">
        ${icon('list')}Lista
      </button>
      <button type="button" data-action="set-mode" data-mode="board" aria-pressed="${ui.mode === 'board'}">
        ${icon('board')}Quadro
      </button>
    </div>
    <div class="filters">
      <button
        type="button"
        class="chip toggle-done"
        data-action="toggle-done"
        aria-pressed="${String(ui.status !== 'open')}"
        title="Concluídas ficam ocultas por padrão"
      >
        ${icon('check')}Mostrar concluídas
      </button>
      ${
        showProjectFilter
          ? html`<select class="select" aria-label="Filtrar por projeto" data-change="filter-project">
              <option value="">Todos os projetos</option>
              ${store.data.projects
                .filter((p) => !p.archived || p.id === ui.projectFilter)
                .map(
                  (p) =>
                    html`<option value="${p.id}" ${ui.projectFilter === p.id ? 'selected' : ''}>${p.title}</option>`,
                )}
            </select>`
          : ''
      }
      <label class="search-field"
        >${icon('search')}<input
          id="task-search"
          type="search"
          placeholder="Buscar"
          aria-label="Buscar tarefas"
          value="${ui.query}"
      /></label>
    </div>
    ${labelFilter()}
  </div>`;
}

/** One chip per label to show only the tasks that carry it (Pedido 046). Hidden without labels. */
function labelFilter(): Raw | '' {
  const labels = store.data.labels;
  if (!labels.length) return '';
  return html`<div class="label-filter" role="group" aria-label="Filtrar por etiqueta">
    ${labels.map(
      (l) =>
        html`<button
          type="button"
          class="chip label-chip"
          data-tag="${l.color}"
          data-action="filter-label"
          data-id="${l.id}"
          aria-pressed="${ui.labelFilter === l.id}"
        >
          <i class="dot" data-tag="${l.color}" aria-hidden="true"></i>${l.name}${ui.labelFilter === l.id ? icon('x') : ''}
        </button>`,
    )}
  </div>`;
}

export function taskResults(tasks: Task[]): Raw {
  const list = filterTasks(tasks);
  return ui.mode === 'board' ? board(filterTasks(tasks, 'all')) : groupedTaskList(list);
}

/** Toolbar + quick capture + results, used by task, project and area views. */
export function taskSection(tasks: Task[], showProjectFilter = true): Raw {
  return html`${toolbar(showProjectFilter)}${quickCapture()}
    <div id="task-results">${taskResults(tasks)}</div>`;
}

const drafts = new Map<string, { title: string; date: string }>();
export const draftKey = () => ui.route.view + '/' + ui.route.id;
export const captureDrafts = drafts;

/** The inline task field. `quiet` (on "Hoje"): a discreet quick capture, the top button stays the main way to add. */
export function quickCapture(defaultDate = ui.route.view === 'today' ? dateKey() : '', quiet = false): Raw {
  const draft = drafts.get(draftKey()) ?? { title: '', date: defaultDate };
  return html`<form
    class="capture ${quiet ? 'capture-quiet' : ''}"
    id="quick-task-form"
    aria-label="Captura rápida de tarefa"
    autocomplete="off"
  >
    <span class="capture-icon" aria-hidden="true">${icon('plus')}</span>
    <label class="sr-only" for="quick-task-title">Título da nova tarefa</label>
    <input
      id="quick-task-title"
      name="title"
      required
      maxlength="200"
      placeholder="${quiet ? 'Captura rápida: digite e Enter' : 'Adicionar tarefa…'}"
      value="${draft.title}"
    />
    <label class="capture-date"
      ><span class="sr-only">Prazo da nova tarefa</span
      ><input id="quick-task-date" name="date" type="date" value="${draft.date}"
    /></label>
    <button type="submit" class="capture-submit" aria-label="Adicionar tarefa" title="Adicionar (Enter)">
      ${icon('arrow')}
    </button>
  </form>`;
}
