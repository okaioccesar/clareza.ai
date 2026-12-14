/**
 * Voice capture on "Hoje": tap the big button, speak, and the sentence becomes a task.
 * Uses the browser's own speech recognition (Web Speech API, pt-BR): no cost, no external API.
 * Browsers without it (e.g. Firefox) get a text field instead, which follows the same path.
 */
import { dateKey } from '../../core/dates.ts';
import { voiceToTask } from '../../core/voice.ts';
import { maybe } from '../dom.ts';
import { render } from '../render.ts';
import { toast } from '../toast.ts';
import { ui } from '../ui.ts';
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

/** Creates the task from what was said (or typed in the fallback). Returns true when a task was added. */
export function addSpokenTask(text: string): boolean {
  const input = voiceToTask(text, dateKey());
  if (!input.title) {
    toast('Não entendi a tarefa. Tente de novo, por exemplo: "pagar luz amanhã às 9h".');
    return false;
  }
  try {
    return Boolean(addTask(input, { beforeRender: () => (ui.voice = 'idle') }));
  } catch (error) {
    toast((error as Error).message);
    return false;
  }
}

let current: Recognition | null = null;

function setVoice(state: typeof ui.voice) {
  ui.voice = state;
  render();
  if (state === 'typing') maybe<HTMLInputElement>('#voice-text')?.focus();
}

function listen() {
  const Speech = recognitionClass();
  if (!Speech) return setVoice('typing');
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
  recognition.onerror = (event) => {
    current = null;
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      toast('Sem acesso ao microfone. Escreva a tarefa no campo.');
      setVoice('typing');
    } else if (event.error === 'no-speech') toast('Não ouvi nada. Toque e fale de novo.');
  };
  recognition.onend = () => {
    current = null;
    if (ui.voice === 'listening') setVoice('idle');
    if (heard.trim()) addSpokenTask(heard);
  };
  current = recognition;
  try {
    recognition.start();
    setVoice('listening');
  } catch {
    current = null;
    setVoice('typing');
  }
}

export function setupVoice() {
  document.addEventListener('click', (event) => {
    const target = (event.target as HTMLElement).closest?.<HTMLElement>('[data-voice]');
    if (!target) return;
    if (target.dataset.voice === 'start') listen();
    else if (target.dataset.voice === 'cancel') setVoice('idle');
  });
  document.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement;
    if (form.id !== 'voice-form') return;
    event.preventDefault();
    const input = form.elements.namedItem('text') as HTMLInputElement;
    if (!addSpokenTask(input.value)) input.focus();
  });
}
