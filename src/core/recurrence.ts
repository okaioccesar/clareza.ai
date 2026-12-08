/**
 * Repetition rules for tasks.
 *
 * A rule is "every `every` days/weeks/months/years". Weekly rules can pick weekdays
 * (0 = Sunday … 6 = Saturday); monthly rules keep the original day of the month
 * (31 becomes the last day in shorter months).
 */
import type { Repeat } from './model.ts';
import { addDays, dateKey, daysInMonth, fromKey, isDateKey, weekStart } from './dates.ts';

export interface RepeatRule {
  repeat: Repeat;
  /** Interval: every N units. Defaults to 1. */
  every?: number;
  /** Weekdays for weekly rules. Empty means "the weekday of the task's date". */
  days?: number[];
  /** Day of the month kept by monthly rules. */
  day?: number;
}

export const MAX_EVERY = 99;
export const WEEKDAYS_ONLY = [1, 2, 3, 4, 5];

export function normalizeEvery(value: unknown): number {
  const every = Number(value);
  return Number.isInteger(every) && every >= 1 && every <= MAX_EVERY ? every : 1;
}

export function normalizeDays(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
}

const weekday = (key: string) => fromKey(key).getDay();

function monthDate(year: number, month: number, anchor: number): string {
  const normalized = new Date(year, month, 1, 12);
  const day = Math.min(anchor, daysInMonth(normalized.getFullYear(), normalized.getMonth()));
  return dateKey(new Date(normalized.getFullYear(), normalized.getMonth(), day, 12));
}

/**
 * Next occurrence strictly after both `date` and `today`.
 * Occurrences missed while the task was late are skipped, so completing a late task
 * never creates a backlog of copies.
 */
export function nextDate(date: string, rule: RepeatRule, today = dateKey()): string {
  if (!isDateKey(date) || !isDateKey(today) || rule.repeat === 'none') return '';
  const every = normalizeEvery(rule.every);
  const after = date > today ? date : today;

  if (rule.repeat === 'daily') {
    // Jump straight past `after`, keeping the rhythm that started on `date`.
    const elapsed = Math.round((fromKey(after).getTime() - fromKey(date).getTime()) / 86_400_000);
    return addDays(date, (Math.floor(elapsed / every) + 1) * every);
  }

  if (rule.repeat === 'weekly') {
    const days = normalizeDays(rule.days);
    const allowed = days.length ? days : [weekday(date)];
    const firstWeek = weekStart(date);
    // Check day by day; at most `every` weeks plus one are needed to find a match.
    for (let cursor = addDays(after, 1), i = 0; i < 7 * (every + 1); i++, cursor = addDays(cursor, 1)) {
      const weeks = Math.round(
        (fromKey(weekStart(cursor)).getTime() - fromKey(firstWeek).getTime()) / (7 * 86_400_000),
      );
      if (weeks % every === 0 && allowed.includes(weekday(cursor))) return cursor;
    }
    return '';
  }

  const base = fromKey(date);
  if (rule.repeat === 'monthly') {
    const anchor = rule.day && rule.day >= 1 && rule.day <= 31 ? rule.day : base.getDate();
    const start = base.getFullYear() * 12 + base.getMonth();
    const target = fromKey(after);
    // Start near `after` (in steps of `every`) instead of walking month by month from `date`.
    let k = Math.max(1, Math.floor((target.getFullYear() * 12 + target.getMonth() - start) / every));
    for (; ; k++) {
      const months = start + k * every;
      const candidate = monthDate(Math.floor(months / 12), months % 12, anchor);
      if (candidate > after) return candidate;
    }
  }

  // Yearly: same month and day; 29 February becomes 28 February in common years.
  for (let k = Math.max(1, Math.floor((fromKey(after).getFullYear() - base.getFullYear()) / every)); ; k++) {
    const candidate = monthDate(base.getFullYear() + k * every, base.getMonth(), base.getDate());
    if (candidate > after) return candidate;
  }
}

const WEEKDAY_NAMES = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const UNITS: Record<Exclude<Repeat, 'none'>, [string, string]> = {
  daily: ['dia', 'dias'],
  weekly: ['semana', 'semanas'],
  monthly: ['mês', 'meses'],
  yearly: ['ano', 'anos'],
};

/** Short human description: "Todo dia", "Dias úteis", "A cada 2 semanas: seg, qua". */
export function describe(rule: RepeatRule): string {
  if (rule.repeat === 'none') return 'Não repetir';
  const every = normalizeEvery(rule.every);
  const days = normalizeDays(rule.days);
  if (rule.repeat === 'weekly' && every === 1 && days.join() === WEEKDAYS_ONLY.join()) return 'Dias úteis';
  const [one, many] = UNITS[rule.repeat];
  const base =
    every === 1
      ? { daily: 'Todo dia', weekly: 'Toda semana', monthly: 'Todo mês', yearly: 'Todo ano' }[rule.repeat]
      : `A cada ${every} ${every === 1 ? one : many}`;
  return rule.repeat === 'weekly' && days.length ? `${base}: ${days.map((d) => WEEKDAY_NAMES[d]).join(', ')}` : base;
}
