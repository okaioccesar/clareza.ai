/**
 * The Joey as a character (Pedido 030): the kangaroo head with visual states, its own voice (the browser's
 * speechSynthesis, pt-BR, no paid service), and everything it creates going through one path:
 * saved, recorded in "O que o Joey fez" and confirmed with a toast "Joey criou: …" with Desfazer.
 */
import type { CaptureInput } from '../../core/day.ts';
import { createTask } from '../../core/day.ts';
import type { Task } from '../../core/model.ts';
import { addDays, dateKey } from '../../core/dates.ts';
import { mainAccount, money, splitInstallments, type Transaction } from '../../core/finance.ts';
import { MAX_HABITS, type Habit } from '../../core/habits.ts';
import type { MoneyIntent } from '../../core/joey.ts';
import { canUndoJoey, logJoey, undoJoey, type JoeyLogEntry, type JoeySource } from '../../core/joey-log.ts';
import { newId } from '../../core/workspace.ts';
import { all, html, maybe, raw, storage, type Raw } from '../dom.ts';
import { icon, svg } from '../icons.ts';
import { save, store } from '../store.ts';
import { toast } from '../toast.ts';
import { dateLabel } from '../format.ts';
import { render } from '../render.ts';

// ——— The character ———

export type JoeyState = 'idle' | 'listening' | 'thinking' | 'confirming';
const STATE_LABEL: Record<JoeyState, string> = {
  idle: 'Joey',
  listening: 'Joey está ouvindo',
  thinking: 'Joey está pensando',
  confirming: 'Joey anotou',
};

/** Inner markup of an avatar: the head, a pulse ring (ouvindo), three dots (pensando) and a check (confirmando). */
function avatarInner(): string {
  return `<span class="joey-avatar-ring"></span>${svg('joey')}<span class="joey-avatar-dots"><i></i><i></i><i></i></span><span class="joey-avatar-check">${svg('check')}</span>`;
}

/** An avatar for templates. `live` avatars follow `setJoeyState`. */
export function joeyAvatar(size: 'sm' | 'md' | 'lg' = 'md', state: JoeyState = 'idle', live = false): Raw {
  return html`<span
    class="joey-avatar ${size}"
    data-state="${state}"
    ${live ? 'data-joey-avatar' : ''}
    role="img"
    aria-label="${STATE_LABEL[state]}"
    >${raw(avatarInner())}</span
  >`;
}

let stateTimer: ReturnType<typeof setTimeout> | undefined;
let current: JoeyState = 'idle';
export const joeyState = () => current;

/** Changes every live avatar (top bar, panel, assistant). "confirmando" goes back to "parado" by itself. */
export function setJoeyState(state: JoeyState) {
  clearTimeout(stateTimer);
  current = state;
  all('[data-joey-avatar]').forEach((el) => {
    el.dataset.state = state;
    el.setAttribute('aria-label', STATE_LABEL[state]);
  });
  if (state === 'confirming') stateTimer = setTimeout(() => setJoeyState('idle'), 1800);
}

function hydrateAvatars() {
  all('[data-joey-avatar]').forEach((el) => {
    if (!el.querySelector('.joey-avatar-ring')) el.innerHTML = avatarInner();
    el.dataset.state ||= 'idle';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', STATE_LABEL[el.dataset.state as JoeyState] ?? 'Joey');
  });
}

// ——— Its voice ———

export type VoicePreference = 'falar' | 'sempre' | 'nunca';
export const VOICE_KEY = 'joey.voz';

/** Default: the Joey answers out loud only when the person used "Falar". */
export function voicePreference(): VoicePreference {
  const saved = storage.get(VOICE_KEY);
  return saved === 'sempre' || saved === 'nunca' ? saved : 'falar';
}

/** Speaks a short confirmation in pt-BR with the browser's own voice. Returns whether it spoke. */
export function speak(text: string, viaVoice: boolean): boolean {
  const preference = voicePreference();
  if (preference === 'nunca' || (preference === 'falar' && !viaVoice)) return false;
  const synth = (window as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  const Utterance = (window as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
  if (!synth || !Utterance) return false;
  try {
    synth.cancel();
    const utterance = new Utterance(text);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.05;
    const voice = synth.getVoices?.().find((v) => v.lang?.toLowerCase().replace('_', '-') === 'pt-br');
    if (voice) utterance.voice = voice;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

/** "amanhã às 9", "hoje às 14 e 30", "dia 17 de dez." — how the Joey says a day out loud. */
export function spokenWhen(date: string, time = '', today = dateKey()): string {
  if (!date) return 'sem data';
  const label = dateLabel(date, today);
  const day = /^\d/.test(label) ? `dia ${label}` : label.toLocaleLowerCase('pt-BR');
  if (!time) return day;
  const [h, m] = time.split(':').map(Number);
  return `${day} às ${h}${m ? ` e ${m}` : ''}`;
}

const lower = (text: string) => (text ? text[0]!.toLocaleLowerCase('pt-BR') + text.slice(1) : text);
/** History items all start with a capital letter (Pedido 034), old entries included. */
export const upper = (text: string) => (text ? text[0]!.toLocaleUpperCase('pt-BR') + text.slice(1) : text);

// ——— Everything the Joey creates ———

/** Saves after a Joey change; on failure, puts the previous workspace back. */
function persist(previous: typeof store.data): boolean {
  if (save()) return true;
  store.replace(previous);
  return false;
}

/** Undoes one entry of the history (from the toast or from "O que o Joey fez"). */
export function undoJoeyEntry(id: string): boolean {
  const previous = structuredClone(store.data);
  const entry = store.data.joeyLog.find((e) => e.id === id);
  if (!entry || !undoJoey(store.data, id)) {
    toast('Isso já não existe mais. Nada para desfazer.');
    return false;
  }
  if (!persist(previous)) return false;
  render();
  renderJoeyHistory();
  toast(`Desfeito: ${entry.label}.`);
  return true;
}

function confirmCreated(entry: JoeyLogEntry, spoken: string, viaVoice: boolean) {
  setJoeyState('confirming');
  toast(`Joey criou: ${entry.label}.`, () => undoJoeyEntry(entry.id));
  speak(spoken, viaVoice);
  renderJoeyHistory();
}

/** A task created by the Joey (voice, typing in the panel or the AI). Throws when the input is invalid. */
export function joeyAddTask(
  input: CaptureInput,
  source: JoeySource,
  hooks: { beforeRender?: () => void } = {},
): Task | null {
  const data = store.data;
  const previous = structuredClone(data);
  const task = createTask(input, data);
  data.tasks.push(task);
  const when = task.date
    ? `${dateLabel(task.date).toLocaleLowerCase('pt-BR')}${task.time ? ' às ' + task.time : ''}`
    : 'sem data';
  const entry = logJoey(
    data,
    { kind: 'task', source, label: `${task.title} · ${when}`, created: [{ type: 'task', id: task.id }] },
    newId(),
  );
  if (!persist(previous)) return null;
  hooks.beforeRender?.();
  render();
  confirmCreated(entry, `Anotei: ${lower(task.title)} ${spokenWhen(task.date, task.time)}.`, source === 'voz');
  return task;
}

/** The account a money entry said to the Joey goes to: the main account, or the first one that is not a loan. */
export function joeyMoneyAccount(finance = store.data.finance) {
  return mainAccount(finance) ?? finance.accounts.find((a) => !a.archived && a.kind !== 'loan');
}

/** "Saída · R$ 50,00 · Mercado · Conta principal · hoje" — what the confirmation card shows (Pedido 034). */
export function moneyQuestion(m: MoneyIntent, today = dateKey(), account = joeyMoneyAccount()?.name ?? ''): string {
  const day =
    m.date === today
      ? 'hoje'
      : m.date === addDays(today, -1)
        ? 'ontem'
        : dateLabel(m.date, today).toLocaleLowerCase('pt-BR');
  return [m.kind === 'income' ? 'Entrada' : 'Saída', money(m.amount), m.description, account, day]
    .filter(Boolean)
    .join(' · ');
}

/** A money entry the person confirmed. Throws when there is no account to put it in. */
export function joeyAddMoney(m: MoneyIntent, source: JoeySource): Transaction | null {
  const data = store.data;
  const finance = data.finance;
  const account = joeyMoneyAccount(finance);
  if (!account) throw new Error('Para lançar dinheiro, crie primeiro uma conta em Dinheiro.');
  const previous = structuredClone(data);
  const categoryOk = finance.categories.some((c) => c.id === m.category && c.kind === m.kind);
  const [tx] = splitInstallments(
    {
      kind: m.kind,
      amount: m.amount,
      date: m.date,
      description: m.description,
      category: categoryOk ? m.category : m.kind === 'income' ? 'other-income' : 'other',
      accountId: account.id,
      toAccountId: '',
      billId: '',
      createdAt: new Date().toISOString(),
    },
    1,
    newId,
  );
  finance.transactions.push(tx!);
  const day = m.date === dateKey() ? 'hoje' : dateLabel(m.date).toLocaleLowerCase('pt-BR');
  const what =
    m.kind === 'income' ? `receita de ${money(m.amount)} (${m.description})` : `${money(m.amount)} em ${m.description}`;
  const entry = logJoey(
    data,
    { kind: 'money', source, label: `${upper(what)} · ${day}`, created: [{ type: 'transaction', id: tx!.id }] },
    newId(),
  );
  if (!persist(previous)) return null;
  render();
  confirmCreated(entry, `Lancei ${what} ${day}.`, source === 'voz');
  return tx!;
}

/** A habit created by the Joey ("criar hábito beber água"). */
export function joeyAddHabit(
  title: string,
  source: JoeySource,
  hooks: { beforeRender?: () => void } = {},
): Habit | null {
  const data = store.data;
  if (data.habits.filter((h) => !h.archived).length >= MAX_HABITS)
    throw new Error(`Você já tem ${MAX_HABITS} hábitos.`);
  const previous = structuredClone(data);
  const habit: Habit = {
    id: newId(),
    title: title.slice(0, 120),
    areaId: '',
    color: 'green',
    days: [],
    log: [],
    archived: false,
    createdAt: new Date().toISOString(),
  };
  data.habits.push(habit);
  const entry = logJoey(
    data,
    { kind: 'habit', source, label: `Hábito ${habit.title} · todo dia`, created: [{ type: 'habit', id: habit.id }] },
    newId(),
  );
  if (!persist(previous)) return null;
  hooks.beforeRender?.();
  render();
  confirmCreated(entry, `Criei o hábito ${lower(habit.title)}, todo dia.`, source === 'voz');
  return habit;
}

// ——— "O que o Joey fez" ———

const SOURCE_LABEL: Record<JoeySource, string> = {
  voz: 'Por voz',
  texto: 'Por escrito',
  ia: 'Pelo assistente',
  triagem: 'Organização',
};
const KIND_ICON = { task: 'check', money: 'wallet', habit: 'repeat', triage: 'calendar', plan: 'sparkle' } as const;

function when(at: string): string {
  if (!at) return '';
  const date = new Date(at);
  const day = dateLabel(dateKey(date));
  return `${day}, ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

export function joeyHistory(): Raw {
  const data = store.data;
  const entries = [...data.joeyLog].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  if (!entries.length)
    return html`<div class="joey-history-empty">
      ${joeyAvatar('lg')}
      <p>Ainda não fiz nada por aqui.</p>
      <small
        >Quando eu criar uma tarefa, um lançamento ou organizar sua semana, aparece aqui, com a opção de
        desfazer.</small
      >
    </div>`;
  return html`<ul class="joey-history-list">
    ${entries.map((entry) => {
      const undo = canUndoJoey(data, entry);
      return html`<li class="joey-history-item ${entry.undone ? 'undone' : ''}">
        <span class="joey-history-icon">${icon(KIND_ICON[entry.kind])}</span>
        <div class="joey-history-text">
          <strong>${upper(entry.label)}</strong>
          <small>${when(entry.at)} · ${SOURCE_LABEL[entry.source]}</small>
        </div>
        ${
          undo
            ? html`<button type="button" class="text-button" data-joey-undo="${entry.id}">Desfazer</button>`
            : html`<span class="joey-history-state">${entry.undone ? 'Desfeito' : 'Já removido'}</span>`
        }
      </li>`;
    })}
  </ul>`;
}

/** Refreshes the history list when it is on screen. */
export function renderJoeyHistory() {
  const box = maybe('#joey-history');
  if (box && !box.hidden) box.innerHTML = joeyHistory().html;
}

export function setupJoey() {
  hydrateAvatars();
  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest?.<HTMLElement>('[data-joey-undo]');
    if (button) undoJoeyEntry(button.dataset.joeyUndo!);
  });
  const select = maybe<HTMLSelectElement>('#joey-voice-preference');
  if (select) {
    select.value = voicePreference();
    select.addEventListener('change', () => {
      storage.set(VOICE_KEY, select.value);
      toast(
        select.value === 'nunca'
          ? 'O Joey não vai mais falar.'
          : select.value === 'sempre'
            ? 'O Joey vai responder em voz sempre.'
            : 'O Joey responde em voz quando você usar “Falar”.',
      );
    });
  }
}
