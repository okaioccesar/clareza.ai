import type { Finance } from './finance.ts';
import type { Milestone } from './milestones.ts';
import type { Habit } from './habits.ts';
import type { JoeyLogEntry } from './joey-log.ts';
import type { Label, TagColor } from './labels.ts';

/** Shared data model. The workspace is stored as one JSON document (format version 3). */

export const COLORS = ['blue', 'green', 'orange', 'rose', 'purple'] as const;
export type Color = (typeof COLORS)[number];

export const STATUSES = ['todo', 'doing', 'done'] as const;
export type Status = (typeof STATUSES)[number];

export const REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;
export type Repeat = (typeof REPEATS)[number];

export const BLOCK_TYPES = ['text', 'heading', 'check', 'quote', 'divider'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export type Priority = 'normal' | 'high';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  /** Due date as YYYY-MM-DD, or '' when the task has no deadline. */
  date: string;
  /** Optional time of day (HH:MM) used for reminders. Requires a date. */
  time: string;
  areaId: string;
  projectId: string;
  priority: Priority;
  status: Status;
  done: boolean;
  pinned: boolean;
  completedAt: string | null;
  createdAt: string;
  repeat: Repeat;
  /** Repeat every N days/weeks/months/years (1 = every time). */
  repeatEvery: number;
  /** Weekdays for weekly repetition (0 = Sunday). Empty = the weekday of `date`. */
  repeatDays: number[];
  /** Day of month kept for monthly repetition (e.g. 31 stays 31 after February). */
  repeatDay: number;
  nextTaskId: string;
  generatedFrom: string;
  /** Milestone of the task's project ('' = none). */
  milestoneId: string;
  subtasks: Subtask[];
  /** Ids of the workspace labels applied to the task (Pedido 046). Absent = none. */
  labels?: string[];
}

export interface Area {
  id: string;
  title: string;
  description: string;
  /** A Color key; older data may carry another name or a hex. It is kept and shown via paletteKey(). */
  color: Color | (string & {});
  /** Optional label color chosen by the person (Pedido 046). Absent = "Sem cor" (the greys of `color`). */
  tag?: TagColor;
}

export interface Project {
  id: string;
  title: string;
  description: string;
  /** A Color key; older data may carry another name or a hex. It is kept and shown via paletteKey(). */
  color: Color | (string & {});
  archived: boolean;
  areaId: string;
  /** Optional label color chosen by the person (Pedido 046). Absent = "Sem cor". */
  tag?: TagColor;
}

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  checked: boolean;
}

export interface Page {
  id: string;
  title: string;
  areaId: string;
  projectId: string;
  favorite: boolean;
  updatedAt: string;
  blocks: Block[];
}

/** A saved weekly review, keyed by the Monday (YYYY-MM-DD) of the reviewed week. */
export interface Review {
  wins: string;
  adjust: string;
  /** Up to three task ids chosen as priorities for the following week. */
  priorities: string[];
  completed: number;
  savedAt: string;
}

export interface Workspace {
  version: 3;
  areas: Area[];
  tasks: Task[];
  projects: Project[];
  pages: Page[];
  daily: Record<string, string>;
  scratch: string;
  reviews: Record<string, Review>;
  finance: Finance;
  habits: Habit[];
  milestones: Milestone[];
  /** "O que o Joey fez": what the assistant created or organized, with undo (Pedido 030). */
  joeyLog: JoeyLogEntry[];
  /** Task labels, Trello style (Pedido 046): name + one of the 8 colors. */
  labels: Label[];
}
