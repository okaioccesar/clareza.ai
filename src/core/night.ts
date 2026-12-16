/**
 * "Resumo da noite" (Pedido 030, item 11): from a chosen hour, the Joey closes the day — what was done,
 * what is left and the day's money — and offers to move what is left to tomorrow. Moving is recorded in
 * the Joey's history (kind "plan") with the previous dates, so it can be undone like everything else.
 * Pure functions: no DOM, easy to test.
 */
import type { JoeyChange } from './joey-log.ts';
import type { Task, Workspace } from './model.ts';
import { addDays, dateKey } from './dates.ts';
import { dayTasks } from './day.ts';

/** Default hour for the evening card (19h). Saved per device as "HH" or "off". */
export const NIGHT_DEFAULT_HOUR = 19;

/** Reads the saved preference: an hour 0–23, or null when the summary is off. */
export function nightHour(saved: string | null): number | null {
  if (saved === 'off') return null;
  const hour = Number(saved);
  return saved !== null && saved !== '' && Number.isInteger(hour) && hour >= 0 && hour <= 23
    ? hour
    : NIGHT_DEFAULT_HOUR;
}

/** Whether the evening card shows now. */
export function isNightTime(saved: string | null, now = new Date()): boolean {
  const hour = nightHour(saved);
  return hour !== null && now.getHours() >= hour;
}

export interface NightSummary {
  done: Task[];
  /** Tasks dated today or earlier that are still open (what moves to tomorrow). */
  left: Task[];
  /** Cents that came in and went out today (transfers do not count). */
  income: number;
  expenses: number;
}

export function nightSummary(workspace: Workspace, today = dateKey()): NightSummary {
  let income = 0;
  let expenses = 0;
  for (const t of workspace.finance.transactions) {
    if (t.date !== today) continue;
    if (t.kind === 'income') income += t.amount;
    else if (t.kind === 'expense') expenses += t.amount;
  }
  return {
    done: dayTasks(workspace, 'done', today),
    left: workspace.tasks.filter((t) => !t.done && !!t.date && t.date <= today),
    income,
    expenses,
  };
}

/**
 * Moves every open task dated today or earlier to tomorrow, in place. Returns the previous date and
 * priority of each moved task (for the Joey's history and its undo).
 */
export function planTomorrow(workspace: Workspace, today = dateKey()): JoeyChange[] {
  const tomorrow = addDays(today, 1);
  const changes: JoeyChange[] = [];
  for (const task of nightSummary(workspace, today).left) {
    changes.push({ id: task.id, date: task.date, priority: task.priority });
    task.date = tomorrow;
    task.repeatDay = Number(tomorrow.slice(-2));
  }
  return changes;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What the Joey says out loud ("Fechei seu dia: …"). `money` formats cents. */
export function nightSpeech(summary: NightSummary, money: (cents: number) => string): string {
  const parts = [
    summary.done.length
      ? `você concluiu ${count(summary.done.length, 'tarefa', 'tarefas')}`
      : 'hoje nada foi concluído',
  ];
  parts.push(
    summary.left.length
      ? `${count(summary.left.length, 'tarefa ficou', 'tarefas ficaram')} em aberto`
      : 'não ficou nada para trás',
  );
  if (summary.income || summary.expenses) {
    const cash: string[] = [];
    if (summary.income) cash.push(`entrou ${money(summary.income)}`);
    if (summary.expenses) cash.push(`saiu ${money(summary.expenses)}`);
    parts.push(cash.join(' e '));
  }
  return `Fechei seu dia: ${parts.join(', ')}.`;
}
