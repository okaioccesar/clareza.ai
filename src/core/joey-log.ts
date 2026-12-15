/**
 * "O que o Joey fez" (Pedido 030): every task, money entry or habit the Joey creates, and every batch it
 * organizes, is recorded in the workspace (`joeyLog`) so it can be undone later. Old workspaces without
 * this field load with an empty history.
 */
import type { Priority, Workspace } from './model.ts';
import { isDateKey } from './dates.ts';

export type JoeySource = 'voz' | 'texto' | 'ia' | 'triagem';
export type JoeyKind = 'task' | 'money' | 'habit' | 'triage' | 'plan';
export interface JoeyRef {
  type: 'task' | 'transaction' | 'habit';
  id: string;
}
/** A task's fields before the Joey changed them (triage and AI proposals). */
export interface JoeyChange {
  id: string;
  date: string;
  priority: Priority;
}
export interface JoeyLogEntry {
  id: string;
  /** ISO timestamp. */
  at: string;
  kind: JoeyKind;
  source: JoeySource;
  /** What the Joey did, in words ("Pagar luz · amanhã às 09:00"). */
  label: string;
  created: JoeyRef[];
  changes: JoeyChange[];
  undone: boolean;
}

export const MAX_JOEY_LOG = 200;
const KINDS: JoeyKind[] = ['task', 'money', 'habit', 'triage', 'plan'];
const SOURCES: JoeySource[] = ['voz', 'texto', 'ia', 'triagem'];
const REF_TYPES: JoeyRef['type'][] = ['task', 'transaction', 'habit'];

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Old workspaces have no history: they get an empty one. Invalid entries are dropped. */
export function normalizeJoeyLog(raw: unknown): JoeyLogEntry[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .filter((e): e is Raw => isObject(e) && typeof e.id === 'string' && !seen.has(e.id) && !!seen.add(e.id))
    .map((e) => ({
      id: e.id as string,
      at: typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)) ? e.at : '',
      kind: KINDS.includes(e.kind as JoeyKind) ? (e.kind as JoeyKind) : 'task',
      source: SOURCES.includes(e.source as JoeySource) ? (e.source as JoeySource) : 'texto',
      label: str(e.label, 300),
      created: (Array.isArray(e.created) ? e.created : [])
        .filter(
          (r): r is Raw => isObject(r) && REF_TYPES.includes(r.type as JoeyRef['type']) && typeof r.id === 'string',
        )
        .slice(0, 500)
        .map((r) => ({ type: r.type as JoeyRef['type'], id: str(r.id, 200) })),
      changes: (Array.isArray(e.changes) ? e.changes : [])
        .filter((c): c is Raw => isObject(c) && typeof c.id === 'string')
        .slice(0, 500)
        .map((c) => ({
          id: str(c.id, 200),
          date: isDateKey(c.date) ? (c.date as string) : '',
          priority: c.priority === 'high' ? ('high' as const) : ('normal' as const),
        })),
      undone: !!e.undone,
    }))
    .slice(-MAX_JOEY_LOG);
}

/** Adds an entry to the history (oldest entries leave after MAX_JOEY_LOG). */
export function logJoey(
  workspace: Workspace,
  entry: Omit<JoeyLogEntry, 'id' | 'at' | 'undone' | 'changes' | 'created'> &
    Partial<Pick<JoeyLogEntry, 'changes' | 'created'>>,
  id: string,
  now = new Date(),
): JoeyLogEntry {
  const full: JoeyLogEntry = {
    created: [],
    changes: [],
    ...entry,
    id,
    at: now.toISOString(),
    undone: false,
  };
  workspace.joeyLog = [...workspace.joeyLog, full].slice(-MAX_JOEY_LOG);
  return full;
}

function exists(workspace: Workspace, ref: JoeyRef): boolean {
  if (ref.type === 'task') return workspace.tasks.some((t) => t.id === ref.id);
  if (ref.type === 'transaction') return workspace.finance.transactions.some((t) => t.id === ref.id);
  return workspace.habits.some((h) => h.id === ref.id);
}

/** Undo is offered while something the Joey created or changed still exists. */
export function canUndoJoey(workspace: Workspace, entry: JoeyLogEntry): boolean {
  if (entry.undone) return false;
  return (
    entry.created.some((ref) => exists(workspace, ref)) ||
    entry.changes.some((c) => workspace.tasks.some((t) => t.id === c.id))
  );
}

/**
 * Undoes an entry in place: removes what it created (if still there) and restores the date and priority
 * of the tasks it changed. Returns false when there was nothing left to undo.
 */
export function undoJoey(workspace: Workspace, entryId: string): boolean {
  const entry = workspace.joeyLog.find((e) => e.id === entryId);
  if (!entry || !canUndoJoey(workspace, entry)) return false;
  const ids = (type: JoeyRef['type']) => new Set(entry.created.filter((r) => r.type === type).map((r) => r.id));
  const tasks = ids('task');
  const transactions = ids('transaction');
  const habits = ids('habit');
  workspace.tasks = workspace.tasks.filter((t) => !tasks.has(t.id));
  workspace.finance.transactions = workspace.finance.transactions.filter((t) => !transactions.has(t.id));
  workspace.habits = workspace.habits.filter((h) => !habits.has(h.id));
  for (const change of entry.changes) {
    const task = workspace.tasks.find((t) => t.id === change.id);
    if (!task) continue;
    task.date = change.date;
    task.priority = change.priority;
    if (!task.date) {
      task.time = '';
      task.repeat = 'none';
    } else task.repeatDay = Number(task.date.slice(-2));
  }
  entry.undone = true;
  return true;
}
