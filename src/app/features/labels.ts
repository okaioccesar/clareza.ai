/**
 * Task labels, Trello style (Pedido 046): the person creates, renames, recolors and deletes labels
 * (Preferências → Etiquetas, or right in the task form) and applies several to a task. They are
 * separate from the Alta/Normal priority. Stored in the workspace (`labels`) and on each task (`labels`
 * ids), so they sync through the same saved workspace as everything else.
 */
import {
  TAG_COLORS,
  TAG_LABEL,
  createLabel,
  createSuggested,
  deleteLabel,
  tagOf,
  updateLabel,
  type Label,
  type TagColor,
} from '../../core/labels.ts';
import { all, html, maybe, type Raw } from '../dom.ts';
import { hydrateIcons, icon } from '../icons.ts';
import { save, store } from '../store.ts';
import { toast } from '../toast.ts';
import { commit } from '../render.ts';

/** The next color nobody uses yet (so new labels differ), or the first one. */
function nextColor(): TagColor {
  const used = new Set(store.data.labels.map((l) => l.color));
  return TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[store.data.labels.length % TAG_COLORS.length]!;
}

export const labelPill = (label: Label): Raw =>
  html`<span class="label-pill" data-tag="${label.color}" title="Etiqueta: ${label.name}">${label.name}</span>`;

// ——— Selector inside the task form ———

/** Checkbox pills for each label + a field to create one; "Criar sugeridas" when there is none. */
export function labelSelector(selected: readonly string[]): Raw {
  const labels = store.data.labels;
  return html`<div class="field label-field" id="label-selector">
    <span>Etiquetas <span class="optional">várias, separadas da prioridade</span></span>
    ${
      labels.length
        ? html`<div class="label-options" role="group" aria-label="Etiquetas da tarefa">
            ${labels.map(
              (l) =>
                html`<label class="label-option"
                  ><input
                    type="checkbox"
                    name="labels"
                    value="${l.id}"
                    ${selected.includes(l.id) ? 'checked' : ''}
                  /><span class="label-pill" data-tag="${l.color}">${icon('check')}${l.name}</span></label
                >`,
            )}
          </div>`
        : html`<p class="small muted label-empty">
            Nenhuma etiqueta ainda.
            <button type="button" class="text-button" data-label-action="suggested">
              Criar sugeridas (Urgente, Cliente, Rua, Casa)
            </button>
          </p>`
    }
    <div class="label-new">
      <input
        class="input"
        id="new-label-name"
        maxlength="40"
        placeholder="Nova etiqueta…"
        aria-label="Nome da nova etiqueta"
      />
      <button type="button" class="button secondary" data-label-action="create-inline">${icon('plus')}Criar</button>
    </div>
  </div>`;
}

function refreshSelector() {
  const holder = maybe('#label-selector');
  if (!holder) return;
  const checked = all<HTMLInputElement>('[name="labels"]:checked', holder).map((box) => box.value);
  const typed = maybe<HTMLInputElement>('#new-label-name', holder)?.value ?? '';
  holder.outerHTML = labelSelector(checked).html;
  const next = maybe('#label-selector')!;
  hydrateIcons(next);
  return { next, typed };
}

/** Creates the label typed in the task form and checks it right away. */
function createInline() {
  const input = maybe<HTMLInputElement>('#new-label-name');
  const name = input?.value.trim();
  if (!input || !name) return input?.focus();
  const label = createLabel(store.data, name, nextColor());
  if (!label) return toast('Limite de 50 etiquetas.');
  save();
  const result = refreshSelector();
  const box = result?.next.querySelector<HTMLInputElement>(`[name="labels"][value="${label.id}"]`);
  if (box) box.checked = true;
  maybe<HTMLInputElement>('#new-label-name')?.focus();
}

function suggestedInSelector() {
  createSuggested(store.data);
  save();
  refreshSelector();
}

/** Ids checked in the task form. */
export const checkedLabels = (form: HTMLFormElement): string[] =>
  all<HTMLInputElement>('[name="labels"]:checked', form).map((box) => box.value);

// ——— Preferências → Etiquetas ———

export function renderLabelManager() {
  const holder = maybe('#label-manager');
  if (!holder) return;
  const labels = store.data.labels;
  const counts = new Map<string, number>();
  for (const t of store.data.tasks) for (const id of t.labels ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
  holder.innerHTML = html`${
      labels.length
        ? html`<ul class="label-list">
            ${labels.map(
              (l) =>
                html`<li class="label-row">
                  ${labelPill(l)}
                  <input
                    class="input compact"
                    data-label-name="${l.id}"
                    value="${l.name}"
                    maxlength="40"
                    aria-label="Nome da etiqueta ${l.name}"
                  />
                  <select class="select compact" data-label-color="${l.id}" aria-label="Cor da etiqueta ${l.name}">
                    ${TAG_COLORS.map((c) => html`<option value="${c}" ${c === l.color ? 'selected' : ''}>${TAG_LABEL[c]}</option>`)}
                  </select>
                  <small class="muted label-count" title="Tarefas com esta etiqueta">${counts.get(l.id) ?? 0}</small>
                  <button
                    type="button"
                    class="icon-button small"
                    data-label-action="delete"
                    data-id="${l.id}"
                    aria-label="Excluir etiqueta ${l.name}"
                    title="Excluir (sai das tarefas)"
                  >
                    ${icon('x')}
                  </button>
                </li>`,
            )}
          </ul>`
        : html`<p class="small muted">
            Nenhuma etiqueta ainda.
            <button type="button" class="text-button" data-label-action="suggested">Criar sugeridas</button>
            <span>(Urgente, Cliente, Rua, Casa)</span>
          </p>`
    }
    <div class="label-new">
      <input
        class="input"
        id="manager-label-name"
        maxlength="40"
        placeholder="Nova etiqueta…"
        aria-label="Nome da nova etiqueta"
      />
      <select class="select compact" id="manager-label-color" aria-label="Cor da nova etiqueta">
        ${TAG_COLORS.map((c) => html`<option value="${c}" ${c === nextColor() ? 'selected' : ''}>${TAG_LABEL[c]}</option>`)}
      </select>
      <button type="button" class="button secondary" data-label-action="create">${icon('plus')}Criar</button>
    </div>`.html;
  hydrateIcons(holder);
}

function changed(message: string, undo?: () => void) {
  commit(message, undo);
  renderLabelManager();
}

function createFromManager() {
  const input = maybe<HTMLInputElement>('#manager-label-name');
  const name = input?.value.trim();
  if (!input || !name) return input?.focus();
  const color = tagOf(maybe<HTMLSelectElement>('#manager-label-color')?.value) ?? nextColor();
  if (!createLabel(store.data, name, color)) return toast('Limite de 50 etiquetas.');
  changed('Etiqueta criada.');
  maybe<HTMLInputElement>('#manager-label-name')?.focus();
}

function removeLabel(id: string) {
  const previous = structuredClone(store.data);
  const count = deleteLabel(store.data, id);
  changed(
    count ? `Etiqueta excluída e tirada de ${count} ${count === 1 ? 'tarefa' : 'tarefas'}.` : 'Etiqueta excluída.',
    () => {
      store.replace(previous);
      changed('Etiqueta restaurada.');
    },
  );
}

export function setupLabels() {
  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest?.<HTMLElement>('[data-label-action]');
    if (!button) return;
    const action = button.dataset.labelAction;
    const inManager = !!button.closest('#label-manager');
    if (action === 'create-inline') createInline();
    else if (action === 'create') createFromManager();
    else if (action === 'delete') removeLabel(button.dataset.id ?? '');
    else if (action === 'suggested') {
      if (inManager) {
        createSuggested(store.data);
        changed('Etiquetas sugeridas criadas.');
      } else suggestedInSelector();
    }
  });
  document.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.dataset.labelName && updateLabel(store.data, target.dataset.labelName, { name: target.value }))
      changed('Etiqueta renomeada.');
    else if (target.dataset.labelColor && updateLabel(store.data, target.dataset.labelColor, { color: target.value }))
      changed('Cor da etiqueta alterada.');
  });
  document.addEventListener('keydown', (event) => {
    const id = (event.target as HTMLElement).id;
    if (event.key !== 'Enter' || (id !== 'new-label-name' && id !== 'manager-label-name')) return;
    event.preventDefault();
    if (id === 'new-label-name') createInline();
    else createFromManager();
  });
}
