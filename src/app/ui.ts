/** View state: the current route and per-view display options. Nothing here is synced. */
import type { DayFilter } from '../core/day.ts';
import { dateKey } from '../core/dates.ts';
import { storage } from './dom.ts';

export const VIEWS = [
  'today',
  'dashboard',
  'finance',
  'all',
  'week',
  'review',
  'space',
  'area',
  'project',
  'page',
  'inbox',
] as const;
export type View = (typeof VIEWS)[number];
export type Mode = 'list' | 'board';
export type StatusFilter = 'open' | 'all' | 'done';
export type TodaySection = 'note' | 'scratch' | 'projects';
export type Tab = 'areas' | 'projects' | 'pages' | 'tasks';

export const ui = {
  route: { view: 'today' as View, id: '' },
  mode: 'list' as Mode,
  status: 'open' as StatusFilter,
  projectFilter: '',
  /** Project view: show only the tasks of this milestone. */
  milestoneFilter: '',
  query: '',
  weekOffset: 0,
  selectedDay: dateKey(),
  dayFilter: 'today' as DayFilter,
  spaceTab: 'areas' as Tab,
  areaTab: 'tasks' as Tab,
  /** Days shown in the dashboard's main chart. */
  statsRange: 14 as 7 | 14 | 30 | 90,
  /** Finance: months away from the current one, and an optional account filter. */
  financeMonth: 0,
  financeAccount: '',
  /** Finance: the charts stay open across re-renders once the person opens them. */
  financeCharts: false,
  /** "Hoje": show every task of the filter instead of the top 3. */
  dayShowAll: false,
  /** "Hoje" on a phone: intention, scratch and projects open only after "Mostrar mais". */
  todayExtra: false,
  /** "Hoje" on a phone (Pedido 031): intention, scratch and projects open one by one. */
  todaySections: { note: false, scratch: false, projects: false } as Record<TodaySection, boolean>,
  /** "Semana": the "Sem data" list shows the first few tasks until the person asks for all. */
  weekUndatedAll: false,
};

/** Old routes (#projects, #pages) open the matching tab of "Meu espaço". */
const ALIASES: Record<string, { view: View; tab: Tab }> = {
  projects: { view: 'space', tab: 'projects' },
  pages: { view: 'space', tab: 'pages' },
};

export function parseHash(hash: string): { view: View; id: string } {
  const [name = '', encoded = ''] = hash.replace(/^#/, '').split('/');
  let id = '';
  try {
    id = encoded ? decodeURIComponent(encoded) : '';
  } catch {
    /* A malformed id falls back to an empty one. */
  }
  const alias = ALIASES[name];
  if (alias) {
    ui.spaceTab = alias.tab;
    return { view: alias.view, id: '' };
  }
  return { view: (VIEWS as readonly string[]).includes(name) ? (name as View) : 'today', id };
}

export function hashFor(view: string, id = ''): string {
  return '#' + view + (id ? '/' + encodeURIComponent(id) : '');
}

// List/board mode and status filter are remembered per view, in this browser only.
const preferenceKey = () => `clareza.view.${ui.route.view}.${ui.route.id}`;

export function restoreViewPreference() {
  let saved: { mode?: string; status?: string } | null = null;
  try {
    saved = JSON.parse(storage.get(preferenceKey()) || 'null');
  } catch {
    saved = null;
  }
  ui.mode = saved?.mode === 'board' ? 'board' : 'list';
  // "Mostrar concluídas" (Pedido 030): the old "Concluídas" filter now means showing them too.
  ui.status = saved?.status === 'all' || saved?.status === 'done' ? 'all' : 'open';
}

export function saveViewPreference() {
  storage.set(preferenceKey(), JSON.stringify({ mode: ui.mode, status: ui.status }));
}
