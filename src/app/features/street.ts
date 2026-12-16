/**
 * "Modo rua" (Pedido 030, item 12): for someone between deliveries, on a motorbike, using one hand.
 * A simplified screen that replaces the app while on: the next task in big letters and four huge buttons
 * (Falar, Concluir esta tarefa, Lançar gasto, Sair). High contrast with the theme tokens, light and dark,
 * no animations. Remembered on this device until the person leaves it.
 */
import { dateKey } from '../../core/dates.ts';
import { dayTasks } from '../../core/day.ts';
import { compareTasks } from '../../core/day.ts';
import type { Task } from '../../core/model.ts';
import { changeStatus } from '../../core/workspace.ts';
import { $, html, maybe, storage, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { store } from '../store.ts';
import { commit, render } from '../render.ts';
import { dateLabel } from '../format.ts';
import { openJoeyPanel } from './voice.ts';
import { openTxForm } from './finance.ts';

export const STREET_KEY = 'joey.modoRua';

export const streetMode = () => storage.get(STREET_KEY) === '1';

export function setStreetMode(on: boolean) {
  storage.set(STREET_KEY, on ? '1' : '0');
  const panel = maybe<HTMLDialogElement>('#joey-panel');
  if (panel?.open) panel.close();
  render();
  window.scrollTo?.(0, 0);
}

/** The task the street screen shows: the first open task of "Hoje", in the same order as the list. */
export function nextTask(today = dateKey()): Task | undefined {
  return dayTasks(store.data, 'today', today).sort(compareTasks)[0];
}

function when(task: Task, today: string): string {
  if (task.date && task.date < today) return `Atrasada · ${dateLabel(task.date, today)}`;
  if (task.time) return `Hoje às ${task.time}`;
  return task.date ? 'Hoje' : 'Fixada';
}

/** The street screen (rendered in place of the current view while the mode is on). */
export function streetView(): Raw {
  const today = dateKey();
  const task = nextTask(today);
  const left = dayTasks(store.data, 'today', today).length;
  return html`<section class="street" aria-labelledby="street-next">
    <div class="street-top">
      <p class="street-label">${icon('joey')}Modo rua · ${left === 1 ? '1 tarefa' : `${left} tarefas`} hoje</p>
      <h1 id="street-next" class="street-next">${task ? task.title : 'Nada pendente para hoje.'}</h1>
      <p class="street-when">${task ? when(task, today) : 'Toque em Falar para anotar algo.'}</p>
    </div>
    <div class="street-actions">
      <button type="button" class="street-button street-primary" data-street="speak">${icon('mic')}Falar</button>
      <button type="button" class="street-button" data-street="done" ${task ? '' : 'disabled'}>
        ${icon('check')}Concluir esta tarefa
      </button>
      <button type="button" class="street-button" data-street="money">${icon('wallet')}Lançar gasto</button>
      <button type="button" class="street-button street-exit" data-street="exit">${icon('x')}Sair do modo rua</button>
    </div>
  </section>`;
}

function completeNext() {
  const task = nextTask();
  if (!task) return;
  const previous = structuredClone(store.data);
  changeStatus(store.data.tasks, task, 'done');
  commit(`Concluída: ${task.title}.`, () => {
    store.replace(previous);
    commit('Tarefa reaberta.');
  });
}

export function setupStreet() {
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const toggle = target.closest?.<HTMLElement>('[data-street-toggle]');
    if (toggle) return setStreetMode(toggle.dataset.streetToggle === 'on');
    const action = target.closest?.<HTMLElement>('[data-street]')?.dataset.street;
    if (!action) return;
    if (action === 'exit') setStreetMode(false);
    else if (action === 'done') completeNext();
    else if (action === 'money') openTxForm(undefined, { kind: 'expense' });
    else if (action === 'speak') {
      openJoeyPanel();
      $<HTMLButtonElement>('#joey-speak').click();
    }
  });
}
