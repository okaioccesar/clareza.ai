/**
 * Milestones: checkpoints that split a big project into smaller pieces with a deadline,
 * e.g. "Semana 1" until Sunday. A task belongs to at most one milestone of its project.
 */
import type { Task, Workspace } from './model.ts';
import { addDays, dateKey, fromKey, isDateKey } from './dates.ts';

export interface Milestone {
  id: string;
  projectId: string;
  title: string;
  dueDate: string;
  createdAt: string;
}

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

export const MAX_MILESTONES = 2000;

export function normalizeMilestones(raw: unknown, projectId: (value: unknown) => string): Milestone[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .filter((m): m is Raw => isObject(m) && typeof m.id === 'string' && typeof m.title === 'string' && !!m.title.trim())
    .filter((m) => !!projectId(m.projectId) && !seen.has(m.id as string) && !!seen.add(m.id as string))
    .slice(0, MAX_MILESTONES)
    .map((m) => ({
      id: m.id as string,
      projectId: m.projectId as string,
      title: (m.title as string).trim().slice(0, 120),
      dueDate: isDateKey(m.dueDate) ? m.dueDate : '',
      createdAt: typeof m.createdAt === 'string' ? m.createdAt.slice(0, 50) : '',
    }));
}

/** Milestones of a project, by deadline. */
export const milestonesOf = (workspace: Workspace, projectId: string) =>
  workspace.milestones
    .filter((m) => m.projectId === projectId)
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.title.localeCompare(b.title));

export interface MilestoneProgress {
  milestone: Milestone;
  tasks: Task[];
  done: number;
  percent: number;
  late: boolean;
}

export function milestoneProgress(workspace: Workspace, milestone: Milestone, today = dateKey()): MilestoneProgress {
  const tasks = workspace.tasks.filter((t) => t.milestoneId === milestone.id);
  const done = tasks.filter((t) => t.done).length;
  return {
    milestone,
    tasks,
    done,
    percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0,
    late: !!milestone.dueDate && milestone.dueDate < today && done < tasks.length,
  };
}

/** The next unfinished milestone of a project, if any. */
export function currentMilestone(workspace: Workspace, projectId: string, today = dateKey()): MilestoneProgress | null {
  for (const m of milestonesOf(workspace, projectId)) {
    const progress = milestoneProgress(workspace, m, today);
    if (progress.tasks.length && progress.done < progress.tasks.length) return progress;
  }
  return null;
}

/** Sunday of the week of `date`, or `date` itself on a Sunday. */
const endOfWeek = (date: string) => addDays(date, (7 - fromKey(date).getDay()) % 7);

/**
 * Splits the open tasks of a project that have no milestone into weekly milestones of
 * `perWeek` tasks, starting this week. Dated tasks go first, then the oldest.
 * Changes the workspace in place and returns the milestones created.
 */
export function splitIntoWeeks(
  workspace: Workspace,
  projectId: string,
  perWeek: number,
  newId: () => string,
  today = dateKey(),
): Milestone[] {
  const size = Math.max(1, Math.min(50, Math.round(perWeek) || 1));
  const open = workspace.tasks
    .filter((t) => t.projectId === projectId && !t.done && !t.milestoneId)
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.createdAt.localeCompare(b.createdAt));
  const existing = milestonesOf(workspace, projectId).length;
  const created: Milestone[] = [];
  const now = new Date().toISOString();
  for (let i = 0; i < open.length; i += size) {
    const week = created.length;
    const due = endOfWeek(addDays(today, week * 7));
    const milestone: Milestone = {
      id: newId(),
      projectId,
      title: `Semana ${existing + week + 1}`,
      dueDate: due,
      createdAt: now,
    };
    created.push(milestone);
    open.slice(i, i + size).forEach((t) => (t.milestoneId = milestone.id));
  }
  workspace.milestones.push(...created);
  return created;
}

/** Removes the milestones of a project; its tasks stay, without milestone. */
export function clearMilestones(workspace: Workspace, projectId: string) {
  const ids = new Set(workspace.milestones.filter((m) => m.projectId === projectId).map((m) => m.id));
  workspace.milestones = workspace.milestones.filter((m) => !ids.has(m.id));
  workspace.tasks.forEach((t) => {
    if (ids.has(t.milestoneId)) t.milestoneId = '';
  });
}
