/** Habits: create, edit, archive and the daily check. */
import { MAX_HABITS, toggleHabit, type Habit } from '../../core/habits.ts';
import { COLORS, type Color, type Task } from '../../core/model.ts';
import { dateKey } from '../../core/dates.ts';
import { newId } from '../../core/workspace.ts';
import { $, html, type Raw } from '../dom.ts';
import { hydrateIcons } from '../icons.ts';
import { find, store } from '../store.ts';
import { COLOR_LABEL } from '../format.ts';
import { commit } from '../render.ts';
import { WEEKDAY_LETTERS, WEEKDAY_NAMES } from './entity-form.ts';

/** The habit being edited ('' = new) and, when it comes from a task, that task. */
let editing: { id: string; fromTask: string } | null = null;

const dialog = () => $<HTMLDialogElement>('#habit-dialog');
const form = () => $<HTMLFormElement>('#habit-form');
const habitById = (id: string) => store.data.habits.find((h) => h.id === id);

const PRESETS: [string, string, number[]][] = [
  ['all', 'Todo dia', []],
  ['weekdays', 'Dias úteis', [1, 2, 3, 4, 5]],
  ['three', 'Seg, qua, sex', [1, 3, 5]],
];

function fields(habit: Partial<Habit>): Raw {
  const days = habit.days ?? [];
  return html`<label class="field"
      >Nome
      <input
        class="input"
        name="title"
        maxlength="120"
        required
        placeholder="Ex.: Ler 10 páginas"
        value="${habit.title ?? ''}"
    /></label>
    <fieldset class="field">
      <legend>Quando</legend>
      <div class="chips" role="group" aria-label="Atalhos de dias">
        ${PRESETS.map(
          ([key, label, preset]) =>
            html`<button type="button" class="chip" data-habit-preset="${preset.join()}" data-key="${key}">
              ${label}
            </button>`,
        )}
      </div>
      <div class="weekday-picker" role="group" aria-label="Dias da semana">
        ${WEEKDAY_LETTERS.map(
          (letter, day) =>
            html`<label title="${WEEKDAY_NAMES[day]}"
              ><input
                type="checkbox"
                name="days"
                value="${day}"
                ${!days.length || days.includes(day) ? 'checked' : ''}
              /><span aria-hidden="true">${letter}</span><span class="sr-only">${WEEKDAY_NAMES[day]}</span></label
            >`,
        )}
      </div>
    </fieldset>
    <div class="field-row">
      <label class="field"
        >Área
        <select class="select" name="areaId">
          <option value="">Sem área</option>
          ${store.data.areas.map(
            (a) => html`<option value="${a.id}" ${a.id === habit.areaId ? 'selected' : ''}>${a.title}</option>`,
          )}
        </select></label
      >
      <label class="field"
        >Cor
        <select class="select" name="color">
          ${COLORS.map(
            (c) =>
              html`<option value="${c}" ${(habit.color ?? 'green') === c ? 'selected' : ''}>${COLOR_LABEL[c]}</option>`,
          )}
        </select></label
      >
    </div>
    ${
      editing?.fromTask
        ? html`<p class="small muted">
            A tarefa original será removida e passa a ser marcada aqui, todo dia que fizer.
          </p>`
        : ''
    }`;
}

/** Opens the habit form. From a task, it starts with the task's title, area and weekdays. */
export function openHabitForm(habit?: Habit, fromTask?: Task) {
  if (!habit && store.data.habits.filter((h) => !h.archived).length >= MAX_HABITS) {
    commit(`Você chegou ao limite de ${MAX_HABITS} hábitos. Arquive algum para criar outro.`);
    return;
  }
  editing = { id: habit?.id ?? '', fromTask: fromTask?.id ?? '' };
  const start: Partial<Habit> = habit ?? {
    title: fromTask?.title ?? '',
    areaId: fromTask ? fromTask.areaId || find.project(fromTask.projectId)?.areaId || '' : '',
    days: fromTask?.repeat === 'weekly' ? fromTask.repeatDays : [],
  };
  $('#habit-title').textContent = habit ? 'Editar hábito' : fromTask ? 'Transformar em hábito' : 'Novo hábito';
  $('#habit-message').textContent = '';
  $('#habit-archive').hidden = !habit;
  const body = $('#habit-fields');
  body.innerHTML = fields(start).html;
  hydrateIcons(body);
  if (!dialog().open) dialog().showModal();
  form().querySelector<HTMLInputElement>('[name="title"]')?.focus();
}

function save() {
  const elements = form().elements as unknown as Record<string, HTMLInputElement>;
  const title = elements.title!.value.trim();
  if (!title) {
    $('#habit-message').textContent = 'Dê um nome ao hábito.';
    elements.title!.focus();
    return;
  }
  const checked = [...form().querySelectorAll<HTMLInputElement>('[name="days"]:checked')].map((b) => Number(b.value));
  if (!checked.length) {
    $('#habit-message').textContent = 'Escolha pelo menos um dia da semana.';
    return;
  }
  const days = checked.length === 7 ? [] : checked.sort();
  const values = { title, days, areaId: elements.areaId!.value, color: elements.color!.value as Color };
  const before = { habits: structuredClone(store.data.habits), tasks: structuredClone(store.data.tasks) };
  const undo = () => {
    store.data.habits = before.habits;
    store.data.tasks = before.tasks;
    commit('Desfeito.');
  };
  const existing = editing?.id ? habitById(editing.id) : undefined;
  if (existing) Object.assign(existing, values);
  else {
    store.data.habits.push({ id: newId(), ...values, log: [], archived: false, createdAt: new Date().toISOString() });
    if (editing?.fromTask) store.data.tasks = store.data.tasks.filter((t) => t.id !== editing!.fromTask);
  }
  const fromTask = !!editing?.fromTask;
  editing = null;
  dialog().close();
  $<HTMLDialogElement>('#entity-dialog').open && $<HTMLDialogElement>('#entity-dialog').close();
  commit(existing ? 'Hábito atualizado.' : fromTask ? 'A tarefa virou um hábito.' : 'Hábito criado.', undo);
}

function archive() {
  const habit = editing?.id ? habitById(editing.id) : undefined;
  if (!habit) return;
  habit.archived = true;
  editing = null;
  dialog().close();
  commit(`"${habit.title}" foi arquivado.`, () => {
    habit.archived = false;
    commit('Hábito restaurado.');
  });
}

export function toggleHabitToday(id: string, date = dateKey()) {
  const habit = habitById(id);
  if (!habit) return;
  const done = toggleHabit(habit, date);
  commit(done ? `${habit.title}: feito hoje.` : undefined);
}

export function setupHabits() {
  form().addEventListener('submit', (event) => {
    event.preventDefault();
    save();
  });
  $('#habit-archive').addEventListener('click', archive);
  form().addEventListener('click', (event) => {
    const preset = (event.target as HTMLElement).closest<HTMLElement>('[data-habit-preset]');
    if (!preset) return;
    const days = preset.dataset.habitPreset ? preset.dataset.habitPreset.split(',').map(Number) : [];
    form()
      .querySelectorAll<HTMLInputElement>('[name="days"]')
      .forEach((box) => (box.checked = !days.length || days.includes(Number(box.value))));
  });
  form().addEventListener('input', () => ($('#habit-message').textContent = ''));
  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action^="habit-"]');
    if (!button) return;
    const { action, id = '' } = button.dataset;
    if (action === 'habit-toggle') toggleHabitToday(id);
    else if (action === 'habit-new') openHabitForm();
    else if (action === 'habit-edit') {
      const habit = habitById(id);
      if (habit) openHabitForm(habit);
    }
  });
}
