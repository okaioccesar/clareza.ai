/** "Finanças": accounts, cards, loans and the month's money in and out. */
import { dateKey } from '../../core/dates.ts';
import {
  addMonths,
  ASSET_KINDS,
  balance,
  cardStatus,
  category,
  dailySpending,
  loanStatus,
  money,
  monthSummary,
  overview,
  upcomingBills,
  type Account,
  type AccountKind,
  type Transaction,
} from '../../core/finance.ts';
import { html, type Raw } from '../dom.ts';
import { icon, type IconName } from '../icons.ts';
import { store } from '../store.ts';
import { ui } from '../ui.ts';
import { dateLabel, shortDate } from '../format.ts';
import { pageHeading } from '../components/common.ts';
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

function kpi(symbol: IconName, label: string, value: string, detail: Raw | string, tone = ''): Raw {
  return html`<section class="kpi ${tone}">
    <span class="kpi-icon">${icon(symbol)}</span>
    <span class="kpi-label">${label}</span>
    <strong class="kpi-value money">${value}</strong>
    <span class="kpi-detail">${detail}</span>
  </section>`;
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
      <span class="progress-label"
        ><span>Usado ${money(status.used)}</span><span>de ${money(account.limit)}</span></span
      >
      <span
        class="progress ${status.usedPercent >= 90 ? 'danger' : status.usedPercent >= 70 ? 'warning' : ''}"
        aria-hidden="true"
        ><i style="width:${status.usedPercent}%"></i
      ></span>
      <span class="tile-text">Disponível: <strong>${money(status.available)}</strong></span>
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
      <strong>${account.name}</strong><small>${KIND_LABEL[account.kind]}</small>
    </button>
    ${body}
  </article>`;
}

function transactionRow(t: Transaction, accounts: Map<string, Account>): Raw {
  const account = accounts.get(t.accountId);
  const to = accounts.get(t.toAccountId);
  const sign = t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : '';
  const cat = t.kind === 'transfer' ? null : category(t.category);
  const title =
    t.description || (t.kind === 'transfer' ? `${account?.name ?? ''} → ${to?.name ?? ''}` : (cat?.label ?? ''));
  return html`<button type="button" class="tx-row" data-action="finance-edit-tx" data-id="${t.id}">
    <span class="tx-icon ${t.kind}" style="${cat ? `--cat:${cat.color}` : ''}"
      >${icon(t.kind === 'transfer' ? 'transfer' : t.kind === 'income' ? 'arrowDown' : 'arrowUp')}</span
    >
    <span class="tx-main">
      <strong
        >${title}${t.installments > 1 ? html` <span class="tx-installment">${t.installment}/${t.installments}</span>` : ''}</strong
      >
      <small
        >${t.kind === 'transfer' ? `${account?.name ?? ''} → ${to?.name ?? ''}` : `${cat?.label ?? ''} · ${account?.name ?? ''}`}</small
      >
    </span>
    <span class="tx-amount ${t.kind}">${sign}${money(t.amount)}</span>
  </button>`;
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
  const bills = upcomingBills(finance, today, 30);
  const filter = ui.financeAccount && byId.has(ui.financeAccount) ? ui.financeAccount : '';
  const transactions = finance.transactions
    .filter((t) => t.date.startsWith(month) && (!filter || t.accountId === filter || t.toAccountId === filter))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const days = [...new Set(transactions.map((t) => t.date))];

  const heading = pageHeading(
    'Finanças',
    'Seu dinheiro, sem mistério.',
    'Contas, cartões e financiamentos em um só lugar. Tudo lançado por você, nada conectado ao banco.',
    html`<button type="button" class="button secondary" data-action="finance-new-account">
        ${icon('plus')}Nova conta</button
      ><button type="button" class="button primary" data-action="finance-new-tx" ${accounts.length ? '' : 'disabled'}>
        ${icon('plus')}Novo lançamento
      </button>`,
  );

  if (!accounts.length)
    return html`${heading}
      <div class="onboarding finance-start">
        <span class="empty-icon">${icon('wallet')}</span>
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
      </div>`;

  const slices = summary.byCategory.slice(0, 7).map(({ category: id, amount }) => {
    const c = category(id);
    return { label: c.label, value: amount, color: c.color };
  });

  return html`${heading}
    <div class="month-switch">
      <button type="button" class="icon-button" data-action="finance-month" data-step="-1" aria-label="Mês anterior">
        ${icon('left')}
      </button>
      <strong>${monthLabel(month)}</strong>
      <button type="button" class="icon-button" data-action="finance-month" data-step="1" aria-label="Próximo mês">
        ${icon('chevron')}
      </button>
      ${ui.financeMonth ? html`<button type="button" class="button ghost" data-action="finance-month" data-step="0">Mês atual</button>` : ''}
    </div>

    <div class="kpis">
      ${kpi('wallet', 'Disponível', money(totals.available), 'em contas e dinheiro, hoje', 'brand')}
      ${kpi('arrowDown', 'Entrou no mês', money(summary.income), 'receitas')}
      ${kpi('arrowUp', 'Saiu no mês', money(summary.expenses), html`<span class="trend ${summary.net >= 0 ? 'up' : 'down'}">${summary.net >= 0 ? 'sobrou ' : 'faltou '}${money(Math.abs(summary.net))}</span>`)}
      ${kpi('chart', 'Patrimônio', money(totals.netWorth), `cartões ${money(totals.cardDebt)} · financiamentos ${money(totals.loanDebt)}`)}
    </div>

    <div class="section-heading">
      <h2>Contas, cartões e financiamentos</h2>
      ${filter ? html`<button type="button" class="text-button" data-action="finance-filter" data-id="">Mostrar todas</button>` : ''}
    </div>
    <div class="grid accounts-grid">${accounts.map((a) => accountTile(a, today))}</div>

    <div class="columns finance-columns">
      <section class="panel">
        <div class="section-heading">
          <div>
            <h2>Lançamentos</h2>
            <p class="small muted">
              ${filter ? `Só ${byId.get(filter)!.name} · ` : ''}${transactions.length} em
              ${monthLabel(month).toLowerCase()}
            </p>
          </div>
          <button type="button" class="button ghost" data-action="finance-new-tx">${icon('plus')}Lançar</button>
        </div>
        ${
          days.length
            ? days.map(
                (date) =>
                  html`<div class="tx-day">
                    <h3>${dateLabel(date)}</h3>
                    ${transactions.filter((t) => t.date === date).map((t) => transactionRow(t, byId))}
                  </div>`,
              )
            : html`<p class="muted chart-empty">Nenhum lançamento neste mês.</p>`
        }
      </section>

      <aside class="column-side">
        ${
          bills.length
            ? html`<section class="panel">
                <div class="section-heading"><h2>Próximos vencimentos</h2></div>
                <ul class="bills">
                  ${bills.map(
                    (b) =>
                      html`<li>
                        <span class="tile-icon ${b.account.color}">${icon(KIND_ICON[b.account.kind])}</span>
                        <span><strong>${b.account.name}</strong><small>${b.label} · ${dateLabel(b.due)}</small></span>
                        <strong class="money">${money(b.amount)}</strong>
                      </li>`,
                  )}
                </ul>
              </section>`
            : ''
        }
        <section class="panel">
          <div class="section-heading">
            <div>
              <h2>Gastos por categoria</h2>
              <p class="small muted">${monthLabel(month)}</p>
            </div>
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
      </aside>
    </div>

    <section class="panel chart-panel">
      <div class="section-heading">
        <div>
          <h2>Gastos por dia</h2>
          <p class="small muted">${monthLabel(month)} · ${money(summary.expenses)}</p>
        </div>
      </div>
      ${barChart(dailySpending(finance, month), today, 'Gastos por dia', window.matchMedia?.('(max-width: 760px)').matches, MONEY_CHART)}
    </section>`;
}
