/**
 * The kangaroo in the top bar opens a small panel with two ways to capture a task:
 * "Falar" (the browser's own speech recognition, pt-BR: no cost, no external API) and
 * "Escrever" (a text field). Both follow the same path: the sentence becomes a task.
 * Browsers without speech recognition (e.g. Firefox) go straight to "Escrever".
 */
import { dateKey } from '../../core/dates.ts';
import { voiceError, voiceToTask } from '../../core/voice.ts';
import { $ } from '../dom.ts';
import { toast } from '../toast.ts';
import { addTask } from './actions.ts';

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

/** Creates the task from what was said or typed. Returns true when a task was added (and closes the panel). */
export function addSpokenTask(text: string): boolean {
  const input = voiceToTask(text, dateKey());
  if (!input.title) {
    say('Não entendi a tarefa. Tente de novo, por exemplo: "pagar luz amanhã às 9h".');
    return false;
  }
  try {
    const task = addTask(input, { named: true, beforeRender: () => panel().close() });
    return Boolean(task);
  } catch (error) {
    say((error as Error).message);
    return false;
  }
}

let current: Recognition | null = null;

function setListening(listening: boolean) {
  const button = $('#joey-speak');
  button.classList.toggle('listening', listening);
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
    if (heard.trim()) addSpokenTask(heard);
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
    if (!addSpokenTask(field().value)) field().focus();
  });
}
