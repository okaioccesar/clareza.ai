/**
 * Numbers behind the dashboard. Everything is derived from `completedAt` and due dates,
 * so no extra history needs to be stored.
 */
import type { Task, Workspace } from './model.ts';
import { addDays, dateKey, fromKey, weekStart } from './dates.ts';
import { effectiveArea } from './workspace.ts';

export interface DayCount {
  date: string;
  count: number;
}

/** Local calendar day on which a task was completed ('' if not completed). */
export const completedOn = (task: Task) => (task.done && task.completedAt ? dateKey(new Date(task.completedAt)) : '');

function countsByDay(workspace: Workspace): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of workspace.tasks) {
    const day = completedOn(task);
    if (day) counts.set(day, (counts.get(day) || 0) + 1);
  }
  return counts;
}

/** Completions per day for the `days` days ending on `today` (oldest first). */
export function dailyCompletions(workspace: Workspace, days: number, today = dateKey()): DayCount[] {
  const counts = countsByDay(workspace);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    return { date, count: counts.get(date) || 0 };
  });
}

/**
 * Consecutive days with at least one completion. A day without completions only
 * breaks the streak once it is over, so "today" still counts as in progress.
 */
export function streak(workspace: Workspace, today = dateKey()): { current: number; best: number } {
  const counts = countsByDay(workspace);
  // Checking a habit also keeps the streak alive.
  for (const habit of workspace.habits) for (const day of habit.log) counts.set(day, (counts.get(day) || 0) + 1);
  let current = 0;
  let cursor = counts.get(today) ? today : addDays(today, -1);
  while (counts.get(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  let best = 0;
  let run = 0;
  let previous = '';
  for (const day of [...counts.keys()].sort()) {
    run = previous && addDays(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return { current, best: Math.max(best, current) };
}

export interface Comparison {
  current: number;
  previous: number;
  /** Percent change, or null when there is nothing to compare with. */
  change: number | null;
}

/** Last 7 days against the 7 days before. */
export function weeklyComparison(workspace: Workspace, today = dateKey()): Comparison {
  const days = dailyCompletions(workspace, 14, today);
  const previous = days.slice(0, 7).reduce((sum, d) => sum + d.count, 0);
  const current = days.slice(7).reduce((sum, d) => sum + d.count, 0);
  return { current, previous, change: previous ? Math.round(((current - previous) / previous) * 100) : null };
}

/** Share of tasks with a deadline, completed in the period, that were done on time. */
export function onTimeRate(workspace: Workspace, days = 30, today = dateKey()): number | null {
  const since = addDays(today, -days + 1);
  const relevant = workspace.tasks.filter((t) => t.date && completedOn(t) >= since && completedOn(t) <= today);
  if (!relevant.length) return null;
  return Math.round((relevant.filter((t) => completedOn(t) <= t.date).length / relevant.length) * 100);
}

/** Completions per area in the period (tasks without an area are grouped under ''). */
export function byArea(workspace: Workspace, days = 30, today = dateKey()): { areaId: string; count: number }[] {
  const since = addDays(today, -days + 1);
  const counts = new Map<string, number>();
  for (const task of workspace.tasks) {
    const day = completedOn(task);
    if (!day || day < since || day > today) continue;
    const area = effectiveArea(workspace, task);
    counts.set(area, (counts.get(area) || 0) + 1);
  }
  return [...counts].map(([areaId, count]) => ({ areaId, count })).sort((a, b) => b.count - a.count);
}

export const PERIODS = ['Madrugada', 'Manhã', 'Tarde', 'Noite'] as const;

/** When tasks get done: 0–6h, 6–12h, 12–18h, 18–24h. */
export function byPeriod(workspace: Workspace, days = 30, today = dateKey()): number[] {
  const since = addDays(today, -days + 1);
  const counts = [0, 0, 0, 0];
  for (const task of workspace.tasks) {
    const day = completedOn(task);
    if (!day || day < since || day > today) continue;
    counts[Math.floor(new Date(task.completedAt!).getHours() / 6)]!++;
  }
  return counts;
}

/** Completions per weekday (0 = Sunday) over the period. */
export function byWeekday(workspace: Workspace, days = 56, today = dateKey()): number[] {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const { date, count } of dailyCompletions(workspace, days, today)) counts[fromKey(date).getDay()]! += count;
  return counts;
}

/** Calendar grid for the heatmap: `weeks` columns of Monday→Sunday, ending this week. */
export function heatmap(workspace: Workspace, weeks = 16, today = dateKey()): DayCount[][] {
  const counts = countsByDay(workspace);
  const first = addDays(weekStart(today), -(weeks - 1) * 7);
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(first, w * 7 + d);
      return { date, count: date > today ? -1 : counts.get(date) || 0 };
    }),
  );
}

export interface Overview {
  open: number;
  late: number;
  upcoming: number;
  doneTotal: number;
}

export function overview(workspace: Workspace, today = dateKey()): Overview {
  const open = workspace.tasks.filter((t) => !t.done);
  return {
    open: open.length,
    late: open.filter((t) => t.date && t.date < today).length,
    upcoming: open.filter((t) => t.date && t.date >= today && t.date <= addDays(today, 6)).length,
    doneTotal: workspace.tasks.filter((t) => t.done).length,
  };
}

export interface ChangeSummary {
  direction: 'up' | 'down' | 'flat' | 'none';
  text: string;
}

/**
 * How "this week vs. last week" is written (Pedido 030, item 5). A percentage only makes sense
 * with a real base: with fewer than 5 last week, or a jump past 100%, the absolute difference is
 * clearer ("+8 vs. semana anterior" instead of "+800%"). With nothing last week it is "novo".
 */
export function describeChange(current: number, previous: number): ChangeSummary {
  const tasks = (n: number) => `${n} ${n === 1 ? 'tarefa' : 'tarefas'}`;
  if (!previous && !current) return { direction: 'none', text: 'nenhuma nas duas últimas semanas' };
  if (!previous) return { direction: 'up', text: `novo: nenhuma na semana anterior` };
  const diff = current - previous;
  if (!diff) return { direction: 'flat', text: 'igual à semana anterior' };
  const direction = diff > 0 ? 'up' : 'down';
  const percent = Math.round((diff / previous) * 100);
  if (previous < 5 || Math.abs(percent) > 100)
    return { direction, text: `${diff > 0 ? '+' : '−'}${tasks(Math.abs(diff))} vs. semana anterior` };
  return { direction, text: `${diff > 0 ? '+' : '−'}${Math.abs(percent)}% vs. semana anterior` };
}

/**
 * The index of a clear leader, or null (Pedido 036, item 2). A verdict like "Domingo é o seu dia
 * mais produtivo" needs enough data (total >= minTotal) and a real margin over the second place
 * (lead >= minLead); otherwise the Painel shows only the bars.
 */
export function clearLeader(values: readonly number[], minTotal = 10, minLead = 2): number | null {
  const total = values.reduce((sum, v) => sum + v, 0);
  if (total < minTotal || !values.length) return null;
  const best = values.indexOf(Math.max(...values));
  const second = Math.max(0, ...values.filter((_, i) => i !== best));
  return values[best]! - second >= minLead ? best : null;
}
