/**
 * Habits: things done on certain days (reading, workout) checked off once per day.
 * Unlike tasks they never pile up as "late"; what matters is the streak.
 */
import { COLORS, type Color } from './model.ts';
import { addDays, dateKey, fromKey, isDateKey } from './dates.ts';

export interface Habit {
  id: string;
  title: string;
  areaId: string;
  color: Color;
  /** Weekdays it is planned for (0 = Sunday). Empty = every day. */
  days: number[];
  /** Days it was done (YYYY-MM-DD), oldest first. */
  log: string[];
  archived: boolean;
  createdAt: string;
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

export const MAX_HABITS = 50;
/** How much history is kept per habit (about three years). */
const MAX_LOG = 1100;

export function normalizeHabits(raw: unknown, areaId: (value: unknown) => string): Habit[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .filter((h): h is Raw => isObject(h) && typeof h.id === 'string' && typeof h.title === 'string' && !!h.title.trim())
    .filter((h) => !seen.has(h.id as string) && !!seen.add(h.id as string))
    .slice(0, MAX_HABITS)
    .map((h) => ({
      id: h.id as string,
      title: (h.title as string).trim().slice(0, 120),
      areaId: areaId(h.areaId),
      color: COLORS.includes(h.color as Color) ? (h.color as Color) : 'green',
      days: [...new Set((Array.isArray(h.days) ? h.days : []).map(Number))]
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        .sort(),
      log: [...new Set((Array.isArray(h.log) ? h.log : []).filter(isDateKey))].sort().slice(-MAX_LOG),
      archived: !!h.archived,
      createdAt: typeof h.createdAt === 'string' ? h.createdAt.slice(0, 50) : '',
    }));
}

/** Whether the habit is planned for this date. */
export const plannedOn = (habit: Pick<Habit, 'days'>, date: string) =>
  !habit.days.length || habit.days.includes(fromKey(date).getDay());

export const doneOn = (habit: Pick<Habit, 'log'>, date: string) => habit.log.includes(date);

/** Checks or unchecks the habit for a date. Returns whether it is now done. */
export function toggleHabit(habit: Habit, date = dateKey()): boolean {
  if (doneOn(habit, date)) {
    habit.log = habit.log.filter((d) => d !== date);
    return false;
  }
  habit.log = [...habit.log, date].sort().slice(-MAX_LOG);
  return true;
}

export interface HabitStreak {
  current: number;
  best: number;
  /** Done in the last 7 days / planned in the last 7 days. */
  week: { done: number; planned: number };
}

/**
 * Consecutive planned days done. Days the habit is not planned for are skipped, and today
 * only breaks the streak once it is over.
 */
export function habitStreak(habit: Habit, today = dateKey()): HabitStreak {
  const done = new Set(habit.log);
  let current = 0;
  let cursor = done.has(today) ? today : addDays(today, -1);
  for (let guard = 0; guard < MAX_LOG * 2; guard++) {
    if (plannedOn(habit, cursor)) {
      if (!done.has(cursor)) break;
      current++;
    } else if (done.has(cursor)) current++; // an extra day counts too
    cursor = addDays(cursor, -1);
    if (habit.log[0] && cursor < habit.log[0]) break;
  }
  let best = 0;
  let run = 0;
  if (habit.log.length) {
    for (let day = habit.log[0]!; day <= today; day = addDays(day, 1)) {
      if (done.has(day)) run++;
      else if (plannedOn(habit, day) && day !== today) run = 0;
      best = Math.max(best, run);
    }
  }
  let weekDone = 0;
  let weekPlanned = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, -i);
    if (plannedOn(habit, day)) weekPlanned++;
    if (done.has(day)) weekDone++;
  }
  return { current, best: Math.max(best, current), week: { done: weekDone, planned: weekPlanned } };
}

/** Habits planned for (or already done on) a date. */
export const habitsFor = (habits: Habit[], date = dateKey()) =>
  habits.filter((h) => !h.archived && (plannedOn(h, date) || doneOn(h, date)));

const WEEKDAY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export function describeDays(days: number[]): string {
  if (!days.length || days.length === 7) return 'Todo dia';
  if (days.join() === '1,2,3,4,5') return 'Dias úteis';
  if (days.join() === '0,6') return 'Fins de semana';
  return days.map((d) => WEEKDAY[d]).join(', ');
}
