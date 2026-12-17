/** "Finanças": accounts, cards, loans and the month's money in and out. */
import { dateKey } from '../../core/dates.ts';
import {
  addMonths,
  ASSET_KINDS,
  balance,
  billOpen,
  budgetStatus,
  cardStatus,
  category,
  dailySpending,
  debtStatus,
  monthDues,
  suggestedPayment,
  dueState,
  groupByDay,
  loanStatus,
  pixLabel,
  money,
  monthSummary,
  overview,
  upcomingBills,
  type Account,
  type AccountKind,
  type Bill,
  type Due,
  type Finance,
  type Transaction,
} from '../../core/finance.ts';
import { html, type Raw } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { store } from '../store.ts';
import { ui } from '../ui.ts';
import { dateLabel, shortDate } from '../format.ts';
import { joey } from '../components/common.ts';
import { paletteHex } from '../../core/palette.ts';
import { dueTone, moneySign, moneyTone } from '../../core/money-tone.ts';
import { barChart, donutChart, type ChartFormat } from '../components/charts.ts';

export const KIND_LABEL: Record<AccountKind, string> = {
  cash: 'Dinheiro',
  checking: 'Conta corrente',
  savings: 'Poupança / investimento',
  credit: 'Cartão de crédito',
  loan: 'Financiamento',
};
export const KIND_ICON: Record<AccountKind, IconName> = {
  cash: 'cash',
  checking: 'bank',
  savings: 'piggy',
  credit: 'card',
  loan: 'loan',
};

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
export const MONEY_CHART: ChartFormat = {
  value: money,
  axis: (cents) => 'R$ ' + compact.format(cents / 100),
  average: money,
};

export const financeMonth = () => addMonths(dateKey().slice(0, 7) + '-01', ui.financeMonth).slice(0, 7);

function monthLabel(month: string) {
  const label = new Date(month + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function accountTile(account: Account, today: string): Raw {
  const data = store.data.finance;
  const selected = ui.financeAccount === account.id;
  const head = html`<span class="tile-top"
    ><span class="tile-icon">${icon(KIND_ICON[account.kind])}</span
    ><button
      type="button"
      class="icon-button small"
      data-action="finance-edit-account"
      data-id="${account.id}"
      aria-label="Editar ${account.name}"
    >
      ${icon('more')}
    </button></span
  >`;
  let body: Raw;
  if (ASSET_KINDS.includes(account.kind)) {
    const value = balance(data, account, today);
    body = html`<span class="money-big ${value < 0 ? 'negative' : ''}">${money(value)}</span>
      <span class="tile-text">Saldo hoje</span>`;
  } else if (account.kind === 'credit') {
    const status = cardStatus(data, account, today);
    const due = status.closed && status.closed.remaining > 0 ? status.closed : status.open;
    body = html`<span class="money-big">${money(due === status.open ? status.open.total : due.remaining)}</span>
      <span class="tile-text"
        >${due === status.open ? 'Fatura aberta' : 'Fatura fechada'} · vence ${shortDate(due.due)}</span
      >
      <span class="tile-text">Fecha dia ${account.closingDay}</span>
      ${
        account.limit
          ? html`<span class="progress-label card-limit"
                ><span
                  >Usado <strong>${money(account.limit - status.available)}</strong> de ${money(account.limit)}</span
                ></span
              >
              <span
                class="progress ${status.usedPercent >= 90 ? 'danger' : 'plan'}"
                role="img"
                aria-label="Limite usado: ${status.usedPercent}%"
                ><i style="width:${status.usedPercent}%"></i
              ></span>
              <span class="tile-text card-available">Disponível <strong>${money(status.available)}</strong></span>`
          : ''
      }
      <button
        type="button"
        class="button secondary small-button"
        data-action="finance-pay-card"
        data-id="${account.id}"
      >
        Pagar fatura
      </button>`;
  } else {
    const status = loanStatus(data, account);
    body = html`<span class="money-big">${money(status.owed)}</span>
      <span class="tile-text">Saldo devedor${status.nextDue ? html` · próxima ${shortDate(status.nextDue)}` : ''}</span>
      <span class="progress-label"
        ><span>${status.paid} de ${account.installments} parcelas</span><span>${status.percent}%</span></span
      >
      <span class="progress good" aria-hidden="true"><i style="width:${status.percent}%"></i></span>
      ${
        status.remaining
          ? html`<button
              type="button"
              class="button secondary small-button"
              data-action="finance-pay-loan"
              data-id="${account.id}"
            >
              Pagar parcela de ${money(account.installmentAmount)}
            </button>`
          : html`<span class="badge">${icon('check')}Quitado</span>`
      }`;
  }
  return html`<article class="tile account-tile ${account.color} ${selected ? 'selected' : ''}">
    ${head}
    <button
      type="button"
      class="account-name"
      data-action="finance-filter"
      data-id="${account.id}"
      aria-pressed="${selected}"
    >
      <strong>${account.name}</strong><small>${KIND_LABEL[account.kind]}${account.primary ? ' · principal' : ''}</small>
    </button>
    ${body}
  </article>`;
}

/** Long names get a clean "…" at a word boundary instead of being cut mid-word by CSS. */
export function shorten(text: string, max = 24): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max / 2 ? cut.slice(0, space) : cut).trimEnd() + '…';
}

function transactionRow(t: Transaction, accounts: Map<string, Account>): Raw {
  const account = accounts.get(t.accountId);
  const to = accounts.get(t.toAccountId);
  const sign = moneySign(t.kind);
  const cat = t.kind === 'transfer' ? null : category(store.data.finance, t.category);
  const title =
    t.description || (t.kind === 'transfer' ? `${account?.name ?? ''} → ${to?.name ?? ''}` : (cat?.label ?? ''));
  // The Pix tag only adds something when the title does not already say it ("Pix recebido do Leo").
  const pixText = pixLabel(t);
  const pix = pixText && !title.toLowerCase().includes(pixText.toLowerCase()) ? pixText : '';
  return html`<button type="button" class="tx-row" data-action="finance-edit-tx" data-id="${t.id}">
    <span class="tx-icon ${t.kind}" ${cat ? html`data-cat style="--cat-hex:${paletteHex(cat.color)}"` : ''}
      >${icon(t.kind === 'transfer' ? 'transfer' : t.kind === 'income' ? 'arrowDown' : 'arrowUp')}</span
    >
    <span class="tx-main">
      <strong
        >${title}${t.installments > 1 ? html` <span class="tx-installment">${t.installment}/${t.installments}</span>` : ''}</strong
      >
      <small
        >${pix ? html`<span class="pix-tag ${t.kind}">${pix}</span> ` : ''}${t.kind === 'transfer' ? `${account?.name ?? ''} → ${to?.name ?? ''}` : `${shorten(cat?.label ?? '')} · ${account?.name ?? ''}`}</small
      >
    </span>
    <span class="tx-amount ${t.kind} ${moneyTone(t.kind)}">${sign}${money(t.amount)}</span>
  </button>`;
}

const DUE_ICON: Record<Due['icon'], IconName> = { card: 'card', loan: 'loan', bill: 'receipt', debt: 'target' };

const DUE_TEXT: Record<ReturnType<typeof dueState>, string> = {
  none: 'Sem data',
  overdue: 'Atrasada',
  today: 'Vence hoje',
  tomorrow: 'Vence amanhã',
  week: '',
  later: '',
};

/** One row of "to pay": bills and debts get a Pay button, cards and loans open their account. */
export function dueRow(item: Due, today: string): Raw {
  const state = dueState(item.due, today);
  const when = DUE_TEXT[state] || dateLabel(item.due);
  const tone = dueTone(state);
  const pay = item.billId
    ? html`<button
        type="button"
        class="button secondary small-button"
        data-action="finance-pay-bill"
        data-id="${item.billId}"
      >
        Pagar
      </button>`
    : item.icon === 'card'
      ? html`<button
          type="button"
          class="button secondary small-button"
          data-action="finance-pay-card"
          data-id="${item.accountId}"
        >
          Pagar
        </button>`
      : html`<button
          type="button"
          class="button secondary small-button"
          data-action="finance-pay-loan"
          data-id="${item.accountId}"
        >
          Pagar
        </button>`;
  return html`<li class="due-row ${state}">
    <span
      class="tx-icon"
      ${item.color.startsWith('#') ? html`data-cat style="--cat-hex:${paletteHex(item.color)}"` : html`style="--cat:var(--${item.color})"`}
      >${icon(DUE_ICON[item.icon])}</span
    >
    <button
      type="button"
      class="due-main"
      data-action="${item.billId ? 'finance-edit-bill' : 'finance-edit-account'}"
      data-id="${item.billId || item.accountId}"
    >
      <strong>${item.title}</strong><small
        ><span class="due-when ${tone}" ${state === 'overdue' ? 'title="Atrasada"' : ''}
          >${state === 'overdue' ? icon('alert') : ''}${when}</span
        >
        · ${item.label}</small
      >
    </button>
    <strong class="money">${money(item.amount)}</strong>
    ${pay}
  </li>`;
}

function debtCard(finance: Finance, bill: Bill, today: string): Raw {
  const status = debtStatus(finance, bill, today);
  return html`<article class="debt-card">
    <div class="debt-top">
      <button type="button" class="due-main" data-action="finance-edit-bill" data-id="${bill.id}">
        <strong>${bill.title}</strong
        ><small
          >Total ${money(bill.total)} · já pago
          ${money(status.paid)}${bill.amount ? ` · parcela ${money(bill.amount)}` : ''}</small
        >
      </button>
      ${
        billOpen(finance, bill)
          ? html`<button
              type="button"
              class="button secondary small-button"
              data-action="finance-pay-bill"
              data-id="${bill.id}"
            >
              Pagar
            </button>`
          : html`<span class="badge">${icon('check')}Quitada</span>`
      }
    </div>
    <span class="progress good" aria-hidden="true"><i style="width:${status.percent}%"></i></span>
    <small class="muted"
      ><strong>Falta ${money(status.remaining)}</strong> · ${status.percent}%
      pago${bill.dueDate ? ` · próximo ${shortDate(bill.dueDate)}` : ' · sem data'}${
        bill.goalDate
          ? html` · meta ${shortDate(bill.goalDate)}:
              <span class="${status.onTrack ? 'trend up' : 'trend down'}"
                >${
                  status.remaining
                    ? status.onTrack
                      ? 'no ritmo'
                      : `precisa de ${money(status.monthlyNeeded)}/mês`
                    : 'cumprida'
                }</span
              >`
          : status.projectedEnd
            ? ` · termina em ${shortDate(status.projectedEnd)}`
            : ''
      }</small
    >
  </article>`;
}

function billRow(finance: Finance, b: Bill, today: string): Raw {
  return dueRow(
    {
      key: b.id,
      title: b.title,
      label: [b.monthly ? 'todo mês' : 'uma vez', b.variable ? 'valor varia' : '', b.notes].filter(Boolean).join(' · '),
      due: b.dueDate,
      amount: suggestedPayment(finance, b, today),
      color: category(finance, b.category).color,
      icon: 'bill',
      billId: b.id,
      accountId: '',
    },
    today,
  );
}

/**
 * "A pagar": one list for everything that is due (bills, card invoices, loan installments), by date.
 * Each bill appears once; debts keep their own card with progress below; bills without a date at the end.
 */
function billsPanel(finance: Finance, today: string): Raw {
  const open = finance.bills.filter((b) => b.kind === 'bill' && billOpen(finance, b));
  const undated = open.filter((b) => !b.dueDate);
  const debts = finance.bills.filter((b) => b.kind === 'debt' && !b.archived);
  const dues = monthDues(finance, today.slice(0, 7), today);
  const rows: { due: string; row: Raw }[] = [
    ...upcomingBills(finance, today, 30)
      .filter((d) => d.icon === 'card' || d.icon === 'loan')
      .map((d) => ({ due: d.due, row: dueRow(d, today) })),
    ...open.filter((b) => b.dueDate).map((b) => ({ due: b.dueDate, row: billRow(finance, b, today) })),
  ].sort((a, b) => a.due.localeCompare(b.due));
  return html`<section class="panel dues-panel">
    <div class="section-heading">
      <h2>A pagar</h2>
      <span class="heading-actions">
        <button type="button" class="text-button" data-action="finance-new-bill" data-kind="bill">
          ${icon('plus')}Conta
        </button>
        <button type="button" class="text-button" data-action="finance-new-bill" data-kind="debt">
          ${icon('plus')}Dívida
        </button>
      </span>
    </div>
    ${
      open.length || debts.length
        ? html`<dl class="dues-summary">
            <div>
              <dt>Vence no mês</dt>
              <dd>${money(dues.bills)}</dd>
            </div>
            <div>
              <dt>Parcelas</dt>
              <dd>${money(dues.installments)}</dd>
            </div>
            <div>
              <dt>Em dívidas</dt>
              <dd>${money(dues.debtTotal)}</dd>
            </div>
          </dl>`
        : ''
    }
    ${
      rows.length
        ? html`<ul class="bills">
            ${rows.map((r) => r.row)}
          </ul>`
        : !undated.length && !debts.length
          ? html`<p class="small muted">
              Cadastre aluguel, luz, internet ou uma dívida. Com vencimento, ela aparece na Hoje e nos lembretes; sem
              data, fica guardada aqui sem virar atrasada.
            </p>`
          : ''
    }
    ${
      undated.length
        ? html`<h3 class="form-section">Sem data</h3>
            <ul class="bills">
              ${undated.map((b) => billRow(finance, b, today))}
            </ul>`
        : ''
    }
    ${
      debts.length
        ? html`<h3 class="form-section">Dívidas</h3>
            ${debts.map((b) => debtCard(finance, b, today))}`
        : ''
    }
  </section>`;
}

/** Planning: only categories with a monthly limit, in calm words ("restam"), red only when it passed. */
function budgetPanel(finance: Finance, month: string): Raw {
  const lines = budgetStatus(finance, month);
  if (!lines.length)
    return html`<p class="plan-empty small muted">
      Quer um teto para mercado ou lazer?
      <button type="button" class="text-button" data-action="finance-budget">Definir limite</button>
    </p>`;
  return html`<section class="panel plan-panel" aria-label="Planejamento do mês">
    <div class="section-heading">
      <h2>Planejamento</h2>
      <button type="button" class="text-button" data-action="finance-budget">Definir limite</button>
    </div>
    <ul class="budget-list">
      ${lines.map((line) => {
        const over = line.left < 0;
        return html`<li class="${over ? 'over' : ''}">
          <span class="progress-label"
            ><span><i data-cat style="--cat-hex:${paletteHex(line.category.color)}"></i>${line.category.label}</span
            ><strong class="plan-left ${over ? 'trend down' : ''}"
              >${over ? `passou ${money(-line.left)}` : `restam ${money(line.left)}`}</strong
            ></span
          >
          <span class="progress ${over ? 'danger' : 'plan'}" aria-hidden="true"
            ><i style="width:${Math.min(100, line.percent)}%"></i
          ></span>
          <small class="muted">${money(line.spent)} de ${money(line.budget)}</small>
        </li>`;
      })}
    </ul>
  </section>`;
}

const STARTERS: [AccountKind, string][] = [
  ['checking', 'Conta corrente'],
  ['cash', 'Dinheiro'],
  ['credit', 'Cartão de crédito'],
  ['savings', 'Poupança'],
  ['loan', 'Financiamento'],
];

export function financeView(): Raw {
  const finance = store.data.finance;
  const today = dateKey();
  const month = financeMonth();
  const accounts = finance.accounts.filter((a) => !a.archived);
  const byId = new Map(finance.accounts.map((a) => [a.id, a]));
  const totals = overview(finance, today);
  const summary = monthSummary(finance, month);
  const filter = ui.financeAccount && byId.has(ui.financeAccount) ? ui.financeAccount : '';
  const transactions = finance.transactions
    .filter((t) => t.date.startsWith(month) && (!filter || t.accountId === filter || t.toAccountId === filter))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const days = groupByDay(transactions, today);

  // No page title: the bar already says "Dinheiro", so the screen opens straight on the balance.
  const accountActions = html`<div class="finance-more-actions">
    <button type="button" class="button secondary" data-action="finance-new-account">${icon('plus')}Nova conta</button
    ><button type="button" class="button ghost" data-action="finance-categories">${icon('tag')}Categorias</button>
  </div>`;

  if (!accounts.length && !finance.bills.length)
    return html`<div class="onboarding finance-start">
      ${joey('em-pe')}
      <h2>Comece cadastrando onde está o seu dinheiro.</h2>
      <p>Uma conta do banco, o dinheiro da carteira, um cartão de crédito ou um financiamento.</p>
      <div class="chips">
        ${STARTERS.map(
          ([kind, label]) =>
            html`<button type="button" class="chip" data-action="finance-new-account" data-kind="${kind}">
              ${icon(KIND_ICON[kind])}${label}
            </button>`,
        )}
      </div>
      <p class="small">Ou comece pelo que precisa pagar:</p>
      <div class="chips">
        <button type="button" class="chip" data-action="finance-new-bill" data-kind="bill">
          ${icon('receipt')}Conta a pagar
        </button>
        <button type="button" class="chip" data-action="finance-new-bill" data-kind="debt">
          ${icon('target')}Dívida
        </button>
      </div>
      <button type="button" class="text-button" data-action="finance-categories">${icon('tag')}Categorias</button>
    </div>`;

  // Charts in greys (Branco Puro): darkest for the biggest slice, then alternating light and dark.
  const slices = summary.byCategory.slice(0, 6).map(({ category: id, amount }, index) => ({
    label: category(finance, id).label,
    value: amount,
    color: CHART_PALETTE[index] ?? CHART_PALETTE.at(-1)!,
  }));
  const parts = composition(finance, today);

  return html`<div class="finance-layout">
    <div class="finance-main">
      <section class="finance-hero" aria-label="Disponível hoje">
        <span class="finance-hero-label">${icon('wallet')}Disponível hoje</span>
        <strong class="finance-hero-value money ${totals.available < 0 ? 'negative' : ''}"
          >${money(totals.available)}</strong
        >
        ${parts.length ? html`<p class="finance-composition">${parts.map(([label, value]) => `${label} ${money(value)}`).join(' · ')}</p>` : ''}
        <dl class="finance-flow">
          <div>
            <dt>${icon('arrowDown')}Entrou</dt>
            <dd class="money ${moneyTone(summary.income)}">${moneySign(summary.income)}${money(summary.income)}</dd>
          </div>
          <div>
            <dt>${icon('arrowUp')}Saiu</dt>
            <dd class="money ${moneyTone(-summary.expenses)}">${moneySign(-summary.expenses)}${money(summary.expenses)}</dd>
          </div>
        </dl>
        <div class="finance-hero-actions">
          <div class="month-switch">
            <button
              type="button"
              class="icon-button"
              data-action="finance-month"
              data-step="-1"
              aria-label="Mês anterior"
            >
              ${icon('left')}
            </button>
            <strong>${monthLabel(month)}</strong>
            <button
              type="button"
              class="icon-button"
              data-action="finance-month"
              data-step="1"
              aria-label="Próximo mês"
            >
              ${icon('chevron')}
            </button>
            ${ui.financeMonth ? html`<button type="button" class="text-button" data-action="finance-month" data-step="0">Mês atual</button>` : ''}
          </div>
        </div>
      </section>

      <div class="section-heading">
        <h2>Contas, cartões e financiamentos</h2>
        ${filter ? html`<button type="button" class="text-button" data-action="finance-filter" data-id="">Mostrar todas</button>` : ''}
      </div>
      <div class="grid accounts-grid">${accounts.map((a) => accountTile(a, today))}</div>
      ${accountActions}

      <section class="panel finance-entries">
        <div class="section-heading">
          <h2>Lançamentos</h2>
          <p class="small muted">
            ${filter ? `Só ${byId.get(filter)!.name} · ` : ''}${transactions.length} em
            ${monthLabel(month).toLowerCase()}
          </p>
        </div>
        ${
          days.length
            ? days.map(
                (day) =>
                  html`<div class="tx-day">
                    <h3>
                      <span>${day.label}</span
                      >${day.total ? html`<span class="tx-day-total ${moneyTone(day.total)}">${moneySign(day.total)}${money(Math.abs(day.total))}</span>` : ''}
                    </h3>
                    ${day.items.map((t) => transactionRow(t, byId))}
                  </div>`,
              )
            : html`<div class="empty tx-empty">
                ${joey('em-pe')}
                <h3>Nenhum lançamento neste mês.</h3>
                <p>Use Lançar, no topo, para registrar um gasto ou uma receita; pagar uma conta também lança aqui.</p>
              </div>`
        }
      </section>

      <details class="finance-charts" ${ui.financeCharts ? 'open' : ''}>
        <summary data-action="finance-charts">${icon('chart')}Ver gráficos</summary>
        <div class="finance-charts-body">
          <section class="panel">
            <div class="section-heading">
              <h2>Gastos por categoria</h2>
              <p class="small muted">${monthLabel(month)}</p>
            </div>
            ${
              slices.length
                ? html`<div class="donut-row">
                    ${donutChart(slices, 'gastos', MONEY_CHART, 'R$ ' + compact.format(summary.expenses / 100))}
                    <ul class="legend-list">
                      ${slices.map((s) => html`<li><i style="background:${s.color}"></i><span>${s.label}</span><strong>${money(s.value)}</strong></li>`)}
                    </ul>
                  </div>`
                : html`<p class="muted chart-empty">Os gastos do mês aparecem aqui.</p>`
            }
          </section>
          <section class="panel chart-panel">
            <div class="section-heading">
              <h2>Gastos por dia</h2>
              <p class="small muted">${monthLabel(month)} · ${money(summary.expenses)}</p>
            </div>
            ${barChart(dailySpending(finance, month), today, 'Gastos por dia', window.matchMedia?.('(max-width: 760px)').matches, MONEY_CHART)}
          </section>
        </div>
      </details>
    </div>
    <aside class="column-side">${billsPanel(finance, today)} ${budgetPanel(finance, month)}</aside>
  </div>`;
}

/** Joey chart colors (Branco Puro): greys only, dark and light alternating so neighbours differ (CSS variables, so both themes work). */
export const CHART_PALETTE = [
  'var(--blue)',
  'var(--rose)',
  'var(--orange)',
  'var(--green)',
  'var(--purple)',
  'var(--border-strong)',
];

const COMPOSITION: [AccountKind, string][] = [
  ['checking', 'Banco'],
  ['savings', 'Guardado'],
  ['cash', 'Espécie'],
];

/** What "Disponível hoje" is made of: bank, savings and cash, each summed. */
export function composition(finance: Finance, today: string): [string, number][] {
  return COMPOSITION.map(([kind, label]): [string, number] | null => {
    const list = finance.accounts.filter((a) => !a.archived && a.kind === kind);
    return list.length ? [label, list.reduce((sum, a) => sum + balance(finance, a, today), 0)] : null;
  }).filter((x): x is [string, number] => !!x);
}
