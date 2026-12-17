/** One dialog to create and edit tasks, projects, pages and areas. */
import { STATUSES } from '../../core/model.ts';
import type { Area, Block, Page, Project, Repeat, Status, Subtask, Task } from '../../core/model.ts';
import { dateKey, fromKey, isDateKey, isTime } from '../../core/dates.ts';
import { describe, MAX_EVERY, nextDate, normalizeDays, normalizeEvery, WEEKDAYS_ONLY } from '../../core/recurrence.ts';
import { blankTask, changeStatus, newId } from '../../core/workspace.ts';
import { $, html, maybe, type Raw } from '../dom.ts';
import { hydrateIcons, icon } from '../icons.ts';
import { find, store } from '../store.ts';
import { ui } from '../ui.ts';
import { toast } from '../toast.ts';
import { STATUS_LABEL, dateLabel } from '../format.ts';
import { commit, navigate } from '../render.ts';
import { openHabitForm } from './habits.ts';
import { googleCalendarUrl } from './calendar.ts';
import { warnSecret } from '../secret-warning.ts';
import { milestonesOf } from '../../core/milestones.ts';
import { tagOf } from '../../core/labels.ts';
import { tagPicker } from '../components/common.ts';
import { checkedLabels, labelSelector } from './labels.ts';

export type Kind = 'task' | 'project' | 'page' | 'area';
type Entity = Task | Project | Page | Area;

export interface Defaults {
  title?: string;
  notes?: string;
  date?: string;
  status?: Status;
  color?: string;
  projectId?: string;
  areaId?: string;
  blocks?: Block[];
}

let editing: { kind: Kind; id: string; defaults: Defaults } | null = null;
let subtasks: Subtask[] = [];

const NAMES: Record<Kind, [eyebrow: string, noun: string, article: 'Novo' | 'Nova']> = {
  task: ['Tarefa', 'tarefa', 'Nova'],
  project: ['Projeto', 'projeto', 'Novo'],
  page: ['Página', 'página', 'Nova'],
  area: ['Área da vida', 'área', 'Nova'],
};

const form = () => $<HTMLFormElement>('#entity-form');
type Fields = HTMLFormControlsCollection & Record<string, HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement>;
const fields = () => form().elements as Fields;

const options = (items: readonly string[], labels: Record<string, string>, selected: string) =>
  items.map((key) => html`<option value="${key}" ${key === selected ? 'selected' : ''}>${labels[key]}</option>`);

function projectOptions(selected: string): Raw {
  return html`<option value="">Sem projeto</option>
    ${store.data.projects
      .filter((p) => !p.archived || p.id === selected)
      .map((p) => html`<option value="${p.id}" ${p.id === selected ? 'selected' : ''}>${p.title}</option>`)}`;
}

function areaOptions(selected: string, inherited: boolean): Raw {
  return html`<option value="">${inherited ? 'Usar a área do projeto' : 'Sem área'}</option>
    ${store.data.areas.map(
      (a) => html`<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${a.title}</option>`,
    )}`;
}

const contextArea = () => (ui.route.view === 'area' ? ui.route.id : '');
const contextProject = () => (ui.route.view === 'project' ? ui.route.id : '');

/** Milestone select, shown only when the task's project has milestones. */
function milestoneField(projectId: string, selected: string): Raw {
  const list = milestonesOf(store.data, projectId);
  if (!list.length) return html``;
  return html`<label class="field"
    >Marco<select class="select" name="milestoneId">
      <option value="">Sem marco</option>
      ${list.map(
        (m) =>
          html`<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>
            ${m.title}${m.dueDate ? ' · até ' + dateLabel(m.dueDate).toLocaleLowerCase('pt-BR') : ''}
          </option>`,
      )}
    </select></label
  >`;
}

// ——— Repetition ———
// The select offers common presets; "Personalizar" exposes interval, unit and weekdays.
type Preset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';
const PRESETS: [Preset, string][] = [
  ['none', 'Não repetir'],
  ['daily', 'Todo dia'],
  ['weekdays', 'Dias úteis (seg a sex)'],
  ['weekly', 'Toda semana'],
  ['monthly', 'Todo mês'],
  ['yearly', 'Todo ano'],
  ['custom', 'Personalizar…'],
];
const UNITS: [Exclude<Repeat, 'none'>, string][] = [
  ['daily', 'dias'],
  ['weekly', 'semanas'],
  ['monthly', 'meses'],
  ['yearly', 'anos'],
];
export const WEEKDAY_LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function presetOf(task: Task | undefined): Preset {
  if (!task || task.repeat === 'none') return 'none';
  const days = task.repeatDays.join();
  if (task.repeatEvery !== 1) return 'custom';
  if (task.repeat === 'weekly') {
    if (days === WEEKDAYS_ONLY.join()) return 'weekdays';
    return !days || days === String(fromKey(task.date).getDay()) ? 'weekly' : 'custom';
  }
  return task.repeat;
}

function repeatFields(task: Task | undefined, date: string): Raw {
  const preset = presetOf(task);
  const unit = task && task.repeat !== 'none' ? task.repeat : 'weekly';
  const days = task?.repeatDays.length ? task.repeatDays : date ? [fromKey(date).getDay()] : [];
  return html`<div class="field">
      <span>Repetir</span>
      <select class="select" name="repeat" aria-label="Repetir">
        ${PRESETS.map(([key, label]) => html`<option value="${key}" ${key === preset ? 'selected' : ''}>${label}</option>`)}
      </select>
    </div>
    <div class="repeat-custom" id="repeat-custom" ${preset === 'custom' ? '' : 'hidden'}>
      <div class="repeat-every">
        <span>A cada</span>
        <input
          class="input compact"
          name="repeatEvery"
          type="number"
          min="1"
          max="${MAX_EVERY}"
          value="${task?.repeatEvery ?? 1}"
          aria-label="Intervalo"
        />
        <select class="select compact" name="repeatUnit" aria-label="Unidade">
          ${UNITS.map(([key, label]) => html`<option value="${key}" ${key === unit ? 'selected' : ''}>${label}</option>`)}
        </select>
      </div>
      <div
        class="weekday-picker"
        id="repeat-days"
        role="group"
        aria-label="Dias da semana"
        ${unit === 'weekly' ? '' : 'hidden'}
      >
        ${WEEKDAY_LETTERS.map(
          (letter, day) =>
            html`<label title="${WEEKDAY_NAMES[day]}"
              ><input type="checkbox" name="repeatDays" value="${day}" ${days.includes(day) ? 'checked' : ''} /><span
                aria-hidden="true"
                >${letter}</span
              ><span class="sr-only">${WEEKDAY_NAMES[day]}</span></label
            >`,
        )}
      </div>
    </div>
    <p class="small muted repeat-hint" id="repeat-hint"></p>`;
}

/** Reads the repetition controls into task fields. */
function readRepeat(form: HTMLFormElement, date: string): Pick<Task, 'repeat' | 'repeatEvery' | 'repeatDays'> {
  const preset = (form.elements.namedItem('repeat') as HTMLSelectElement).value as Preset;
  if (!date || preset === 'none') return { repeat: 'none', repeatEvery: 1, repeatDays: [] };
  if (preset === 'weekdays') return { repeat: 'weekly', repeatEvery: 1, repeatDays: [...WEEKDAYS_ONLY] };
  if (preset !== 'custom') return { repeat: preset, repeatEvery: 1, repeatDays: [] };
  const repeat = (form.elements.namedItem('repeatUnit') as HTMLSelectElement).value as Exclude<Repeat, 'none'>;
  const days = [...form.querySelectorAll<HTMLInputElement>('[name="repeatDays"]:checked')].map((box) =>
    Number(box.value),
  );
  return {
    repeat,
    repeatEvery: normalizeEvery((form.elements.namedItem('repeatEvery') as HTMLInputElement).value),
    repeatDays: repeat === 'weekly' ? normalizeDays(days) : [],
  };
}

/** Shows or hides the custom controls and describes the rule in words. */
function syncRepeat() {
  const element = form();
  const preset = (element.elements.namedItem('repeat') as HTMLSelectElement | null)?.value;
  if (!preset) return;
  const custom = maybe('#repeat-custom', element);
  if (custom) custom.hidden = preset !== 'custom';
  const unit = (element.elements.namedItem('repeatUnit') as HTMLSelectElement | null)?.value;
  const days = maybe('#repeat-days', element);
  if (days) days.hidden = unit !== 'weekly';
  const date = (element.elements.namedItem('date') as HTMLInputElement).value;
  const hint = maybe('#repeat-hint', element);
  if (!hint) return;
  if (preset === 'none') hint.textContent = '';
  else if (!date) hint.textContent = 'Defina um prazo para repetir.';
  else {
    const rule = readRepeat(element, date);
    const next = nextDate(date, { repeat: rule.repeat, every: rule.repeatEvery, days: rule.repeatDays }, date);
    hint.textContent = `${describe({ repeat: rule.repeat, every: rule.repeatEvery, days: rule.repeatDays })}. Próxima: ${dateLabel(next).toLocaleLowerCase('pt-BR')}, criada quando você concluir esta.`;
  }
}

/** What "Mais opções" already holds, so a closed section never hides a choice. */
function moreSummary(task: Task | undefined, projectId: string, areaId: string): string {
  const project = projectId ? find.project(projectId)?.title : '';
  const area = !project && areaId ? find.area(areaId)?.title : '';
  return [
    task?.priority === 'high' ? 'Alta' : '',
    task?.labels?.length ? `${task.labels.length} ${task.labels.length === 1 ? 'etiqueta' : 'etiquetas'}` : '',
    project,
    area,
    task && task.repeat !== 'none' ? 'Repete' : '',
    task?.notes ? 'Notas' : '',
    subtasks.length ? `${subtasks.length} ${subtasks.length === 1 ? 'passo' : 'passos'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Task form (Pedido 030, item 9): title and deadline first; priority, status, project, area,
 * notes, pinning, repetition and steps live in "Mais opções" — closed for a new task,
 * open when editing one.
 */
function taskFields(task: Task | undefined, d: Defaults): Raw {
  const date = task?.date ?? d.date ?? (ui.route.view === 'today' ? dateKey() : '');
  const projectId = task?.projectId ?? d.projectId ?? contextProject();
  const areaId = task?.areaId ?? d.areaId ?? contextArea();
  const summary = moreSummary(task, projectId, areaId);
  return html` <label class="field"
      >O que precisa ser feito?<input
        class="input"
        name="title"
        required
        maxlength="200"
        value="${task?.title ?? d.title ?? ''}"
        placeholder="Ex.: revisar a proposta"
    /></label>
    <div class="fields two task-when">
      <div class="field">
        <span>Prazo</span>
        <div class="date-row" data-has-date="${date ? 'true' : 'false'}">
          <input class="input" name="date" type="date" aria-label="Prazo" value="${date}" /><button
            type="button"
            class="chip date-chip"
            data-clear-date
            aria-pressed="${!date}"
          >
            ${icon('x')}Tirar prazo</button
          ><span class="date-empty">Sem prazo</span
          ><button type="button" class="chip date-chip" data-set-date>${icon('calendar')}Pôr data</button>
        </div>
      </div>
      <label class="field"
        >Horário <span class="optional">para lembrete</span
        ><input class="input" name="time" type="time" value="${task?.time ?? ''}" ${date ? '' : 'disabled'}
      /></label>
    </div>
    <details class="details more-options" id="task-more" ${task ? 'open' : ''}>
      <summary>
        Mais opções<span class="more-summary small muted"
          >${summary || 'prioridade, etiquetas, área, projeto, notas, repetição'}</span
        >
      </summary>
      <div class="more-body">
        <div class="fields two">
          <label class="field"
            >Prioridade<select class="select" name="priority">
              <option value="normal">Normal</option>
              <option value="high" ${task?.priority === 'high' ? 'selected' : ''}>Alta</option>
            </select></label
          >
          <label class="field"
            >Status<select class="select" name="status">
              ${options(STATUSES, STATUS_LABEL, task?.status ?? d.status ?? 'todo')}
            </select></label
          >
        </div>
        ${labelSelector(task?.labels ?? [])}
        <div class="fields two">
          <label class="field"
            >Área da vida<select class="select" name="areaId">
              ${areaOptions(areaId, true)}
            </select></label
          >
          <label class="field"
            >Projeto<select class="select" name="projectId">
              ${projectOptions(projectId)}
            </select></label
          >
        </div>
        ${milestoneField(projectId, task?.milestoneId ?? (ui.route.view === 'project' ? ui.milestoneFilter : ''))}
        <label class="field"
          >Notas <span class="optional">opcional</span
          ><textarea class="input" name="notes" rows="3" maxlength="2000">${task?.notes ?? d.notes ?? ''}</textarea>
        </label>
        ${repeatFields(task, date)}
        <label class="check-label"
          ><input class="check small" name="pinned" type="checkbox" ${task?.pinned ? 'checked' : ''} />Fixar em
          Hoje</label
        >
        <details class="details" ${subtasks.length ? 'open' : ''}>
          <summary>Passos${subtasks.length ? html` <span class="count">${subtasks.length}</span>` : ''}</summary>
          <div class="field">
            <span>Passos desta tarefa</span>
            <div id="subtask-editor" class="subtasks"></div>
            <div class="subtask-add">
              <input
                class="input"
                id="new-subtask"
                aria-label="Novo passo"
                placeholder="Adicionar um passo…"
                maxlength="200"
              /><button type="button" class="button secondary" data-action="add-subtask">
                ${icon('plus')}Adicionar
              </button>
            </div>
          </div>
        </details>
      </div>
    </details>`;
}

function projectFields(project: Project | undefined): Raw {
  return html` <label class="field"
      >Título<input
        class="input"
        name="title"
        required
        maxlength="200"
        value="${project?.title ?? ''}"
        placeholder="Ex.: reforma do escritório"
    /></label>
    <label class="field"
      >Descrição <span class="optional">opcional</span
      ><textarea class="input" name="description" rows="3" maxlength="2000">${project?.description ?? ''}</textarea>
    </label>
    <label class="field"
      >Área da vida<select class="select" name="areaId">
        ${areaOptions(project?.areaId ?? contextArea(), false)}
      </select></label
    >
    ${tagPicker('tag', project?.tag)}
    <p class="small muted">A cor aparece só no pontinho do projeto. "Sem cor" mantém o preto e branco.</p>
    ${project ? html`<label class="check-label"><input class="check small" type="checkbox" name="archived" ${project.archived ? 'checked' : ''} />Arquivar projeto</label>` : ''}`;
}

function pageFields(page: Page | undefined, d: Defaults): Raw {
  return html` <label class="field"
      >Título<input
        class="input"
        name="title"
        required
        maxlength="200"
        value="${page?.title ?? d.title ?? ''}"
        placeholder="Ex.: ideias para o próximo mês"
    /></label>
    <div class="fields two">
      <label class="field"
        >Projeto<select class="select" name="projectId">
          ${projectOptions(page?.projectId ?? contextProject())}
        </select></label
      >
      <label class="field"
        >Área da vida<select class="select" name="areaId">
          ${areaOptions(page?.areaId ?? contextArea(), true)}
        </select></label
      >
    </div>
    <label class="check-label"
      ><input class="check small" name="favorite" type="checkbox" ${page?.favorite ? 'checked' : ''} />Favoritar na
      barra lateral</label
    >`;
}

function areaFields(area: Area | undefined, d: Defaults): Raw {
  return html` <label class="field"
      >Título<input
        class="input"
        name="title"
        required
        maxlength="200"
        placeholder="Ex.: Estudos"
        value="${area?.title ?? d.title ?? ''}"
    /></label>
    <label class="field"
      >Descrição <span class="optional">opcional</span
      ><textarea class="input" name="description" rows="2" maxlength="2000">${area?.description ?? ''}</textarea>
    </label>
    ${tagPicker('tag', area?.tag)}
    <p class="small muted">Uma área reúne tarefas, projetos e páginas de uma parte da sua vida.</p>`;
}

export function openEntity(kind: Kind, entity?: Entity | null, defaults: Defaults = {}) {
  editing = { kind, id: entity?.id ?? '', defaults };
  const [eyebrow, noun, article] = NAMES[kind];
  $('#entity-kind').textContent = eyebrow;
  $('#entity-title').textContent = entity ? `Editar ${noun}` : `${article} ${noun}`;
  $('#entity-delete').hidden = !entity;
  $('#entity-duplicate').hidden = !entity || kind !== 'task';
  $('#entity-habit').hidden = !entity || kind !== 'task';
  const gcal = kind === 'task' && entity ? googleCalendarUrl(entity as Task) : '';
  $('#entity-gcal').hidden = !gcal;
  if (gcal) $<HTMLAnchorElement>('#entity-gcal').href = gcal;
  subtasks = kind === 'task' ? structuredClone((entity as Task | undefined)?.subtasks ?? []) : [];

  const body =
    kind === 'task'
      ? taskFields(entity as Task | undefined, defaults)
      : kind === 'project'
        ? projectFields(entity as Project | undefined)
        : kind === 'page'
          ? pageFields(entity as Page | undefined, defaults)
          : areaFields(entity as Area | undefined, defaults);
  const container = $('#entity-fields');
  container.innerHTML = body.html;
  hydrateIcons(container);
  renderSubtasks();
  syncRepeat();
  const dialog = $<HTMLDialogElement>('#entity-dialog');
  if (!dialog.open) dialog.showModal();
  fields().title!.focus();
}

function renderSubtasks() {
  const holder = maybe('#subtask-editor');
  if (!holder) return;
  holder.innerHTML = subtasks
    .map(
      (s, i) =>
        html`<div class="subtask-row">
          <input
            type="checkbox"
            class="check small"
            aria-label="Concluir passo ${i + 1}"
            data-subtask-done="${s.id}"
            ${s.done ? 'checked' : ''}
          />
          <input
            type="text"
            class="input bare"
            aria-label="Passo ${i + 1}"
            data-subtask-title="${s.id}"
            value="${s.title}"
            maxlength="200"
          />
          <button
            type="button"
            class="icon-button small"
            aria-label="Remover passo ${i + 1}"
            data-action="remove-subtask"
            data-id="${s.id}"
          >
            ${icon('x')}
          </button>
        </div>`,
    )
    .join('');
}

function addSubtask() {
  const input = maybe<HTMLInputElement>('#new-subtask');
  const title = input?.value.trim();
  if (!input || !title) return;
  if (subtasks.length >= 200) return toast('Limite de 200 passos por tarefa.');
  subtasks.push({ id: newId(), title, done: false });
  input.value = '';
  renderSubtasks();
  input.focus();
}

/** The color picked in the swatches ("Sem cor" = undefined). */
const chosenTag = () => tagOf(form().querySelector<HTMLInputElement>('[name="tag"]:checked')?.value);

function setTag(entity: Project | Area, tag: ReturnType<typeof tagOf>) {
  if (tag) entity.tag = tag;
  else delete entity.tag;
}

function invalid(field: HTMLInputElement, message: string) {
  field.setCustomValidity(message);
  field.reportValidity();
}

function submit() {
  if (!editing) return;
  const v = fields();
  const title = v.title!.value.trim();
  if (!title) return invalid(v.title!, 'Escreva um título.');
  const { kind, id, defaults } = editing;
  const data = store.data;
  const now = new Date().toISOString();
  let created: Entity | null = null;

  if (kind === 'task') {
    const date = v.date!.value;
    const time = date ? v.time!.value : '';
    if (date && !isDateKey(date)) return invalid(v.date!, 'Escolha uma data válida.');
    if (time && !isTime(time)) return invalid(v.time!, 'Escolha um horário válido.');
    if (v.repeat!.value !== 'none' && !date) return invalid(v.date!, 'Defina o prazo para repetir esta tarefa.');
    const repetition = readRepeat(form(), date);
    addSubtask();
    let task = find.task(id);
    if (!task) {
      task = blankTask({ title });
      data.tasks.push(task);
      created = task;
    }
    const scheduleChanged = task.date !== date || task.repeat !== repetition.repeat;
    Object.assign(task, {
      title,
      notes: v.notes!.value.trim(),
      date,
      time,
      priority: v.priority!.value === 'high' ? 'high' : 'normal',
      projectId: v.projectId!.value,
      areaId: v.areaId!.value,
      milestoneId: milestonesOf(data, v.projectId!.value).some((m) => m.id === v.milestoneId?.value)
        ? v.milestoneId!.value
        : '',
      pinned: v.pinned!.checked,
      ...repetition,
      repeatDay: scheduleChanged || !task.repeatDay ? Number(date.slice(-2)) || 1 : task.repeatDay,
      subtasks: subtasks.map((s) => ({ ...s, title: s.title.trim() })).filter((s) => s.title),
    });
    const labels = checkedLabels(form()).filter((l) => data.labels.some((x) => x.id === l));
    if (labels.length) task.labels = labels;
    else delete task.labels;
    changeStatus(data.tasks, task, v.status!.value as Status);
  } else if (kind === 'project') {
    let project = find.project(id);
    if (!project) {
      project = { id: newId(), title, description: '', color: defaults.color ?? 'blue', archived: false, areaId: '' };
      data.projects.push(project);
      created = project;
    }
    // The saved grey `color` is kept as it is; the person's choice goes in `tag` (Pedido 046).
    Object.assign(project, {
      title,
      description: v.description!.value.trim(),
      archived: !!v.archived?.checked,
      areaId: v.areaId!.value,
    });
    setTag(project, chosenTag());
  } else if (kind === 'page') {
    let page = find.page(id);
    if (!page) {
      page = {
        id: newId(),
        title,
        areaId: '',
        projectId: '',
        favorite: false,
        updatedAt: now,
        blocks: defaults.blocks ?? [{ id: newId(), type: 'text', text: '', checked: false }],
      };
      data.pages.push(page);
      created = page;
    }
    Object.assign(page, {
      title,
      projectId: v.projectId!.value,
      areaId: v.areaId!.value,
      favorite: v.favorite!.checked,
      updatedAt: now,
    });
  } else {
    let area = find.area(id);
    if (!area) {
      area = { id: newId(), title, description: '', color: defaults.color ?? 'blue' };
      data.areas.push(area);
      created = area;
    }
    Object.assign(area, { title, description: v.description!.value.trim() });
    setTag(area, chosenTag());
  }

  $<HTMLDialogElement>('#entity-dialog').close();
  const message = id
    ? 'Alterações salvas.'
    : `${NAMES[kind][1][0]!.toUpperCase() + NAMES[kind][1].slice(1)} ${NAMES[kind][2] === 'Nova' ? 'criada' : 'criado'}.`;
  commit(message);
  if (created && kind === 'page') navigate('page', created.id);
  if (created && kind === 'area') {
    ui.areaTab = 'tasks';
    navigate('area', created.id);
  }
}

function remove() {
  if (!editing) return;
  const { kind, id } = editing;
  const data = store.data;
  const list: Entity[] =
    kind === 'task' ? data.tasks : kind === 'project' ? data.projects : kind === 'page' ? data.pages : data.areas;
  const index = list.findIndex((x) => x.id === id);
  if (index < 0) return;
  const [removed] = list.splice(index, 1);
  // Unlink (never delete) tasks and pages that belonged to a removed project or area.
  const unlinked: { entity: { projectId?: string; areaId?: string }; field: 'projectId' | 'areaId' }[] = [];
  const field = kind === 'project' ? 'projectId' : kind === 'area' ? 'areaId' : null;
  if (field)
    for (const entity of [...data.tasks, ...data.pages, ...(field === 'areaId' ? data.projects : [])] as {
      projectId?: string;
      areaId?: string;
    }[])
      if (entity[field] === id) {
        unlinked.push({ entity, field });
        entity[field] = '';
      }

  $<HTMLDialogElement>('#entity-dialog').close();
  if (ui.route.id === id)
    navigate(kind === 'task' ? 'all' : kind === 'page' ? 'pages' : kind === 'project' ? 'projects' : 'space');
  const message = field ? 'Excluído. Tarefas e páginas foram preservadas.' : 'Excluído.';
  commit(message, () => {
    list.splice(index, 0, removed!);
    unlinked.forEach(({ entity, field }) => (entity[field] = id));
    commit('Restaurado.');
  });
}

/** Copies the task being edited (open, unchecked steps, no link to the original) and opens the copy. */
function duplicate() {
  const original = editing?.kind === 'task' ? find.task(editing.id) : undefined;
  if (!original) return;
  const copy: Task = {
    ...structuredClone(original),
    id: newId(),
    title: original.title.slice(0, 192) + ' (cópia)',
    status: 'todo',
    done: false,
    completedAt: null,
    nextTaskId: '',
    generatedFrom: '',
    createdAt: new Date().toISOString(),
    subtasks: original.subtasks.map((s) => ({ ...s, id: newId(), done: false })),
  };
  store.data.tasks.push(copy);
  $<HTMLDialogElement>('#entity-dialog').close();
  commit('Tarefa duplicada.', () => {
    const index = store.data.tasks.findIndex((t) => t.id === copy.id);
    if (index >= 0) store.data.tasks.splice(index, 1);
    commit('Cópia removida.');
  });
  openEntity('task', copy);
}

export function setupEntityForm() {
  const element = form();
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    submit();
  });
  $('#entity-delete').addEventListener('click', remove);
  $('#entity-duplicate').addEventListener('click', duplicate);
  $('#entity-habit').addEventListener('click', () => {
    const task = editing?.kind === 'task' ? find.task(editing.id) : undefined;
    if (task) openHabitForm(undefined, task);
  });
  element.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement;
    target.setCustomValidity?.('');
    if (['date', 'repeat', 'repeatEvery', 'repeatUnit', 'repeatDays'].includes(target.name)) syncRepeat();
    if (target.name === 'date' || target.name === 'repeat') {
      const v = fields();
      v.date?.setCustomValidity('');
      if (v.time) v.time.disabled = !v.date?.value;
      maybe('[data-clear-date]', element)?.setAttribute('aria-pressed', String(!v.date?.value));
      maybe('.date-row', element)?.setAttribute('data-has-date', String(!!v.date?.value));
    }
    if (target.name === 'notes' || target.name === 'description') warnSecret('entity-' + target.name, target.value);
    if (target.dataset.subtaskTitle) {
      const step = subtasks.find((s) => s.id === target.dataset.subtaskTitle);
      if (step) step.title = target.value;
    }
  });
  element.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.name === 'date') target.dispatchEvent(new Event('input', { bubbles: true }));
    if (['repeat', 'repeatUnit', 'repeatDays'].includes(target.name)) syncRepeat();
    if (target.dataset.subtaskDone) {
      const step = subtasks.find((s) => s.id === target.dataset.subtaskDone);
      if (step) step.done = target.checked;
    }
  });
  element.addEventListener('keydown', (event) => {
    if ((event.target as HTMLElement).id === 'new-subtask' && event.key === 'Enter') {
      event.preventDefault();
      addSubtask();
    }
  });
  element.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-clear-date]')) {
      const date = fields().date!;
      date.value = '';
      date.dispatchEvent(new Event('input', { bubbles: true }));
      date.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (target.closest('[data-set-date]')) {
      // "Pôr data": starts on today and opens the calendar to change it (Pedido 036, item 4).
      const date = fields().date!;
      date.value = dateKey();
      date.dispatchEvent(new Event('input', { bubbles: true }));
      date.dispatchEvent(new Event('change', { bubbles: true }));
      date.focus();
      try {
        date.showPicker?.();
      } catch {
        /* some browsers only open it from a direct tap on the field */
      }
    }
    const action = target.closest<HTMLElement>('[data-action]');
    if (action?.dataset.action === 'add-subtask') addSubtask();
    if (action?.dataset.action === 'remove-subtask') {
      subtasks = subtasks.filter((s) => s.id !== action.dataset.id);
      renderSubtasks();
    }
  });
}
