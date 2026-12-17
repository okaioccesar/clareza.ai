/** "Semana": tasks laid out by day, with drag and drop between days. */
import { dateKey, weekDates } from '../../core/dates.ts';
import type { Task } from '../../core/model.ts';
import { isReviewDue } from '../../core/review.ts';
import { html, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { store } from '../store.ts';
import { ui } from '../ui.ts';
import { rangeLabel, weekday, dateLabel } from '../format.ts';
import { button, pageHeading, sectionHeading, triageButton } from '../components/common.ts';
import { contextLabel, labelPills } from '../components/tasks.ts';

/** "Sem data" can hold dozens of tasks: show a few and a "Ver todas" button. */
export const UNDATED = 5;

function weekTask(task: Task): Raw {
  return html`<article
    class="week-task ${task.done ? 'done' : ''} ${task.priority === 'high' ? 'high' : ''}"
    draggable="true"
    data-drag-task="${task.id}"
  >
    <input
      type="checkbox"
      class="check small"
      data-action="toggle-task"
      data-id="${task.id}"
      aria-label="${task.done ? 'Reabrir' : 'Concluir'} ${task.title}"
      ${task.done ? 'checked' : ''}
    />
    <div>
      <button type="button" data-action="edit-task" data-id="${task.id}">${task.title}</button>
      <div class="task-meta">
        ${labelPills(task)}${task.time ? html`<span class="due">${icon('clock')}${task.time}</span>` : ''}${contextLabel(task)}
      </div>
    </div>
  </article>`;
}

/** "2" open tasks, or "1/3" concluded once something is done (a 0 next to a done task looked wrong). */
export function dayCount(tasks: Task[]): Raw {
  const done = tasks.filter((t) => t.done).length;
  const label = done ? `${done}/${tasks.length}` : String(tasks.length);
  const title = done ? `${done} de ${tasks.length} concluídas` : `${tasks.length} em aberto`;
  return html`<span class="count ${done === tasks.length ? 'all-done' : ''}" title="${title}">${label}</span>`;
}

export function weekView(): Raw {
  const data = store.data;
  const dates = weekDates(ui.weekOffset);
  const today = dateKey();
  const byTime = (a: Task, b: Task) =>
    Number(a.done) - Number(b.done) || (a.time || '99').localeCompare(b.time || '99');
  const unscheduled = data.tasks.filter((t) => !t.date && !t.done);

  return html`${pageHeading(
      '',
      'Faça espaço na agenda.',
      'Distribua as tarefas nos dias. Arraste para mudar o prazo.',
      ui.weekOffset === 0 || isReviewDue(data) ? button('Revisar semana', 'nav-review', 'secondary', 'sparkle') : '',
    )}
    <div class="week-controls">
      <button type="button" class="icon-button" data-action="week-prev" aria-label="Semana anterior">
        ${icon('left')}
      </button>
      <strong>${rangeLabel(dates[0]!, dates[6]!)}</strong>
      <button type="button" class="icon-button" data-action="week-next" aria-label="Próxima semana">
        ${icon('chevron')}
      </button>
      ${ui.weekOffset !== 0 ? html`<button type="button" class="button ghost" data-action="week-current">Esta semana</button>` : ''}
    </div>
    <div class="week-board">
      ${dates.map((date) => {
        const tasks = data.tasks.filter((t) => t.date === date).sort(byTime);
        return html`<section
          class="day-column ${date === today ? 'today' : ''} ${date === ui.selectedDay ? 'selected' : ''} ${date < today ? 'past' : ''}"
          data-drop-date="${date}"
          aria-label="${dateLabel(date)}"
        >
          <div class="day-heading">
            <span>${weekday(date)}</span
            ><strong>${Number(date.slice(-2))}</strong>${tasks.length ? dayCount(tasks) : ''}<button
              type="button"
              class="icon-button small day-add"
              data-action="new-task"
              data-date="${date}"
              aria-label="Adicionar tarefa em ${dateLabel(date)}"
              title="Adicionar neste dia"
            >
              ${icon('plus')}
            </button>
          </div>
          ${tasks.length ? tasks.map(weekTask) : html`<p class="day-empty">${date < today ? '—' : 'Livre'}</p>`}
        </section>`;
      })}
    </div>
    ${sectionHeading(
      'Sem data',
      html`<div class="section-actions">
        ${triageButton(unscheduled.length)}${
          unscheduled.length > UNDATED
            ? html`<button
                type="button"
                class="text-button"
                data-action="week-undated-all"
                aria-expanded="${String(ui.weekUndatedAll)}"
              >
                ${ui.weekUndatedAll ? `Mostrar só ${UNDATED}` : `Ver todas (${unscheduled.length})`}
              </button>`
            : ''
        }
      </div>`,
      unscheduled.length,
    )}
    <p class="small muted week-undated-hint">Arraste para um dia para definir o prazo.</p>
    <div class="unscheduled" data-drop-date="">
      ${
        unscheduled.length
          ? (ui.weekUndatedAll ? unscheduled : unscheduled.slice(0, UNDATED)).map(weekTask)
          : html`<p class="muted">Nenhuma tarefa sem prazo.</p>`
      }
    </div>`;
}
