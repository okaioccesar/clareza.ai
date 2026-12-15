/** Building blocks shared by several views. */
import { html, type Raw } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { distinctKeys, paletteKey } from '../../core/palette.ts';
import type { Color } from '../../core/model.ts';
import { store } from '../store.ts';

export function button(
  label: string,
  action: string,
  style: 'primary' | 'secondary' | 'ghost' = 'secondary',
  symbol?: IconName,
): Raw {
  return html`<button type="button" class="button ${style}" data-action="${action}">
    ${symbol ? icon(symbol) : ''}${label}
  </button>`;
}

export function pageHeading(eyebrow: string, title: string, description: string, actions: Raw | string = ''): Raw {
  return html`<header class="page-heading">
    <div>
      ${eyebrow ? html`<p class="eyebrow">${eyebrow}</p>` : ''}
      <h1>${title}</h1>
      ${description ? html`<p class="lead">${description}</p>` : ''}
    </div>
    <div class="heading-actions">${actions}</div>
  </header>`;
}

/** Joey's body poses (public/joey/), used in the main empty states. Drawn as a mask in the brand color. */
export type JoeyPose = 'sentado' | 'pulando' | 'em-pe';

export function joey(pose: JoeyPose): Raw {
  return html`<span class="joey-pose ${pose}" aria-hidden="true"></span>`;
}

export function emptyState(
  title: string,
  text: string,
  action?: { action: string; label: string },
  symbol: IconName = 'inbox',
  pose?: JoeyPose,
): Raw {
  return html`<div class="empty">
    ${pose ? joey(pose) : html`<span class="empty-icon">${icon(symbol)}</span>`}
    <h3>${title}</h3>
    <p>${text}</p>
    ${action ? button(action.label, action.action, 'secondary', 'plus') : ''}
  </div>`;
}

export function sectionHeading(title: string, extra: Raw | string = '', count?: number): Raw {
  return html`<div class="section-heading">
    <h2>${title}${count !== undefined ? html` <span class="count">${count}</span>` : ''}</h2>
    ${extra}
  </div>`;
}

export function linkButton(label: string, view: string, id = ''): Raw {
  return html`<button type="button" class="text-button" data-action="nav" data-view="${view}" data-id="${id}">
    ${label}${icon('arrow')}
  </button>`;
}

export function tabs(items: [key: string, label: string, count?: number][], current: string, action: string): Raw {
  return html`<div class="tabs" role="group">
    ${items.map(
      ([key, label, count]) =>
        html`<button type="button" data-action="${action}" data-tab="${key}" aria-pressed="${key === current}">
          ${label}${count !== undefined ? html`<span class="count">${count}</span>` : ''}
        </button>`,
    )}
  </div>`;
}

/** Category dot; any saved color is shown in the Joey palette (Pedido 030, item 6). */
export const colorDot = (color: string | { id: string; color?: unknown }) =>
  html`<i class="dot ${typeof color === 'string' ? paletteKey(color) : shownColor(color)}" aria-hidden="true"></i>`;

/**
 * The palette key to SHOW for an area or project, without two areas (or two projects) sharing a
 * tone (Pedido 036, item 1). The one place the views ask for an area/project color.
 */
export function shownColor(entity: { id: string; color?: unknown }): Color {
  const data = store.data;
  const list = data.areas.some((a) => a.id === entity.id) ? data.areas : data.projects;
  return distinctKeys(list).get(entity.id) ?? paletteKey(entity.color);
}

/** "Joey, organiza pra mim": suggests dates for the tasks without a date (Pedido 030). */
export function triageButton(count: number): Raw | '' {
  if (!count) return '';
  return html`<button type="button" class="button secondary joey-triage-button" data-action="joey-triage">
    <span class="joey-avatar sm" data-state="idle" aria-hidden="true">${icon('joey')}</span>Joey, organiza pra mim
  </button>`;
}
