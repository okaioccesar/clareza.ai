/** Renders the current view and the navigation, and keeps keyboard focus stable across renders. */
import { isInbox } from '../core/workspace.ts';
import { $, all, html, maybe, type Raw } from './dom.ts';
import { hydrateIcons, icon, type IconName } from './icons.ts';
import { find, flushAutosave, save, store } from './store.ts';
import { toast } from './toast.ts';
import { hashFor, parseHash, restoreViewPreference, ui, type View } from './ui.ts';
import { brand } from '../brand.ts';
import { colorDot } from './components/common.ts';
import { todayView } from './views/today.ts';
import { dashboardView } from './views/dashboard.ts';
import { allTasksView, areaView, inboxView, projectView, spaceView } from './views/collections.ts';
import { weekView } from './views/week.ts';
import { pageView } from './views/page.ts';
import { reviewView } from './views/review.ts';
import { financeView } from './views/finance.ts';
import { streetMode, streetView } from './features/street.ts';

/**
 * Desktop sidebar: the same four places as the phone tabs (Hoje, Semana, Dinheiro, Você), then
 * "Mais" with the screens that do not fit in the tabs. Nothing is hidden, just grouped.
 */
const NAVIGATION: [View, IconName, string][] = [
  ['today', 'sun', 'Hoje'],
  ['week', 'calendar', 'Semana'],
  ['finance', 'wallet', 'Dinheiro'],
  ['space', 'user', 'Você'],
];
const MORE: [View, IconName, string][] = [
  ['all', 'list', 'Tarefas'],
  ['dashboard', 'chart', 'Painel'],
  ['review', 'sparkle', 'Revisão'],
];
/** Screen titles (top bar and browser tab). "Você" opens "Meu espaço". */
const TITLES: Partial<Record<View, string>> = { space: 'Meu espaço' };

/**
 * Phone tab bar: four tabs (Hoje, Semana, Dinheiro, Você). "Você" opens "Meu espaço" and stays
 * highlighted for the screens that do not fit in the bar (tarefas, painel, revisão, áreas…);
 * all of them remain in the menu (☰).
 */
const TABS: [View, IconName, string][] = [
  ['today', 'sun', 'Hoje'],
  ['week', 'calendar', 'Semana'],
  ['finance', 'wallet', 'Dinheiro'],
  ['space', 'user', 'Você'],
];
const tabFor = (view: View): View => (['today', 'week', 'finance'].includes(view) ? view : 'space');

const VIEWS: Record<View, () => Raw> = {
  today: todayView,
  dashboard: dashboardView,
  all: allTasksView,
  week: weekView,
  review: reviewView,
  finance: financeView,
  space: spaceView,
  area: areaView,
  project: projectView,
  page: pageView,
  inbox: inboxView,
};

/** Which top-level navigation item is highlighted for each view. */
function section(view: View): View {
  return ['area', 'project', 'page', 'inbox'].includes(view) ? 'space' : view;
}

function title(): string {
  const { view, id } = ui.route;
  if (view === 'area') return find.area(id)?.title || 'Área';
  if (view === 'project') return find.project(id)?.title || 'Projeto';
  if (view === 'page') return find.page(id)?.title || 'Página';
  if (view === 'inbox') return 'Caixa de entrada';
  return TITLES[view] ?? [...NAVIGATION, ...MORE].find(([key]) => key === view)?.[2] ?? 'Hoje';
}

/** The browser tab: "Hoje · Joey" inside the app, just "Joey" on the sign-in screen. */
export function pageTitle(label = $('#breadcrumb').textContent || ''): string {
  return maybe('#app-shell')?.hidden || !label ? brand.name : `${label} · ${brand.name}`;
}

function navButton(view: View, symbol: Raw, label: string, active: boolean, id = '', extra: Raw | string = ''): Raw {
  return html`<button
    type="button"
    class="nav-item ${active ? 'active' : ''}"
    data-action="nav"
    data-view="${view}"
    data-id="${id}"
    title="${label}"
    ${active ? html`aria-current="page"` : ''}
  >
    ${symbol}<span class="nav-label">${label}</span>${extra}
  </button>`;
}

export function renderNav() {
  const data = store.data;
  const current = section(ui.route.view);
  const inbox = data.tasks.filter(isInbox).length;

  const item = ([view, symbol, label]: [View, IconName, string]) =>
    navButton(
      view,
      icon(symbol),
      label,
      current === view,
      '',
      view === 'space' && inbox ? html`<span class="nav-count" title="Na caixa de entrada">${inbox}</span>` : '',
    );
  $('#navigation').innerHTML =
    NAVIGATION.map(item).join('') + html`<span class="nav-group">Mais</span>`.html + MORE.map(item).join('');

  $('#area-nav').innerHTML = data.areas.length
    ? data.areas
        .map((a) => navButton('area', colorDot(a), a.title, ui.route.view === 'area' && ui.route.id === a.id, a.id))
        .join('')
    : html`<button type="button" class="nav-item muted" data-action="new-area">
        ${icon('plus')}<span class="nav-label">Criar uma área</span>
      </button>`.html;

  const favorites = data.pages.filter((p) => p.favorite).slice(0, 8);
  $('#page-nav').innerHTML = favorites.length
    ? favorites
        .map((p) => navButton('page', icon('file'), p.title, ui.route.view === 'page' && ui.route.id === p.id, p.id))
        .join('')
    : html`<span class="nav-empty">Favorite uma página para fixá-la aqui.</span>`.html;

  const tabbar = maybe('#tabbar');
  if (tabbar)
    tabbar.innerHTML = html`${TABS.map(
      ([view, symbol, label]) =>
        html`<button
          type="button"
          class="${tabFor(current) === view ? 'active' : ''}"
          data-action="nav"
          data-view="${view}"
          ${tabFor(current) === view ? html`aria-current="page"` : ''}
        >
          ${icon(symbol)}<span>${label}</span>
        </button>`,
    )}`.html;
}

// ——— Focus preservation ———
// Re-rendering replaces the view's HTML. Remember what had focus and find its replacement.

interface SavedFocus {
  element: HTMLElement;
  id: string;
  key?: string;
  action?: string;
  view?: string;
  entity?: string;
  change?: string;
  tag: string;
  neighbour?: string;
  start: number | null;
  end: number | null;
}

function rememberFocus(): SavedFocus | null {
  const element = document.activeElement as HTMLElement | null;
  if (!element || element === document.body) return null;
  if (!$('#view').contains(element) && !$('#sidebar').contains(element)) return null;
  const row = element.closest<HTMLElement>('[data-task-row]');
  const input = element as HTMLInputElement;
  const selectable = 'selectionStart' in input && typeof input.selectionStart === 'number';
  return {
    element,
    id: element.id,
    key: element.dataset.focusKey,
    action: element.dataset.action,
    view: element.dataset.view,
    entity: element.dataset.id,
    change: element.dataset.change,
    tag: element.tagName,
    neighbour:
      (row?.nextElementSibling as HTMLElement | null)?.dataset.taskRow ||
      (row?.previousElementSibling as HTMLElement | null)?.dataset.taskRow,
    start: selectable ? input.selectionStart : null,
    end: selectable ? input.selectionEnd : null,
  };
}

function restoreFocus(saved: SavedFocus | null, routeChanged: boolean) {
  if (!saved || saved.element.isConnected) return;
  let next: HTMLElement | null = saved.id ? document.getElementById(saved.id) : null;
  if (!next && !routeChanged)
    next =
      all('#view [data-focus-key], #view [data-action], #sidebar [data-action], #view [data-change]').find((el) =>
        saved.key
          ? el.dataset.focusKey === saved.key
          : el.tagName === saved.tag &&
            el.dataset.action === saved.action &&
            el.dataset.view === saved.view &&
            el.dataset.id === saved.entity &&
            el.dataset.change === saved.change,
      ) ?? null;
  // A completed task left the list: move to the neighbouring task instead of losing focus.
  if (!next && saved.neighbour && !routeChanged)
    next =
      all('[data-task-row]')
        .find((el) => el.dataset.taskRow === saved.neighbour)
        ?.querySelector('input') ?? null;
  if (!next && !routeChanged && saved.element.closest('.task-row')) next = maybe('#quick-task-title');
  if (!next) return;
  next.focus({ preventScroll: true });
  if (saved.start !== null && (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement)) {
    try {
      next.setSelectionRange(saved.start, saved.end);
    } catch {
      /* Some input types do not support selection. */
    }
  }
}

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let lastRoute = '';

export function render() {
  const focus = rememberFocus();
  const key = ui.route.view + '/' + ui.route.id;
  const routeChanged = !!lastRoute && lastRoute !== key;

  renderNav();
  const label = title();
  $('#breadcrumb').textContent = label;
  $('.breadcrumb').classList.toggle('nested', section(ui.route.view) !== ui.route.view);
  document.title = pageTitle(label);
  updateQuickCreate();
  const view = $('#view');
  // "Modo rua" replaces whatever view is open with its simplified screen (Pedido 030, item 12).
  const street = streetMode();
  document.body.classList.toggle('street-mode', street);
  view.className = 'view view-' + (street ? 'street' : ui.route.view);
  view.innerHTML = (street ? streetView() : VIEWS[ui.route.view]()).html;
  hydrateIcons(view);
  resizeBlocks();

  restoreFocus(focus, routeChanged);
  if (routeChanged && document.body.dataset.input === 'keyboard') view.focus({ preventScroll: true });
  if (routeChanged && !street && !reduceMotion() && view.animate)
    view.animate(
      [
        { opacity: 0.4, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  lastRoute = key;
  document.dispatchEvent(new Event('clareza:rendered'));
}

/**
 * The "+" at the top is the global quick capture: a task everywhere, a new entry (lançamento) on
 * Dinheiro: the one way to add money on that screen (aria-label "Novo lançamento", also when only the icon shows).
 */
function updateQuickCreate() {
  const button = maybe('#quick-create');
  if (!button) return;
  const money = ui.route.view === 'finance' && store.data.finance.accounts.some((a) => !a.archived);
  button.dataset.action = money ? 'finance-new-tx' : 'new-task';
  button.setAttribute('aria-label', money ? 'Novo lançamento' : 'Nova tarefa');
  const text = button.querySelector('.label');
  if (text) text.textContent = money ? 'Lançar' : 'Nova tarefa';
}

/** Grows page-block textareas to fit their content. */
export function resizeBlocks(root: ParentNode = document) {
  root.querySelectorAll<HTMLTextAreaElement>('.block-input').forEach((element) => {
    element.style.height = 'auto';
    element.style.height = element.scrollHeight + 'px';
  });
}

/** Saves, re-renders and optionally confirms with a toast (with undo). */
export function commit(message?: string, undo?: () => void): boolean {
  const ok = save();
  render();
  if (ok && message) toast(message, undo);
  return ok;
}

export function navigate(view: string, id = '') {
  flushAutosave();
  const hash = hashFor(view, id);
  if (location.hash === hash) readRoute();
  else location.hash = hash;
  document.dispatchEvent(new Event('clareza:navigated'));
}

export function readRoute() {
  ui.route = parseHash(location.hash);
  ui.query = '';
  ui.projectFilter = '';
  ui.labelFilter = '';
  ui.milestoneFilter = '';
  restoreViewPreference();
  render();
  window.scrollTo?.(0, 0);
}

/** Re-renders only the task results (used while typing in the search box). */
export function updateTaskResults(html: () => Raw) {
  const results = maybe('#task-results');
  if (!results) return;
  results.innerHTML = html().html;
  hydrateIcons(results);
}

export function showLoadError() {
  if (store.loadError) toast(store.loadError);
}
