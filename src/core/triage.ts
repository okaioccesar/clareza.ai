/**
 * "Joey, organiza pra mim" (Pedido 030): suggests a date and priority for every open task without a date,
 * with simple local rules. Nothing is changed here: the person approves the suggestions.
 * - "pagar", "conta", "boleto"... → next business day, high priority;
 * - "ligar", "mandar", "responder"... → tomorrow (or the next day with room when tomorrow is full);
 * - the rest is spread over the next 7 days, at most ~5 tasks per day (counting what is already there).
 */
import type { Priority, Task } from './model.ts';
import { addDays, fromKey } from './dates.ts';

export interface TriageSuggestion {
  id: string;
  title: string;
  date: string;
  priority: Priority;
  /** Why the Joey chose this, in a few words. */
  reason: string;
}

export const MAX_PER_DAY = 5;
const PAY = /\b(pagar|paga|pague|conta|contas|boleto|boletos|fatura|imposto|ipva|iptu|aluguel|parcela|pix)\b/;
const CONTACT = /\b(ligar|liga|ligue|mandar|manda|mande|enviar|envia|responder|responde|whats|whatsapp)\b/;

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const isWeekend = (date: string) => [0, 6].includes(fromKey(date).getDay());

/** The first Monday–Friday after `today`. */
export function nextBusinessDay(today: string): string {
  let date = addDays(today, 1);
  while (isWeekend(date)) date = addDays(date, 1);
  return date;
}

/**
 * Suggestions for `undated` (open tasks without a date), given every task of the workspace (to know how
 * full each day already is). Pay and contact rules come first; the rest fills the emptiest days.
 */
export function suggestTriage(undated: Task[], allTasks: Task[], today: string): TriageSuggestion[] {
  const load = new Map<string, number>();
  for (const task of allTasks) if (!task.done && task.date) load.set(task.date, (load.get(task.date) ?? 0) + 1);
  const add = (date: string) => load.set(date, (load.get(date) ?? 0) + 1);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1));

  const open = undated.filter((t) => !t.done && !t.date);
  const out = new Map<string, TriageSuggestion>();
  const rest: Task[] = [];
  for (const task of open) {
    const title = fold(task.title);
    if (PAY.test(title)) {
      const date = nextBusinessDay(today);
      add(date);
      out.set(task.id, {
        id: task.id,
        title: task.title,
        date,
        priority: 'high',
        reason: 'Parece conta: próximo dia útil',
      });
    } else if (CONTACT.test(title)) {
      // Tomorrow, unless tomorrow is already full: then the first day with room.
      const tomorrow = addDays(today, 1);
      const date =
        (load.get(tomorrow) ?? 0) < MAX_PER_DAY
          ? tomorrow
          : (days.find((d) => (load.get(d) ?? 0) < MAX_PER_DAY) ?? tomorrow);
      add(date);
      out.set(task.id, {
        id: task.id,
        title: task.title,
        date,
        priority: task.priority,
        reason: date === tomorrow ? 'Contato rápido: amanhã' : 'Contato rápido: amanhã está cheio',
      });
    } else rest.push(task);
  }
  // High priority first, then the oldest: they get the earliest free days.
  rest.sort(
    (a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.createdAt.localeCompare(b.createdAt),
  );
  for (const task of rest) {
    const free = days.filter((d) => (load.get(d) ?? 0) < MAX_PER_DAY);
    const pool = free.length ? free : days;
    // The emptiest day; on a tie, the earliest one.
    const date = pool.reduce((best, d) => ((load.get(d) ?? 0) < (load.get(best) ?? 0) ? d : best), pool[0]!);
    add(date);
    out.set(task.id, {
      id: task.id,
      title: task.title,
      date,
      priority: task.priority,
      reason: 'Dia mais livre da semana',
    });
  }
  // Same order as the "Sem data" list.
  return open.map((t) => out.get(t.id)!);
}
