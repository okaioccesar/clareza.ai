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
  loanStatus,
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
import { joey, pageHeading } from '../components/common.ts';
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
      <strong>${account.name}</strong><small>${KIND_LABEL[account.kind]}${account.primary ? ' · principal' : ''}</small>
    </button>
    ${body}
  </article>`;
}

function transactionRow(t: Transaction, accounts: Map<string, Account>): Raw {
  const account = accounts.get(t.accountId);
  const to = accounts.get(t.toAccountId);
  const sign = t.kind === 'income' ? '+' : t.kind === 'expense' ? '−' : '';
  const cat = t.kind === 'transfer' ? null : category(store.data.finance, t.category);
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
    <span class="tx-icon" style="--cat:${item.color.startsWith('#') ? item.color : `var(--${item.color})`}"
      >${icon(DUE_ICON[item.icon])}</span
    >
    <button
      type="button"
      class="due-main"
      data-action="${item.billId ? 'finance-edit-bill' : 'finance-edit-account'}"
      data-id="${item.billId || item.accountId}"
    >
      <strong>${item.title}</strong><small><span class="due-when">${when}</span> · ${item.label}</small>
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

function billsPanel(finance: Finance, today: string): Raw {
  const open = finance.bills.filter((b) => b.kind === 'bill' && billOpen(finance, b));
  const dated = open.filter((b) => b.dueDate).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const undated = open.filter((b) => !b.dueDate);
  const debts = finance.bills.filter((b) => b.kind === 'debt' && !b.archived);
  const dues = monthDues(finance, today.slice(0, 7), today);
  return html`<section class="panel">
    <div class="section-heading">
      <div>
        <h2>Contas a pagar e dívidas</h2>
        <p class="small muted">Aluguel, luz, cartão, empréstimos…</p>
      </div>
      <span class="heading-actions">
        <button type="button" class="button ghost" data-action="finance-new-bill" data-kind="bill">
          ${icon('plus')}Conta
        </button>
        <button type="button" class="button ghost" data-action="finance-new-bill" data-kind="debt">
          ${icon('plus')}Dívida
        </button>
      </span>
    </div>
    ${
      open.length || debts.length
        ? html`<dl class="dues-summary">
            <div>
              <dt>Vencimentos do mês</dt>
              <dd>${money(dues.bills)}</dd>
            </div>
            <div>
              <dt>Parcelas do mês</dt>
              <dd>${money(dues.installments)}</dd>
            </div>
            <div>
              <dt>Total em dívidas</dt>
              <dd>${money(dues.debtTotal)}</dd>
            </div>
          </dl>`
        : ''
    }
    ${
      dated.length
        ? html`<ul class="bills">
            ${dated.map((b) => billRow(finance, b, today))}
          </ul>`
        : !undated.length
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

function budgetPanel(finance: Finance, month: string): Raw {
  const lines = budgetStatus(finance, month);
  return html`<section class="panel">
    <div class="section-heading">
      <div>
        <h2>Orçamento</h2>
        <p class="small muted">${monthLabel(month)}</p>
      </div>
      <button type="button" class="button ghost" data-action="finance-budget">
        ${lines.length ? 'Ajustar' : 'Definir'}
      </button>
    </div>
    ${
      lines.length
        ? html`<ul class="budget-list">
            ${lines.map(
              (line) =>
                html`<li>
                  <span class="progress-label"
                    ><span><i style="background:${line.category.color}"></i>${line.category.label}</span
                    ><span class="${line.percent > 100 ? 'trend down' : ''}"
                      >${money(line.spent)} de ${money(line.budget)}</span
                    ></span
                  >
                  <span
                    class="progress ${line.percent > 100 ? 'danger' : line.percent >= 80 ? 'warning' : 'good'}"
                    aria-hidden="true"
                    ><i style="width:${Math.min(100, line.percent)}%"></i
                  ></span>
                  <small class="muted"
                    >${
                      line.percent > 100
                        ? `Passou ${money(line.spent - line.budget)}`
                        : `Restam ${money(line.budget - line.spent)}`
                    }</small
                  >
                </li>`,
            )}
          </ul>`
        : html`<p class="small muted">Defina quanto quer gastar por categoria e acompanhe aqui.</p>`
    }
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
  const bills = upcomingBills(finance, today, 30);
  const filter = ui.financeAccount && byId.has(ui.financeAccount) ? ui.financeAccount : '';
  const transactions = finance.transactions
    .filter((t) => t.date.startsWith(month) && (!filter || t.accountId === filter || t.toAccountId === filter))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const days = [...new Set(transactions.map((t) => t.date))];

  // One short line and no buttons on top: the numbers come first. Secondary actions live by the accounts.
  const heading = pageHeading('Dinheiro', 'Seu dinheiro, sem mistério.', 'Lançado por você, sem conectar o banco.');
  const accountActions = html`<div class="finance-more-actions">
    <button type="button" class="button secondary" data-action="finance-new-account">${icon('plus')}Nova conta</button
    ><button type="button" class="button ghost" data-action="finance-categories">${icon('tag')}Categorias</button>
  </div>`;

  if (!accounts.length && !finance.bills.length)
    return html`${heading}
      <div class="onboarding finance-start">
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

  const slices = summary.byCategory.slice(0, 7).map(({ category: id, amount }) => {
    const c = category(finance, id);
    return { label: c.label, value: amount, color: c.color };
  });

  return html`${heading}
    <section class="finance-hero" aria-label="Disponível hoje">
      <span class="finance-hero-label">${icon('wallet')}Disponível hoje</span>
      <strong class="finance-hero-value money ${totals.available < 0 ? 'negative' : ''}"
        >${money(totals.available)}</strong
      >
      <span class="small muted">em contas e dinheiro</span>
      <button type="button" class="button primary" data-action="finance-new-tx" ${accounts.length ? '' : 'disabled'}>
        ${icon('plus')}Novo lançamento
      </button>
    </section>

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

    <div class="kpis finance-kpis">
      ${kpi('arrowDown', 'Entrou no mês', money(summary.income), 'receitas')}
      ${kpi('arrowUp', 'Saiu no mês', money(summary.expenses), html`<span class="trend ${summary.net >= 0 ? 'up' : 'down'}">${summary.net >= 0 ? 'sobrou ' : 'faltou '}${money(Math.abs(summary.net))}</span>`)}
      ${kpi('chart', 'Patrimônio', money(totals.netWorth), `cartões ${money(totals.cardDebt)} · financiamentos ${money(totals.loanDebt)}`)}
    </div>

    <div class="section-heading">
      <h2>Contas, cartões e financiamentos</h2>
      ${filter ? html`<button type="button" class="text-button" data-action="finance-filter" data-id="">Mostrar todas</button>` : ''}
    </div>
    <div class="grid accounts-grid">${accounts.map((a) => accountTile(a, today))}</div>
    ${accountActions}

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
            : html`<div class="empty tx-empty">
                ${joey('em-pe')}
                <h3>Nenhum lançamento neste mês.</h3>
                <p>Use Lançar para registrar um gasto ou uma receita; pagar uma conta também lança aqui.</p>
              </div>`
        }
        ${
          !filter && (summary.spent || summary.moved)
            ? html`<p class="small muted month-audit">
                Saiu no mês = gastos
                ${money(summary.spent)}${summary.refunds ? ` − estornos no cartão ${money(summary.refunds)}` : ''} =
                <strong>${money(summary.expenses)}</strong>.${
                  summary.moved
                    ? ` Transferências e pagamentos de fatura (${money(summary.moved)}) não entram: o gasto do cartão já foi contado na compra.`
                    : ''
                }
              </p>`
            : ''
        }
      </section>

      <aside class="column-side">
        ${billsPanel(finance, today)} ${budgetPanel(finance, month)}
        ${
          bills.length
            ? html`<section class="panel">
                <div class="section-heading">
                  <div>
                    <h2>Próximos 30 dias</h2>
                    <p class="small muted">Tudo que vence, inclusive atrasado</p>
                  </div>
                </div>
                <ul class="bills">
                  ${bills.map((b) => dueRow(b, today))}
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
