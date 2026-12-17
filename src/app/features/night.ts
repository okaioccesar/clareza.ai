/**
 * "Resumo da noite" on "Hoje" (Pedido 030, item 11): from the hour chosen in Preferências → Joey e voz
 * (19h by default), a card closes the day: done, left, the day's money. "Planejar amanhã" moves what is
 * left to tomorrow after a confirmation, through the Joey's history (so "Desfazer" works from the toast
 * and from "O que o Joey fez"). With the Joey's voice on, "Ouvir" reads the summary out loud.
 */
import { moneySign, moneyTone } from '../../core/money-tone.ts';
import { dateKey } from '../../core/dates.ts';
import { money } from '../../core/finance.ts';
import { logJoey } from '../../core/joey-log.ts';
import { isNightTime, nightHour, nightSpeech, nightSummary, planTomorrow } from '../../core/night.ts';
import { newId } from '../../core/workspace.ts';
import { html, maybe, storage, type Raw } from '../dom.ts';
import { icon } from '../icons.ts';
import { save, store } from '../store.ts';
import { render } from '../render.ts';
import { toast } from '../toast.ts';
import { renderJoeyHistory, speak, undoJoeyEntry, voicePreference } from './joey.ts';

export const NIGHT_KEY = 'joey.resumoNoite';
/** Waiting for "Levar para amanhã?" to be confirmed. */
let confirming = false;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function nightCard(today = dateKey(), now = new Date()): Raw {
  if (!isNightTime(storage.get(NIGHT_KEY), now)) return html``;
  const s = nightSummary(store.data, today);
  const net = s.income - s.expenses;
  const voice = voicePreference() !== 'nunca';
  const shown = s.left.slice(0, 3);
  return html`<section class="panel night-card" aria-labelledby="night-heading">
    <div class="section-heading">
      <h2 id="night-heading">${icon('moon')}Resumo da noite</h2>
      ${voice ? html`<button type="button" class="text-button" data-night="speak">${icon('mic')}Ouvir</button>` : ''}
    </div>
    <p class="night-lead">Fechei seu dia.</p>
    <dl class="night-stats">
      <div>
        <dt>Concluídas</dt>
        <dd>${s.done.length}</dd>
      </div>
      <div>
        <dt>Ficou</dt>
        <dd>${s.left.length}</dd>
      </div>
      <div>
        <dt>Dinheiro do dia</dt>
        <dd class="${moneyTone(net)}">
          ${s.income || s.expenses ? moneySign(net) + money(Math.abs(net)) : '—'}
        </dd>
      </div>
    </dl>
    ${
      s.income || s.expenses
        ? html`<p class="small muted">
            Entrou <span class="${moneyTone(s.income)}">${moneySign(s.income)}${money(s.income)}</span> · saiu
            <span class="${moneyTone(-s.expenses)}">${moneySign(-s.expenses)}${money(s.expenses)}</span>
          </p>`
        : html`<p class="small muted">Nenhum lançamento hoje.</p>`
    }
    ${
      shown.length
        ? html`<ul class="night-left">
            ${shown.map((t) => html`<li>${t.title}</li>`)}
            ${s.left.length > shown.length ? html`<li class="muted">e mais ${s.left.length - shown.length}</li>` : ''}
          </ul>`
        : ''
    }
    ${
      !s.left.length
        ? html`<p class="night-clear">${icon('check')}Nada para trás. Amanhã começa limpo.</p>`
        : confirming
          ? html`<div class="night-confirm" role="group" aria-label="Confirmar">
              <p><strong>Levar ${count(s.left.length, 'tarefa', 'tarefas')} para amanhã?</strong></p>
              <div class="button-row">
                <button type="button" class="button primary" data-night="confirm">Levar para amanhã</button>
                <button type="button" class="button secondary" data-night="cancel">Cancelar</button>
              </div>
            </div>`
          : html`<button type="button" class="button primary night-plan" data-night="plan">
              ${icon('calendar')}Planejar amanhã
            </button>`
    }
  </section>`;
}

function planNow() {
  confirming = false;
  const data = store.data;
  const previous = structuredClone(data);
  const changes = planTomorrow(data);
  if (!changes.length) return render();
  const label = `${count(changes.length, 'tarefa levada', 'tarefas levadas')} para amanhã`;
  const entry = logJoey(data, { kind: 'plan', source: 'texto', label, changes }, newId());
  if (!save()) {
    store.replace(previous);
    return render();
  }
  render();
  renderJoeyHistory();
  toast(`Amanhã planejado: ${label}.`, () => undoJoeyEntry(entry.id));
}

export function setupNight() {
  document.addEventListener('click', (event) => {
    const action = (event.target as HTMLElement).closest?.<HTMLElement>('[data-night]')?.dataset.night;
    if (!action) return;
    if (action === 'plan' || action === 'cancel') {
      confirming = action === 'plan';
      render();
      if (confirming) maybe<HTMLElement>('[data-night="confirm"]')?.focus();
    } else if (action === 'confirm') planNow();
    else if (action === 'speak') {
      const spoke = speak(nightSpeech(nightSummary(store.data, dateKey()), money), true);
      if (!spoke) toast('Este aparelho não tem voz disponível agora.');
    }
  });
  const select = maybe<HTMLSelectElement>('#night-hour');
  if (select) {
    const hour = nightHour(storage.get(NIGHT_KEY));
    select.value = hour === null ? 'off' : String(hour);
    select.addEventListener('change', () => {
      storage.set(NIGHT_KEY, select.value);
      toast(select.value === 'off' ? 'Resumo da noite desligado.' : `Resumo da noite a partir das ${select.value}h.`);
      render();
    });
  }
}
