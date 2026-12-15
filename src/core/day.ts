/** What belongs on "today" and how quick capture creates tasks. */
import type { Task, Workspace } from './model.ts';
import { addDays, dateKey, fromKey, isDateKey, isTime } from './dates.ts';
import { blankTask, normalize } from './workspace.ts';

export type DayFilter = 'today' | 'focus' | 'late' | 'done';

export function dayTasks(workspace: Workspace, filter: DayFilter = 'today', today = dateKey()): Task[] {
  return workspace.tasks.filter((task) => {
    if (filter === 'done') return task.done && !!task.completedAt && dateKey(new Date(task.completedAt)) === today;
    if (task.done) return false;
    if (filter === 'late') return !!task.date && task.date < today;
    if (filter === 'focus') return task.pinned;
    return task.pinned || (!!task.date && task.date <= today);
  });
}

export interface DaySummary {
  open: number;
  done: number;
  late: number;
  focus: number;
  total: number;
  percent: number;
}

export function summary(workspace: Workspace, today = dateKey()): DaySummary {
  const open = dayTasks(workspace, 'today', today).length;
  const done = dayTasks(workspace, 'done', today).length;
  const total = open + done;
  return {
    open,
    done,
    late: dayTasks(workspace, 'late', today).length,
    focus: dayTasks(workspace, 'focus', today).length,
    total,
    percent: total ? Math.round((done / total) * 100) : 0,
  };
}

export interface CaptureInput {
  title: string;
  date?: string;
  time?: string;
  areaId?: string;
  projectId?: string;
  milestoneId?: string;
}

/** Validates quick-capture input and returns a normalized task (not yet added). */
export function createTask(input: CaptureInput, workspace: Workspace, now = new Date()): Task {
  const title = String(input.title || '').trim();
  if (!title || title.length > 200) throw new Error('Escreva uma tarefa com até 200 caracteres.');
  if (input.date && !isDateKey(input.date)) throw new Error('Escolha uma data válida.');
  if (input.time && !isTime(input.time)) throw new Error('Escolha um horário válido.');
  const task = blankTask(
    {
      title,
      date: input.date || '',
      time: input.date ? input.time || '' : '',
      areaId: input.areaId || '',
      projectId: input.projectId || '',
      milestoneId: input.milestoneId || '',
    },
    now,
  );
  // Normalizing against the workspace drops links to areas or projects that no longer exist.
  return normalize({ ...workspace, tasks: [task] }).tasks[0]!;
}

export type DueGroup = 'late' | 'today' | 'upcoming' | 'undated' | 'done';
export const DUE_GROUP_LABEL: Record<DueGroup, string> = {
  late: 'Atrasadas',
  today: 'Hoje',
  upcoming: 'Próximas',
  undated: 'Sem data',
  done: 'Concluídas',
};

/** The "Lista" of Tarefas (Pedido 030): Atrasadas / Hoje / Próximas / Sem data (+ Concluídas when shown). Empty groups are left out; order inside a group is kept. */
export function groupByDue(tasks: Task[], today = dateKey()): { key: DueGroup; tasks: Task[] }[] {
  const groups: Record<DueGroup, Task[]> = { late: [], today: [], upcoming: [], undated: [], done: [] };
  for (const task of tasks) {
    const key: DueGroup = task.done
      ? 'done'
      : !task.date
        ? 'undated'
        : task.date < today
          ? 'late'
          : task.date === today
            ? 'today'
            : 'upcoming';
    groups[key].push(task);
  }
  return (Object.keys(groups) as DueGroup[])
    .filter((k) => groups[k].length)
    .map((key) => ({ key, tasks: groups[key] }));
}

/** Sort order used by task lists: pinned first, then by date, then high priority. */
export function compareTasks(a: Task, b: Task): number {
  return (
    Number(b.pinned) - Number(a.pinned) ||
    (a.date || '9999').localeCompare(b.date || '9999') ||
    (a.time || '99').localeCompare(b.time || '99') ||
    Number(b.priority === 'high') - Number(a.priority === 'high')
  );
}

export type SuggestionReason = 'doing' | 'priority' | 'soon' | 'milestone' | 'high' | 'oldest';
export interface Suggestion {
  task: Task;
  reason: SuggestionReason;
  /** Days until the deadline (for 'soon'). */
  days: number;
}

/**
 * Tasks worth pulling into today when the day is light: the ones already in progress, the
 * week's priorities, deadlines in the next days, high priority ones, then the oldest open.
 * Tasks already on today's list are left out.
 */
export function suggestForToday(
  workspace: Workspace,
  today = dateKey(),
  limit = 5,
  priorities: string[] = [],
): Suggestion[] {
  const onToday = new Set(dayTasks(workspace, 'today', today).map((t) => t.id));
  const archived = new Set(workspace.projects.filter((p) => p.archived).map((p) => p.id));
  const candidates = workspace.tasks.filter((t) => !t.done && !onToday.has(t.id) && !archived.has(t.projectId));
  const soonLimit = addDays(today, 3);
  const picked: Suggestion[] = [];
  const add = (task: Task, reason: SuggestionReason) => {
    if (picked.length >= limit || picked.some((s) => s.task.id === task.id)) return;
    const days = task.date ? Math.round((fromKey(task.date).getTime() - fromKey(today).getTime()) / 86_400_000) : 0;
    picked.push({ task, reason, days });
  };
  const byDate = (a: Task, b: Task) => (a.date || '9999').localeCompare(b.date || '9999');
  candidates
    .filter((t) => t.status === 'doing')
    .sort(byDate)
    .forEach((t) => add(t, 'doing'));
  candidates.filter((t) => priorities.includes(t.id)).forEach((t) => add(t, 'priority'));
  candidates
    .filter((t) => t.date && t.date <= soonLimit)
    .sort(byDate)
    .forEach((t) => add(t, 'soon'));
  // Tasks of a milestone that ends within a week.
  const weekEnd = addDays(today, 7);
  const urgent = new Set(
    (workspace.milestones ?? []).filter((m) => m.dueDate && m.dueDate <= weekEnd).map((m) => m.id),
  );
  candidates
    .filter((t) => urgent.has(t.milestoneId))
    .sort(byDate)
    .forEach((t) => add(t, 'milestone'));
  candidates
    .filter((t) => t.priority === 'high')
    .sort(byDate)
    .forEach((t) => add(t, 'high'));
  candidates
    .filter((t) => !t.date && t.repeat === 'none')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .forEach((t) => add(t, 'oldest'));
  return picked;
}
