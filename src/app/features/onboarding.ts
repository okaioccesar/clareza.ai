/**
 * "Primeiros passos": a short guided setup for a new, empty account.
 *
 * Shown once per account (remembered in this browser) when the workspace is empty.
 * It creates the chosen areas and routines (repeating tasks) in one commit, so a
 * single "Desfazer" removes everything it added.
 */
import { brand } from '../../brand.ts';
import { addDays, dateKey } from '../../core/dates.ts';
import type { Area, Color, Task } from '../../core/model.ts';
import { nextDate, type RepeatRule } from '../../core/recurrence.ts';
import { hasContent } from '../../core/sync.ts';
import { blankTask, newId } from '../../core/workspace.ts';
import { $, html, maybe, storage, type Raw } from '../dom.ts';
import { hydrateIcons, icon } from '../icons.ts';
import { store } from '../store.ts';
import { commit } from '../render.ts';
import { LOCKED_EVENT, profile } from '../session.ts';
import { accountService } from './account.ts';
import { enable, getSettings, supported } from './notifications.ts';
import { renderInstall } from './pwa.ts';

const AREAS: [string, Color][] = [
  ['Trabalho', 'orange'],
  ['Saúde', 'green'],
  ['Estudos', 'purple'],
  ['Finanças', 'blue'],
  ['Casa', 'rose'],
  ['Família', 'rose'],
  ['Projetos pessoais', 'purple'],
];

interface Routine {
  id: string;
  title: string;
  label: string;
  area: string;
  rule: RepeatRule;
  time?: string;
}

const ROUTINES: Routine[] = [
  { id: 'water', title: 'Beber 2 litros de água', label: 'Todo dia', area: 'Saúde', rule: { repeat: 'daily' } },
  {
    id: 'train',
    title: 'Treinar',
    label: 'Seg, qua e sex · 7h',
    area: 'Saúde',
    rule: { repeat: 'weekly', days: [1, 3, 5] },
    time: '07:00',
  },
  {
    id: 'read',
    title: 'Ler 10 páginas',
    label: 'Todo dia · 21h',
    area: 'Estudos',
    rule: { repeat: 'daily' },
    time: '21:00',
  },
  {
    id: 'plan',
    title: 'Planejar a semana',
    label: 'Domingo · 18h',
    area: '',
    rule: { repeat: 'weekly', days: [0] },
    time: '18:00',
  },
  { id: 'money', title: 'Revisar as finanças', label: 'Todo mês', area: 'Finanças', rule: { repeat: 'monthly' } },
  { id: 'house', title: 'Arrumar a casa', label: 'Sábado', area: 'Casa', rule: { repeat: 'weekly', days: [6] } },
];

const STEPS = 4;
let step = 0;
let shownThisSession = false;
const choice = {
  name: '',
  areas: new Set(['Trabalho', 'Saúde', 'Estudos']),
  routines: new Set(['water', 'train', 'plan']),
  firstTask: '',
};

const dialog = () => $<HTMLDialogElement>('#onboarding-dialog');
const doneKey = () => `clareza.onboarded.${accountService.id || 'local'}`;

export function markOnboarded() {
  storage.set(doneKey(), new Date().toISOString());
}

/** First date on or after today that matches the rule. */
function firstDate(rule: RepeatRule, today = dateKey()): string {
  if (rule.repeat !== 'weekly') return today;
  const yesterday = addDays(today, -1);
  return nextDate(yesterday, rule, yesterday);
}

function dots(): Raw {
  return html`<div class="onboarding-dots" aria-hidden="true">
    ${Array.from({ length: STEPS }, (_, i) => html`<i class="${i === step ? 'current' : i < step ? 'done' : ''}"></i>`)}
  </div>`;
}

function stepContent(): Raw {
  if (step === 0)
    return html`<span class="onboarding-mark"
        ><svg class="brand-mark" aria-hidden="true"><use href="#brand-mark" /></svg
      ></span>
      <h2 id="onboarding-title">Boas-vindas ao ${brand.name}.</h2>
      <p class="muted">Em menos de um minuto, deixamos seu espaço pronto para você subir um degrau por dia.</p>
      <label class="field"
        >Como você quer ser chamado?<input
          class="input"
          id="onboarding-name"
          maxlength="80"
          autocomplete="nickname"
          value="${choice.name}"
          placeholder="Seu nome"
      /></label>`;

  if (step === 1)
    return html`<h2 id="onboarding-title">Quais áreas da sua vida você quer organizar?</h2>
      <p class="muted">Áreas agrupam tarefas e projetos. Você pode mudar depois.</p>
      <div class="choice-grid" role="group" aria-label="Áreas da vida">
        ${AREAS.map(
          ([title, color]) =>
            html`<label class="choice"
              ><input
                type="checkbox"
                data-onboarding-area="${title}"
                ${choice.areas.has(title) ? 'checked' : ''}
              /><span><i class="dot ${color}"></i>${title}</span></label
            >`,
        )}
      </div>`;

  if (step === 2)
    return html`<h2 id="onboarding-title">Comece com algumas rotinas.</h2>
      <p class="muted">
        Elas se repetem sozinhas: ao concluir a de hoje, a próxima aparece na data certa. Marque o que faz sentido para
        você.
      </p>
      <div class="routine-list" role="group" aria-label="Rotinas sugeridas">
        ${ROUTINES.map(
          (r) =>
            html`<label class="routine"
              ><input
                type="checkbox"
                class="check small"
                data-onboarding-routine="${r.id}"
                ${choice.routines.has(r.id) ? 'checked' : ''}
              /><span><strong>${r.title}</strong><small>${icon('repeat')}${r.label}</small></span></label
            >`,
        )}
      </div>
      <label class="field"
        >Uma tarefa para hoje <span class="optional">opcional</span
        ><input
          class="input"
          id="onboarding-task"
          maxlength="200"
          value="${choice.firstTask}"
          placeholder="Ex.: responder os e-mails"
      /></label>`;

  const settings = getSettings();
  return html`<h2 id="onboarding-title">Quer ser lembrado na hora certa?</h2>
    <p class="muted">Avisamos das tarefas com horário e mandamos um resumo do dia de manhã.</p>
    <div class="onboarding-card">
      <span class="onboarding-icon">${icon('bell')}</span>
      <div>
        <strong>Lembretes</strong
        ><small id="onboarding-notify-status"
          >${settings.enabled ? 'Ativados neste dispositivo.' : supported() ? 'Você pode mudar isso em Preferências.' : 'Este navegador não oferece notificações.'}</small
        >
      </div>
      ${settings.enabled ? html`<span class="badge">${icon('check')}Ativos</span>` : html`<button type="button" class="button secondary" id="onboarding-notify" ${supported() ? '' : 'disabled'}>Ativar</button>`}
    </div>
    <div class="onboarding-card install-area" data-install>
      <span class="onboarding-icon">${icon('download')}</span>
      <div><strong>Instalar o app</strong><small data-install-text></small></div>
      <button type="button" class="button secondary" data-install-button hidden>Instalar</button>
    </div>`;
}

function renderStep() {
  const last = step === STEPS - 1;
  const body = html`${dots()}${stepContent()}
    <div class="dialog-actions">
      ${step ? html`<button type="button" class="text-button" data-onboarding="back">Voltar</button>` : html`<button type="button" class="text-button" data-onboarding="skip">Pular</button>`}
      <span class="spacer"></span>
      <button type="button" class="button primary" data-onboarding="${last ? 'finish' : 'next'}">
        ${last ? 'Começar' : 'Continuar'}${icon('arrow')}
      </button>
    </div>`;
  const container = $('#onboarding-body');
  container.innerHTML = body.html;
  hydrateIcons(container);
  renderInstall();
  maybe<HTMLElement>(
    '#onboarding-body input, #onboarding-body [data-onboarding="next"], #onboarding-body [data-onboarding="finish"]',
  )?.focus();
}

function readStep() {
  const name = maybe<HTMLInputElement>('#onboarding-name');
  if (name) choice.name = name.value.trim();
  const task = maybe<HTMLInputElement>('#onboarding-task');
  if (task) choice.firstTask = task.value.trim();
}

/** Creates the chosen areas, routines and first task. */
function apply() {
  const data = store.data;
  const today = dateKey();
  const areaIds = new Map<string, string>();
  const created: { areas: Area[]; tasks: Task[] } = { areas: [], tasks: [] };

  for (const [title, color] of AREAS) {
    if (!choice.areas.has(title)) continue;
    const existing = data.areas.find((a) => a.title === title);
    if (existing) {
      areaIds.set(title, existing.id);
      continue;
    }
    const area: Area = { id: newId(), title, description: '', color };
    created.areas.push(area);
    areaIds.set(title, area.id);
  }
  for (const routine of ROUTINES) {
    if (!choice.routines.has(routine.id)) continue;
    const date = firstDate(routine.rule, today);
    created.tasks.push(
      blankTask({
        title: routine.title,
        date,
        time: routine.time ?? '',
        areaId: areaIds.get(routine.area) ?? '',
        repeat: routine.rule.repeat,
        repeatEvery: 1,
        repeatDays: routine.rule.days ?? [],
        repeatDay: Number(date.slice(-2)),
      }),
    );
  }
  if (choice.firstTask) created.tasks.push(blankTask({ title: choice.firstTask.slice(0, 200), date: today }));

  data.areas.push(...created.areas);
  data.tasks.push(...created.tasks);
  const count = created.tasks.length;
  commit(count ? `Tudo pronto: ${count} ${count === 1 ? 'tarefa criada' : 'tarefas criadas'}.` : 'Tudo pronto.', () => {
    const areaSet = new Set(created.areas.map((a) => a.id));
    const taskSet = new Set(created.tasks.map((t) => t.id));
    store.data.areas = store.data.areas.filter((a) => !areaSet.has(a.id));
    store.data.tasks = store.data.tasks.filter((t) => !taskSet.has(t.id));
    commit('Primeiros passos desfeitos.');
  });
}

async function finish() {
  readStep();
  markOnboarded();
  dialog().close();
  if (choice.name && choice.name !== profile.name) {
    profile.name = choice.name;
    if (accountService.signedIn) accountService.saveProfile({ display_name: choice.name }).catch(() => {});
  }
  apply();
}

function skip() {
  markOnboarded();
  dialog().close();
}

export function openOnboarding() {
  step = 0;
  shownThisSession = true;
  choice.name = profile.name.includes('@') ? '' : profile.name;
  renderStep();
  if (!dialog().open) dialog().showModal();
}

/** Opens the guide for an empty workspace that has not seen it yet. */
function maybeOpen() {
  if (shownThisSession || storage.get(doneKey())) return;
  if ($('#app-shell').hidden || maybe('dialog[open]')) return;
  if (hasContent(store.data)) {
    markOnboarded(); // Existing users never see the guide.
    return;
  }
  openOnboarding();
}

export function setupOnboarding() {
  document.addEventListener('clareza:rendered', () => setTimeout(maybeOpen, 0));
  dialog().addEventListener('cancel', () => markOnboarded());
  // Another account may sign in next; it gets its own chance to see the guide.
  document.addEventListener(LOCKED_EVENT, () => {
    shownThisSession = false;
    dialog().close();
  });
  $('#onboarding-body').addEventListener('click', async (event) => {
    const target = event.target as HTMLElement;
    const action = target.closest<HTMLElement>('[data-onboarding]')?.dataset.onboarding;
    if (target.closest('#onboarding-notify')) {
      await enable(true);
      renderStep();
      return;
    }
    if (!action) return;
    readStep();
    if (action === 'next') step = Math.min(STEPS - 1, step + 1);
    if (action === 'back') step = Math.max(0, step - 1);
    if (action === 'skip') return skip();
    if (action === 'finish') return finish();
    renderStep();
  });
  $('#onboarding-body').addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    const { onboardingArea, onboardingRoutine } = target.dataset;
    if (onboardingArea) target.checked ? choice.areas.add(onboardingArea) : choice.areas.delete(onboardingArea);
    if (onboardingRoutine)
      target.checked ? choice.routines.add(onboardingRoutine) : choice.routines.delete(onboardingRoutine);
  });
  $('#onboarding-body').addEventListener('keydown', (event) => {
    if (
      event.key === 'Enter' &&
      (event.target as HTMLElement).tagName === 'INPUT' &&
      (event.target as HTMLInputElement).type !== 'checkbox'
    ) {
      event.preventDefault();
      $<HTMLButtonElement>(
        '#onboarding-body [data-onboarding="next"], #onboarding-body [data-onboarding="finish"]',
      ).click();
    }
  });
}
