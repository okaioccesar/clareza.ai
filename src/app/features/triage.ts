/**
 * "Joey, organiza pra mim" (Pedido 030, item 2): the Joey suggests a date and priority for every task
 * without a date (through the assistant-bridge, so the AI can improve it later). The person approves
 * all at once or one by one; every approval goes to "O que o Joey fez" with undo.
 */
import { logJoey } from '../../core/joey-log.ts';
import { newId } from '../../core/workspace.ts';
import { $, all, html, maybe } from '../dom.ts';
import { icon } from '../icons.ts';
import { find, save, store } from '../store.ts';
import { toast } from '../toast.ts';
import { dateLabel, weekday } from '../format.ts';
import { render } from '../render.ts';
import { sugerirOrganizacao, type TriageSuggestion } from './assistant-bridge.ts';
import { renderJoeyHistory, setJoeyState, undoJoeyEntry } from './joey.ts';

let suggestions: TriageSuggestion[] = [];
/** Suggestions the person unchecked: kept when one is approved alone and the list is redrawn. */
let unchecked = new Set<string>();
const dialog = () => $<HTMLDialogElement>('#triage-dialog');

const undatedTasks = () => store.data.tasks.filter((t) => !t.done && !t.date);

function whenLabel(s: TriageSuggestion) {
  const label = dateLabel(s.date);
  return /^\d/.test(label) ? `${weekday(s.date)}, ${label}` : label;
}

function checked(): string[] {
  return all<HTMLInputElement>('[data-triage-check]')
    .filter((c) => c.checked)
    .map((c) => c.dataset.triageCheck!);
}

function syncFooter() {
  const count = checked().length;
  const button = $<HTMLButtonElement>('#triage-approve-all');
  button.disabled = !count;
  button.textContent = `Aprovar selecionadas (${count})`;
}

function renderList() {
  const list = $('#triage-list');
  if (!suggestions.length) {
    list.innerHTML = html`<p class="muted triage-empty">Nenhuma tarefa sem data. Tudo no lugar.</p>`.html;
    $<HTMLButtonElement>('#triage-approve-all').disabled = true;
    return;
  }
  const sorted = [...suggestions].sort((a, b) => a.date.localeCompare(b.date));
  list.innerHTML = html`<ul class="triage-list">
    ${sorted.map(
      (s) =>
        html`<li class="triage-item" data-triage-item="${s.id}">
          <label class="triage-pick">
            <input
              type="checkbox"
              class="check small"
              data-triage-check="${s.id}"
              ${unchecked.has(s.id) ? '' : 'checked'}
              aria-label="Selecionar ${s.title}"
            />
            <span class="triage-text">
              <strong>${s.title}</strong>
              <small>${s.reason}</small>
            </span>
          </label>
          <span class="triage-when"
            >${icon('calendar')}${whenLabel(s)}${
              s.priority === 'high' ? html`<span class="priority">${icon('flag')}Alta</span>` : ''
            }</span
          >
          <button
            type="button"
            class="button secondary compact"
            data-triage-approve="${s.id}"
            aria-label="Aprovar só ${s.title}"
          >
            Aprovar
          </button>
        </li>`,
    )}
  </ul>`.html;
  syncFooter();
}

/** Applies the chosen suggestions with undo. */
export function approve(ids: string[]) {
  const data = store.data;
  const chosen = suggestions.filter((s) => ids.includes(s.id));
  const changes = [];
  const applied: TriageSuggestion[] = [];
  const previous = structuredClone(data);
  for (const s of chosen) {
    const task = find.task(s.id);
    if (!task || task.done) continue;
    changes.push({ id: task.id, date: task.date, priority: task.priority });
    task.date = s.date;
    task.priority = s.priority;
    task.repeatDay = Number(s.date.slice(-2));
    applied.push(s);
  }
  if (!applied.length) return;
  const label =
    applied.length === 1
      ? `${applied[0]!.title} → ${whenLabel(applied[0]!).toLocaleLowerCase('pt-BR')}`
      : `Organizou ${applied.length} tarefas sem data`;
  const entry = logJoey(data, { kind: 'triage', source: 'triagem', label, changes }, newId());
  if (!save()) {
    store.replace(previous);
    return;
  }
  const done = new Set(applied.map((s) => s.id));
  suggestions = suggestions.filter((s) => !done.has(s.id));
  render();
  setJoeyState('confirming');
  renderJoeyHistory();
  toast(applied.length === 1 ? `Joey organizou: ${label}.` : `Joey organizou ${applied.length} tarefas.`, () =>
    undoJoeyEntry(entry.id),
  );
  if (!suggestions.length) dialog().close();
  else renderList();
}

export async function openTriage() {
  const box = dialog();
  suggestions = [];
  unchecked = new Set();
  $('#triage-list').innerHTML = html`<p class="muted triage-empty">Pensando na sua semana…</p>`.html;
  $('#triage-summary').textContent = '';
  if (!box.open) box.showModal();
  setJoeyState('thinking');
  const undated = undatedTasks();
  suggestions = await sugerirOrganizacao(undated, store.data.tasks);
  setJoeyState('idle');
  $('#triage-summary').textContent = suggestions.length
    ? `Sugeri um dia para ${suggestions.length === 1 ? 'a tarefa' : `as ${suggestions.length} tarefas`} sem data, até 5 por dia; contas com prioridade alta. Marque e aprove em lote, ou aprove uma por vez.`
    : '';
  renderList();
}

export function setupTriage() {
  const box = dialog();
  box.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (!input.matches('[data-triage-check]')) return;
    if (input.checked) unchecked.delete(input.dataset.triageCheck!);
    else unchecked.add(input.dataset.triageCheck!);
    syncFooter();
  });
  box.addEventListener('click', (event) => {
    const one = (event.target as HTMLElement).closest<HTMLElement>('[data-triage-approve]');
    if (one) approve([one.dataset.triageApprove!]);
  });
  $('#triage-approve-all').addEventListener('click', () => approve(checked()));
  box.addEventListener('close', () => {
    suggestions = [];
    if (maybe('#triage-dialog [data-joey-avatar]')) setJoeyState('idle');
  });
}
