/**
 * Labels with meaning (Pedido 046). The base stays black/white/grey; color only where it says something:
 * - a closed palette of 8 label colors (TAG_COLORS), used by areas/projects (optional `tag`) and by
 *   task labels (name + color, Trello style, separate from the Alta/Normal priority);
 * - "Sem cor" is the default: nothing saved, the Branco Puro greys keep being shown.
 * The colors themselves live in tokens.css (--tag-*), with an AA variant for each theme.
 */
import type { Task, Workspace } from './model.ts';

export const TAG_COLORS = ['green', 'blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'slate'] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export const TAG_LABEL: Record<TagColor, string> = {
  green: 'Verde',
  blue: 'Azul',
  purple: 'Roxo',
  pink: 'Rosa',
  red: 'Vermelho',
  orange: 'Laranja',
  yellow: 'Amarelo',
  slate: 'Cinza-azulado',
};

export interface Label {
  id: string;
  name: string;
  color: TagColor;
}

/** Offered to whoever has no label yet, only on request ("Criar sugeridas"). */
export const SUGGESTED_LABELS: [string, TagColor][] = [
  ['Urgente', 'red'],
  ['Cliente', 'blue'],
  ['Rua', 'orange'],
  ['Casa', 'green'],
];

export const MAX_LABELS = 50;

/** A valid label color, or undefined ("Sem cor"). Old colors (lima, terracota…) are never a tag. */
export function tagOf(value: unknown): TagColor | undefined {
  return TAG_COLORS.includes(value as TagColor) ? (value as TagColor) : undefined;
}

const cleanName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 40) : '');

/** Labels from storage or an import: invalid entries dropped, unknown colors become slate. */
export function normalizeLabels(raw: unknown): Label[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: Label[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const { id, name, color } = item as Record<string, unknown>;
    const title = cleanName(name);
    if (typeof id !== 'string' || !id || !title || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name: title, color: tagOf(color) ?? 'slate' });
  }
  return result.slice(0, MAX_LABELS);
}

/** Task label ids, keeping only labels that exist (order kept, no repeats). Undefined when empty. */
export function cleanTaskLabels(value: unknown, known: Set<string>): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const ids = [...new Set(value.filter((id): id is string => typeof id === 'string' && known.has(id)))];
  return ids.length ? ids : undefined;
}

const makeId = () => globalThis.crypto.randomUUID();

export function createLabel(workspace: Workspace, name: string, color: TagColor = 'slate'): Label | null {
  const title = cleanName(name);
  if (!title || workspace.labels.length >= MAX_LABELS) return null;
  const label: Label = { id: makeId(), name: title, color: tagOf(color) ?? 'slate' };
  workspace.labels.push(label);
  return label;
}

export function updateLabel(workspace: Workspace, id: string, fields: { name?: string; color?: string }): boolean {
  const label = workspace.labels.find((l) => l.id === id);
  if (!label) return false;
  const name = fields.name === undefined ? label.name : cleanName(fields.name);
  if (!name) return false;
  label.name = name;
  label.color = tagOf(fields.color) ?? label.color;
  return true;
}

/** Deletes a label and removes it from every task. Returns how many tasks had it. */
export function deleteLabel(workspace: Workspace, id: string): number {
  const index = workspace.labels.findIndex((l) => l.id === id);
  if (index < 0) return 0;
  workspace.labels.splice(index, 1);
  let count = 0;
  for (const task of workspace.tasks) {
    if (!task.labels?.includes(id)) continue;
    count++;
    const rest = task.labels.filter((l) => l !== id);
    if (rest.length) task.labels = rest;
    else delete task.labels;
  }
  return count;
}

/** Applies or removes one label on a task. */
export function toggleTaskLabel(task: Task, id: string, on = !task.labels?.includes(id)): void {
  const rest = (task.labels ?? []).filter((l) => l !== id);
  if (on) rest.push(id);
  if (rest.length) task.labels = rest;
  else delete task.labels;
}

/** Creates the suggested labels, only when the person has none. Returns what was created. */
export function createSuggested(workspace: Workspace): Label[] {
  if (workspace.labels.length) return [];
  return SUGGESTED_LABELS.map(([name, color]) => createLabel(workspace, name, color)!);
}

/** The labels of a task, in the workspace order (unknown ids ignored). */
export function labelsOf(workspace: Workspace, task: Pick<Task, 'labels'>): Label[] {
  if (!task.labels?.length) return [];
  return workspace.labels.filter((l) => task.labels!.includes(l.id));
}

/** Tasks that carry a label ('' = no filter). */
export function filterByLabel<T extends Pick<Task, 'labels'>>(tasks: T[], id: string): T[] {
  return id ? tasks.filter((t) => t.labels?.includes(id)) : tasks;
}
