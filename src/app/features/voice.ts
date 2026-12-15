/**
 * The kangaroo in the top bar opens a small panel with two ways to capture a task:
 * "Falar" (the browser's own speech recognition, pt-BR: no cost, no external API) and
 * "Escrever" (a text field). Both follow the same path: the assistant-bridge interprets the sentence
 * (task, money or habit) and the Joey creates it with undo. Money waits for a confirmation card.
 * Browsers without speech recognition (e.g. Firefox) go straight to "Escrever".
 */
import { voiceError } from '../../core/voice.ts';
import type { MoneyIntent } from '../../core/joey.ts';
import type { JoeySource } from '../../core/joey-log.ts';
import { $ } from '../dom.ts';
import { toast } from '../toast.ts';
import { interpretar } from './assistant-bridge.ts';
import {
  joeyAddHabit,
  joeyAddMoney,
  joeyAddTask,
  joeyMoneyAccount,
  joeyState,
  moneyQuestion,
  setJoeyState,
} from './joey.ts';
import { openTxForm } from './finance.ts';

interface Recognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const speechSupported = () => Boolean(recognitionClass());

const panel = () => $<HTMLDialogElement>('#joey-panel');
const form = () => $<HTMLFormElement>('#voice-form');
const field = () => $<HTMLInputElement>('#voice-text');

/** A message inside the panel while it is open (a toast would sit behind it), or a toast otherwise. */
function say(message: string) {
  if (panel().open) $('#joey-status').textContent = message;
  else toast(message);
}

let pendingMoney: { money: MoneyIntent; source: JoeySource } | null = null;

/** "Saída · R$ 50,00 · Mercado · Conta principal · hoje" Confirmar / Editar: money is saved only after this. */
function askMoney(money: MoneyIntent, source: JoeySource) {
  pendingMoney = { money, source };
  $('#joey-confirm-text').textContent = moneyQuestion(money);
  $('#joey-confirm').hidden = false;
  $('.joey-choices', panel()).hidden = true;
  form().hidden = true;
  $('#joey-status').textContent = '';
  setJoeyState('idle');
  $<HTMLButtonElement>('#joey-confirm-yes').focus();
}

function confirmMoney() {
  if (!pendingMoney) return;
  const { money, source } = pendingMoney;
  try {
    if (joeyAddMoney(money, source)) {
      pendingMoney = null;
      panel().close();
    }
  } catch (error) {
    say((error as Error).message);
  }
}

function editMoney() {
  if (!pendingMoney) return;
  const { money } = pendingMoney;
  pendingMoney = null;
  panel().close();
  openTxForm(undefined, {
    kind: money.kind,
    amount: money.amount,
    description: money.description,
    category: money.category,
    date: money.date,
    accountId: joeyMoneyAccount()?.id,
  });
}

/**
 * What was said ("voz") or typed ("texto") to the Joey: interpreted by the assistant-bridge, then created
 * with undo (task, habit) or confirmed first (money). Resolves true when something was created or is waiting
 * for confirmation.
 */
export async function handleJoeyText(text: string, source: JoeySource = 'texto'): Promise<boolean> {
  setJoeyState('thinking');
  let intent;
  try {
    intent = await interpretar(text);
  } catch {
    setJoeyState('idle');
    say('Não consegui entender agora. Tente de novo.');
    return false;
  }
  if (intent.kind === 'none') {
    setJoeyState('idle');
    say('Não entendi. Tente de novo, por exemplo: "pagar luz amanhã às 9h" ou "gastei 50 no mercado".');
    return false;
  }
  if (intent.kind === 'money') {
    askMoney(intent.money, source);
    return true;
  }
  try {
    const close = { beforeRender: () => panel().close() };
    const created =
      intent.kind === 'habit'
        ? joeyAddHabit(intent.habit.title, source, close)
        : joeyAddTask(intent.task, source, close);
    if (!created) setJoeyState('idle');
    return Boolean(created);
  } catch (error) {
    setJoeyState('idle');
    say((error as Error).message);
    return false;
  }
}

let current: Recognition | null = null;

function setListening(listening: boolean) {
  const button = $('#joey-speak');
  button.classList.toggle('listening', listening);
  if (listening) setJoeyState('listening');
  else if (joeyState() === 'listening') setJoeyState('idle');
  button.setAttribute('aria-pressed', String(listening));
  $('strong', button).textContent = listening ? 'Ouvindo…' : 'Falar';
  $('small', button).textContent = listening ? 'Toque para parar' : 'Toque e diga a tarefa';
}

/** Shows the text field (also the fallback when speech is unavailable or fails). */
function showWrite(message = '') {
  form().hidden = false;
  $('#joey-write').setAttribute('aria-expanded', 'true');
  $('#joey-status').textContent = message;
  field().focus();
}

function listen() {
  const Speech = recognitionClass();
  if (!Speech) return showWrite('Seu navegador não reconhece voz. Escreva aqui.');
  if (current) {
    current.stop();
    return;
  }
  const recognition = new Speech();
  recognition.lang = 'pt-BR';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  let heard = '';
  recognition.onresult = (event) => {
    heard = event.results[0]?.[0]?.transcript ?? '';
  };
  let failed = false;
  recognition.onerror = (event) => {
    current = null;
    failed = true;
    setListening(false);
    const { message, typing } = voiceError(event.error);
    if (typing) showWrite(message);
    else if (message) say(message);
  };
  recognition.onend = () => {
    current = null;
    setListening(false);
    if (heard.trim()) handleJoeyText(heard, 'voz');
    else if (!failed) say(voiceError('no-speech').message);
  };
  current = recognition;
  $('#joey-status').textContent = '';
  try {
    recognition.start();
    setListening(true);
  } catch {
    current = null;
    showWrite();
  }
}

export function openJoeyPanel() {
  const dialog = panel();
  if (dialog.open) return;
  reset();
  dialog.showModal();
  $<HTMLButtonElement>('#joey-speak').focus();
}

/** Back to the two choices, and stops listening (closing with Esc, outside tap or after the task). */
function reset() {
  if (current) {
    const recognition = current;
    current = null;
    recognition.onend = null;
    recognition.stop();
  }
  setListening(false);
  pendingMoney = null;
  $('#joey-confirm').hidden = true;
  $('.joey-choices', panel()).hidden = false;
  form().reset();
  form().hidden = true;
  $('#joey-write').setAttribute('aria-expanded', 'false');
  $('#joey-status').textContent = '';
}

export function setupVoice() {
  $('#joey-open').addEventListener('click', openJoeyPanel);
  const dialog = panel();
  dialog.addEventListener('close', reset);
  // The panel's content fills an inner box: a click on the dialog itself is a tap on the backdrop.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  $('#joey-speak').addEventListener('click', listen);
  $('#joey-write').addEventListener('click', () => showWrite());
  form().addEventListener('submit', (event) => {
    event.preventDefault();
    handleJoeyText(field().value, 'texto').then((ok) => {
      if (!ok && panel().open) field().focus();
    });
  });
  $('#joey-confirm-yes').addEventListener('click', confirmMoney);
  $('#joey-confirm-edit').addEventListener('click', editMoney);
}
