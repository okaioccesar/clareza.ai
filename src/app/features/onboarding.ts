/**
 * "Cadastro de 1 minuto" (Pedido 030, item 10): three short steps for a new, empty space —
 * name, what to organize (tarefas, dinheiro, hábitos) and an optional balance/income.
 * "Pular" is always visible. Shown once per account (remembered in this browser) and never to
 * someone who already has data. Everything it creates goes in one commit, so one "Desfazer" removes it.
 * It does not touch the sign-in.
 */
import { brand } from '../../brand.ts';
import { money, parseMoney } from '../../core/finance.ts';
import { firstSetup, undoSetup, type SetupFocus } from '../../core/setup.ts';
import { hasContent } from '../../core/sync.ts';
import { $, html, maybe, storage, type Raw } from '../dom.ts';
import { hydrateIcons, icon, type IconName } from '../icons.ts';
import { store } from '../store.ts';
import { commit } from '../render.ts';
import { LOCKED_EVENT, profile } from '../session.ts';
import { accountService } from './account.ts';

const FOCUS: [SetupFocus, IconName, string, string][] = [
  ['tarefas', 'check', 'Tarefas', 'O que fazer hoje e nos próximos dias'],
  ['dinheiro', 'wallet', 'Dinheiro', 'Gastos, entradas e contas a pagar'],
  ['habitos', 'repeat', 'Hábitos', 'Pequenas rotinas que viram sequência'],
];

const STEPS = 3;
let step = 0;
let shownThisSession = false;
const choice = {
  name: '',
  focus: new Set<SetupFocus>(['tarefas']),
  balance: '',
  income: '',
};

const dialog = () => $<HTMLDialogElement>('#onboarding-dialog');
const doneKey = () => `clareza.onboarded.${accountService.id || 'local'}`;

export function markOnboarded() {
  storage.set(doneKey(), new Date().toISOString());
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
      <p class="onboarding-step">Passo 1 de 3</p>
      <h2 id="onboarding-title">Boas-vindas ao ${brand.name}. Como você quer ser chamado?</h2>
      <p class="muted">Leva um minuto. Eu deixo seu dia pronto.</p>
      <label class="field"
        ><span class="sr-only">Seu nome</span
        ><input
          class="input"
          id="onboarding-name"
          maxlength="80"
          autocomplete="nickname"
          value="${choice.name}"
          placeholder="Seu nome"
      /></label>`;

  if (step === 1)
    return html`<p class="onboarding-step">Passo 2 de 3</p>
      <h2 id="onboarding-title">O que você quer organizar?</h2>
      <p class="muted">Marque um ou mais. Dá para mudar depois.</p>
      <div class="focus-list" role="group" aria-label="O que organizar">
        ${FOCUS.map(
          ([key, symbol, title, text]) =>
            html`<label class="focus-choice"
              ><input type="checkbox" data-onboarding-focus="${key}" ${choice.focus.has(key) ? 'checked' : ''} /><span
                class="focus-icon"
                >${icon(symbol)}</span
              ><span><strong>${title}</strong><small>${text}</small></span></label
            >`,
        )}
      </div>`;

  return html`<p class="onboarding-step">Passo 3 de 3</p>
    <h2 id="onboarding-title">Quer começar com seu dinheiro?</h2>
    <p class="muted">Opcional. Fica só com você e ajuda o Joey a mostrar quanto está disponível.</p>
    <label class="field"
      >Saldo de hoje na conta principal <span class="optional">opcional</span
      ><input
        class="input"
        id="onboarding-balance"
        inputmode="decimal"
        maxlength="20"
        value="${choice.balance}"
        placeholder="R$ 0,00"
        aria-describedby="onboarding-balance-hint"
      /><small class="field-hint" id="onboarding-balance-hint">Dinheiro em espécie você lança depois.</small></label
    >
    <label class="field"
      >Renda por mês <span class="optional">opcional</span
      ><input
        class="input"
        id="onboarding-income"
        inputmode="decimal"
        maxlength="20"
        value="${choice.income}"
        placeholder="R$ 0,00"
    /></label>`;
}

function renderStep() {
  const last = step === STEPS - 1;
  const body = html`${dots()}${stepContent()}
    <div class="dialog-actions">
      ${step ? html`<button type="button" class="text-button" data-onboarding="back">Voltar</button>` : ''}
      <button type="button" class="text-button" data-onboarding="skip">Pular</button>
      <span class="spacer"></span>
      <button type="button" class="button primary" data-onboarding="${last ? 'finish' : 'next'}">
        ${last ? 'Começar' : 'Continuar'}${icon('arrow')}
      </button>
    </div>`;
  const container = $('#onboarding-body');
  container.innerHTML = body.html;
  hydrateIcons(container);
  maybe<HTMLElement>(
    '#onboarding-body input, #onboarding-body [data-onboarding="next"], #onboarding-body [data-onboarding="finish"]',
  )?.focus();
}

function readStep() {
  const name = maybe<HTMLInputElement>('#onboarding-name');
  if (name) choice.name = name.value.trim();
  const balance = maybe<HTMLInputElement>('#onboarding-balance');
  if (balance) choice.balance = balance.value.trim();
  const income = maybe<HTMLInputElement>('#onboarding-income');
  if (income) choice.income = income.value.trim();
}

/** "1.500,50" → cents; empty or invalid → null (the field is optional). */
function cents(text: string): number | null {
  if (!text) return null;
  const value = parseMoney(text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Creates what the answers ask for, in one commit with "Desfazer". */
function apply() {
  const result = firstSetup(
    store.data,
    { focus: [...choice.focus], balance: cents(choice.balance), income: cents(choice.income) },
    money,
  );
  const count = result.tasks.length + result.habits.length + result.accounts.length;
  commit(
    count ? 'Tudo pronto. Seu dia já está montado.' : 'Tudo pronto.',
    count
      ? () => {
          undoSetup(store.data, result);
          commit('Cadastro desfeito.');
        }
      : undefined,
  );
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
  $('#onboarding-body').addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    const action = target.closest<HTMLElement>('[data-onboarding]')?.dataset.onboarding;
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
    const focus = target.dataset.onboardingFocus as SetupFocus | undefined;
    if (focus) target.checked ? choice.focus.add(focus) : choice.focus.delete(focus);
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
