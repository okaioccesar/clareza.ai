/**
 * Turns what the person said to the voice button into a quick-capture task.
 * "Adicionar tarefa pagar luz amanhã às 9h" -> { title: 'Pagar luz', date: tomorrow, time: '09:00' }.
 * Runs locally (no API): the browser's speech recognition gives the text, this cleans it up.
 */
import { extractDate } from './assistant.ts';
import type { CaptureInput } from './day.ts';

/** Spoken commands that start a request but are not part of the task title. */
const COMMANDS =
  /^(?:(?:por favor|joey)[,\s]+)*(?:(?:adicionar|adicione|adiciona|criar|crie|cria|anotar|anote|anota|colocar|coloca|coloque)(?:\s+(?:uma?|a|o))?(?:\s+(?:nova|novo))?(?:\s+(?:tarefa|lembrete))?|(?:uma?\s+)?(?:nova|novo)\s+(?:tarefa|lembrete)|tarefa|lembrete)(?:\s*(?::|,|-|de|para|pra)(?=\s|$))?(?:\s+|$)/i;
const REMIND = /^(?:me\s+)?(?:lembr[ae]r?|lembre-me|lembra)(?:\s+(?:me|de|que|para|pra))*\s+/i;

/** Finds a time like "às 15h", "15:30", "15h30" or "às 9 horas" and returns it as HH:MM. */
export function extractTime(text: string): { time: string; matched: string } {
  const match =
    text.match(/(?:(?<=^|\s)[àa]s\s+)?\b(\d{1,2})\s*(?:horas?\b|h|:)\s*(\d{2})?(?:\s*min(?:utos)?\b)?/i) ??
    text.match(/(?<=^|\s)[àa]s\s+(\d{1,2})\b()/i);
  if (!match) return { time: '', matched: '' };
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  if (hours > 23 || minutes > 59) return { time: '', matched: '' };
  return { time: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`, matched: match[0] };
}

export function voiceToTask(spoken: string, today: string): CaptureInput {
  let text = String(spoken || '')
    .replace(/\s+/g, ' ')
    .trim();
  text = text.replace(REMIND, '').replace(COMMANDS, '').replace(REMIND, '');

  const date = extractDate(text, today);
  if (date.matched && !date.invalid) text = text.replace(date.matched, ' ');
  const time = extractTime(text);
  if (time.matched) text = text.replace(time.matched, ' ');

  const title = text
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:para|pra|no dia|na|no|em|de)\s*$/i, '')
    .replace(/^(?:de|para|pra|que)\s+/i, '')
    .replace(/[\s,.;:!?-]+$/, '')
    .trim();
  return {
    // "Lembrete às 15h" alone still becomes something to remember at that time.
    title: title ? title[0]!.toLocaleUpperCase('pt-BR') + title.slice(1) : time.time || date.matched ? 'Lembrete' : '',
    // Spoken on "Hoje": without a day it goes to today, like the quick capture there.
    date: date.date || today,
    time: time.time,
  };
}

/**
 * A clear message (pt-BR) for each speech recognition error, and whether to open the text field instead.
 * Codes from the Web Speech API: https://wicg.github.io/speech-api/#speechreco-error
 */
export function voiceError(code: string): { message: string; typing: boolean } {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        message: 'Sem permissão para o microfone. Libere nas configurações do navegador ou escreva aqui.',
        typing: true,
      };
    case 'audio-capture':
      return { message: 'Não encontrei um microfone funcionando. Escreva a tarefa aqui.', typing: true };
    case 'network':
      return { message: 'Sem internet para reconhecer a voz. Escreva a tarefa aqui.', typing: true };
    case 'language-not-supported':
      return { message: 'Este navegador não reconhece voz em português. Escreva a tarefa aqui.', typing: true };
    case 'no-speech':
      return { message: 'Não ouvi nada. Toque e fale de novo, mais perto do celular.', typing: false };
    case 'aborted':
      return { message: '', typing: false };
    default:
      return { message: 'Não consegui ouvir. Tente de novo ou escreva a tarefa.', typing: false };
  }
}
