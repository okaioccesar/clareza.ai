/** Human-readable labels for dates and statuses (pt-BR). */
import { addDays, dateKey, fromKey } from '../core/dates.ts';
import type { Repeat, Status } from '../core/model.ts';

export const STATUS_LABEL: Record<Status, string> = { todo: 'A fazer', doing: 'Em andamento', done: 'Concluída' };
export const REPEAT_LABEL: Record<Repeat, string> = {
  none: 'Não repetir',
  daily: 'Todos os dias',
  weekly: 'Toda semana',
  monthly: 'Todo mês',
  yearly: 'Todo ano',
};
/** Branco Puro (Pedido 045): the five keys are greys; green and purple are shown as rings. */
export const COLOR_LABEL = {
  blue: 'Preto',
  green: 'Cinza (anel)',
  orange: 'Grafite',
  rose: 'Prata',
  purple: 'Chumbo (anel)',
} as const;

/** "Hoje", "Amanhã", "Ontem" or "12 de out.". */
export function dateLabel(key: string, today = dateKey()): string {
  if (!key) return 'Sem prazo';
  if (key === today) return 'Hoje';
  if (key === addDays(today, 1)) return 'Amanhã';
  if (key === addDays(today, -1)) return 'Ontem';
  const date = fromKey(key);
  const sameYear = date.getFullYear() === fromKey(today).getFullYear();
  return date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/** "12 de out." regardless of today, for ranges. */
export function shortDate(key: string): string {
  return fromKey(key).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Compact date for chart axes: "9 dez" (Pedido 030, item 5). */
export function axisDate(key: string): string {
  const date = fromKey(key);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function rangeLabel(start: string, end: string): string {
  return `${shortDate(start)} – ${shortDate(end)}`;
}

export function weekday(key: string, style: 'short' | 'long' = 'short'): string {
  return fromKey(key).toLocaleDateString('pt-BR', { weekday: style }).replace('.', '');
}

export function longToday(now = new Date()): string {
  return now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function greeting(now = new Date()): string {
  const hour = now.getHours();
  return hour < 5 ? 'Boa noite' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
}

/** One decimal with a comma, as written in Portuguese: 0.7 → "0,7", 2 → "2". */
export function decimal(n: number, digits = 1): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: digits });
}
