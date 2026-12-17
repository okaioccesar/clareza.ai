/**
 * Finance forms and actions: accounts (cash, checking, savings, credit card, loan) and
 * transactions (expense, income, transfer — card and loan payments are transfers).
 */
import { moneySign, moneyTone } from '../../core/money-tone.ts';
import {
  ASSET_KINDS,
  ACCOUNT_KINDS,
  cardStatus,
  CATEGORY_COLORS,
  categoriesOf,
  categoryUsage,
  debtStatus,
  FIXED_CATEGORIES,
  loanStatus,
  mainAccount,
  MAX_CENTS,
  money,
  parseMoney,
  advanceBill,
  payBill,
  suggestedPayment,
  removeCategory,
  splitInstallments,
  type Account,
  type AccountKind,
  type Bill,
  type BillKind,
  type Category,
  type Finance,
  type Transaction,
  type TransactionKind,
} from '../../core/finance.ts';
import { COLORS, type Color } from '../../core/model.ts';
import { dateKey, fromKey, isDateKey } from '../../core/dates.ts';
import { blankTask, newId } from '../../core/workspace.ts';
import { $, html, maybe, type Raw } from '../dom.ts';
import { hydrateIcons, icon } from '../icons.ts';
import { store } from '../store.ts';
import { ui } from '../ui.ts';
import { COLOR_LABEL } from '../format.ts';
import { CATEGORY_PALETTE, NEUTRAL, paletteHex } from '../../core/palette.ts';
import { commit } from '../render.ts';
import { KIND_ICON, KIND_LABEL } from '../views/finance.ts';

type Editing = { type: 'account' | 'tx' | 'bill' | 'pay' | 'budget' | 'categories'; id: string };

let editing: Editing | null = null;

const dialog = () => $<HTMLDialogElement>('#money-dialog');
const form = () => $<HTMLFormElement>('#money-form');
const field = <T extends HTMLElement = HTMLInputElement>(name: string) => form().elements.namedItem(name) as T | null;
const value = (name: string) => (field<HTMLInputElement>(name)?.value ?? '').trim();
const finance = () => store.data.finance;
const accountById = (id: string) => finance().accounts.find((a) => a.id === id);

/** Shows cents as "1234,56" for editing. */
const centsToInput = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '');

/** `tone` (Pedido 046): the launch form shows "− R$" in red for a gasto and "+ R$" in green for a receita. */
function moneyField(
  name: string,
  label: string,
  cents: number,
  hint = '',
  allowNegative = false,
  tone: 'income' | 'expense' | 'transfer' | '' = '',
): Raw {
  const sign = tone ? moneySign(tone) : '';
  return html`<label class="field"
    >${label}${hint ? html` <span class="optional">${hint}</span>` : ''}
    <span class="money-input ${tone ? moneyTone(tone) : ''}"
      ><span aria-hidden="true" class="money-prefix">${sign ? sign + ' ' : ''}R$</span
      ><input
        class="input"
        name="${name}"
        inputmode="decimal"
        autocomplete="off"
        placeholder="0,00"
        value="${centsToInput(cents)}"
        data-negative="${allowNegative}"
    /></span>
  </label>`;
}

function open(title: string, eyebrow: string, body: Raw, canDelete: boolean, deleteLabel = 'Excluir') {
  $('#money-kind').textContent = eyebrow;
  $('#money-title').textContent = title;
  $('#money-message').textContent = '';
  const remove = $<HTMLButtonElement>('#money-delete');
  remove.hidden = !canDelete;
  remove.textContent = deleteLabel;
  const fields = $('#money-fields');
  fields.innerHTML = body.html;
  hydrateIcons(fields);
  if (!dialog().open) dialog().showModal();
  maybe<HTMLInputElement>('#money-fields input:not([type=radio]):not([type=checkbox]):not([type=hidden])')?.focus();
}

function fail(message: string, name?: string) {
  $('#money-message').textContent = message;
  if (name) field<HTMLInputElement>(name)?.focus();
}

// ——— Accounts ———

function accountFields(account: Account | undefined, kind: AccountKind): Raw {
  const isNew = !account;
  return html` <div class="kind-picker" role="radiogroup" aria-label="Tipo de conta">
      ${ACCOUNT_KINDS.map(
        (k) =>
          html`<label class="kind-option"
            ><input
              type="radio"
              name="kind"
              value="${k}"
              ${k === kind ? 'checked' : ''}
              ${isNew ? '' : 'disabled'}
            /><span>${icon(KIND_ICON[k])}${KIND_LABEL[k]}</span></label
          >`,
      )}
    </div>
    <div class="fields two">
      <label class="field"
        >Nome<input
          class="input"
          name="name"
          maxlength="80"
          required
          value="${account?.name ?? ''}"
          placeholder="${kind === 'credit' ? 'Ex.: Nubank' : kind === 'loan' ? 'Ex.: Financiamento do carro' : kind === 'cash' ? 'Ex.: Carteira' : 'Ex.: Itaú'}"
      /></label>
      <label class="field"
        >Cor<select class="select" name="color">
          ${COLORS.map((c) => html`<option value="${c}" ${(account?.color ?? 'blue') === c ? 'selected' : ''}>${COLOR_LABEL[c]}</option>`)}
        </select></label
      >
    </div>
    ${
      ASSET_KINDS.includes(kind)
        ? moneyField(
            'openingBalance',
            isNew ? 'Saldo atual' : 'Saldo inicial',
            account?.openingBalance ?? 0,
            isNew ? 'quanto tem hoje' : 'quando a conta foi criada',
            true,
          )
        : ''
    }
    ${
      kind === 'credit'
        ? html`${moneyField('limit', 'Limite total', account?.limit ?? 0)}
            <div class="fields two">
              <label class="field"
                >Dia de fechamento<input
                  class="input"
                  name="closingDay"
                  type="number"
                  min="1"
                  max="31"
                  required
                  value="${account?.closingDay ?? ''}"
                  placeholder="Ex.: 5"
              /></label>
              <label class="field"
                >Dia de vencimento<input
                  class="input"
                  name="dueDay"
                  type="number"
                  min="1"
                  max="31"
                  required
                  value="${account?.dueDay ?? ''}"
                  placeholder="Ex.: 12"
              /></label>
            </div>`
        : ''
    }
    ${
      kind === 'loan'
        ? html`${moneyField('installmentAmount', 'Valor da parcela', account?.installmentAmount ?? 0)}
            <div class="fields two">
              <label class="field"
                >Total de parcelas<input
                  class="input"
                  name="installments"
                  type="number"
                  min="1"
                  max="600"
                  required
                  value="${account?.installments ?? ''}"
                  placeholder="Ex.: 48"
              /></label>
              <label class="field"
                >Já pagas<input
                  class="input"
                  name="paidBefore"
                  type="number"
                  min="0"
                  max="600"
                  value="${account?.paidBefore ?? 0}"
              /></label>
            </div>
            <label class="field"
              >Vencimento da próxima parcela<input
                class="input"
                name="firstDueDate"
                type="date"
                required
                value="${account?.firstDueDate ?? ''}"
            /></label>`
        : ''
    }
    ${
      ASSET_KINDS.includes(kind)
        ? html`<label class="check-label"
            ><input class="check small" type="checkbox" name="primary" ${account?.primary ? 'checked' : ''} />Conta
            principal <span class="optional">o saldo dela aparece na tela Hoje</span></label
          >`
        : ''
    }
    ${
      isNew && (kind === 'credit' || kind === 'loan')
        ? html`<label class="check-label"
            ><input class="check small" type="checkbox" name="reminder" checked />Criar lembrete mensal do vencimento
            nas tarefas</label
          >`
        : ''
    }`;
}

export function openAccountForm(account?: Account, kind: AccountKind = account?.kind ?? 'checking') {
  editing = { type: 'account', id: account?.id ?? '' };
  const used = account
    ? finance().transactions.filter((t) => t.accountId === account.id || t.toAccountId === account.id).length
    : 0;
  open(
    account ? `Editar ${account.name}` : 'Nova conta',
    'Finanças',
    accountFields(account, kind),
    !!account,
    used ? `Excluir conta e ${used} lançamento${used === 1 ? '' : 's'}` : 'Excluir conta',
  );
}

function readDay(name: string, label: string): number | null {
  const n = Number(value(name));
  if (!Number.isInteger(n) || n < 1 || n > 31) {
    fail(`${label}: use um dia entre 1 e 31.`, name);
    return null;
  }
  return n;
}

function readMoney(name: string, label: string, { required = true, allowNegative = false } = {}): number | null {
  const raw = value(name);
  if (!raw && !required) return 0;
  const cents = parseMoney(raw);
  if (
    !Number.isFinite(cents) ||
    (!allowNegative && cents < 0) ||
    (required && cents === 0 && !allowNegative) ||
    Math.abs(cents) > MAX_CENTS
  ) {
    fail(`${label}: escreva um valor como 150 ou 1.234,56.`, name);
    return null;
  }
  return cents;
}

function saveAccount() {
  const existing = editing?.type === 'account' ? accountById(editing.id) : undefined;
  const kind =
    (existing?.kind ?? (form().querySelector<HTMLInputElement>('[name="kind"]:checked')?.value as AccountKind)) ||
    'checking';
  const name = value('name');
  if (!name) return fail('Dê um nome para a conta.', 'name');
  const account: Account = existing ?? {
    id: newId(),
    name,
    kind,
    color: 'blue',
    openingBalance: 0,
    limit: 0,
    closingDay: 1,
    dueDay: 10,
    installmentAmount: 0,
    installments: 1,
    paidBefore: 0,
    firstDueDate: '',
    archived: false,
    primary: false,
  };
  const changes: Partial<Account> = { name: name.slice(0, 80), color: (value('color') as Color) || 'blue' };
  if (ASSET_KINDS.includes(kind)) {
    const opening = readMoney('openingBalance', 'Saldo', { required: false, allowNegative: true });
    if (opening === null) return;
    changes.openingBalance = opening;
    changes.primary = !!field<HTMLInputElement>('primary')?.checked;
    if (changes.primary) for (const other of finance().accounts) other.primary = false;
  } else if (kind === 'credit') {
    const limit = readMoney('limit', 'Limite');
    const closingDay = limit === null ? null : readDay('closingDay', 'Fechamento');
    const dueDay = closingDay === null ? null : readDay('dueDay', 'Vencimento');
    if (limit === null || closingDay === null || dueDay === null) return;
    Object.assign(changes, { limit, closingDay, dueDay });
  } else {
    const installmentAmount = readMoney('installmentAmount', 'Valor da parcela');
    if (installmentAmount === null) return;
    const installments = Number(value('installments'));
    const paidBefore = Number(value('paidBefore') || 0);
    const firstDueDate = value('firstDueDate');
    if (!Number.isInteger(installments) || installments < 1 || installments > 600)
      return fail('Total de parcelas: entre 1 e 600.', 'installments');
    if (!Number.isInteger(paidBefore) || paidBefore < 0 || paidBefore > installments)
      return fail('Parcelas já pagas: entre 0 e o total.', 'paidBefore');
    if (!isDateKey(firstDueDate)) return fail('Escolha o vencimento da próxima parcela.', 'firstDueDate');
    Object.assign(changes, { installmentAmount, installments, paidBefore, firstDueDate });
  }
  Object.assign(account, changes);

  const reminder = !existing && field<HTMLInputElement>('reminder')?.checked;
  let task = null;
  if (!existing) finance().accounts.push(account);
  if (reminder) {
    const due = kind === 'credit' ? cardStatus(finance(), account).open.due : account.firstDueDate;
    task = blankTask({
      title: kind === 'credit' ? `Pagar fatura do ${account.name}` : `Pagar parcela: ${account.name}`,
      date: due,
      priority: 'high',
      repeat: 'monthly',
      repeatDay: Number(due.slice(-2)),
    });
    store.data.tasks.push(task);
  }
  dialog().close();
  commit(existing ? 'Conta atualizada.' : task ? 'Conta criada, com lembrete mensal nas tarefas.' : 'Conta criada.');
}

function deleteAccount(account: Account) {
  const data = finance();
  const index = data.accounts.indexOf(account);
  const removed = data.transactions.filter((t) => t.accountId === account.id || t.toAccountId === account.id);
  data.accounts.splice(index, 1);
  data.transactions = data.transactions.filter((t) => !removed.includes(t));
  if (ui.financeAccount === account.id) ui.financeAccount = '';
  dialog().close();
  commit('Conta excluída.', () => {
    finance().accounts.splice(index, 0, account);
    finance().transactions.push(...removed);
    commit('Conta restaurada.');
  });
}

// ——— Transactions ———

interface TxDefaults {
  kind?: TransactionKind;
  amount?: number;
  description?: string;
  accountId?: string;
  toAccountId?: string;
  category?: string;
  date?: string;
}

const accountsFor = (kind: TransactionKind, role: 'from' | 'to') =>
  finance().accounts.filter(
    (a) =>
      !a.archived && (role === 'to' ? true : kind === 'expense' ? a.kind !== 'loan' : ASSET_KINDS.includes(a.kind)),
  );

function accountOptions(list: Account[], selected: string): Raw {
  return html`${list.map((a) => html`<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${a.name} · ${KIND_LABEL[a.kind]}</option>`)}`;
}

function txFields(tx: Transaction | undefined, d: TxDefaults): Raw {
  const kind = tx?.kind ?? d.kind ?? 'expense';
  const from = accountsFor(kind, 'from');
  const accountId =
    tx?.accountId ??
    d.accountId ??
    (ui.financeAccount && from.some((a) => a.id === ui.financeAccount) ? ui.financeAccount : (from[0]?.id ?? ''));
  const to = accountsFor(kind, 'to').filter((a) => a.id !== accountId);
  const categories = categoriesOf(finance(), kind === 'income' ? 'income' : 'expense');
  const selectedCategory = tx?.category ?? d.category ?? categories[0]!.id;
  const onCard = accountById(accountId)?.kind === 'credit';
  return html` <div class="segmented block tx-kind" role="radiogroup" aria-label="Tipo de lançamento">
      ${(
        [
          ['expense', 'Gasto'],
          ['income', 'Receita'],
          ['transfer', 'Transferência'],
        ] as const
      ).map(
        ([k, label]) =>
          html`<label class="${tx ? 'disabled' : ''}"
            ><input
              type="radio"
              name="txKind"
              value="${k}"
              ${k === kind ? 'checked' : ''}
              ${tx ? 'disabled' : ''}
            /><span>${label}</span></label
          >`,
      )}
    </div>
    ${moneyField('amount', kind === 'expense' && onCard && !tx ? 'Valor total' : 'Valor', tx?.amount ?? d.amount ?? 0, '', false, kind)}
    <label class="field"
      >Descrição <span class="optional">opcional</span
      ><input
        class="input"
        name="description"
        maxlength="120"
        value="${tx?.description ?? d.description ?? ''}"
        placeholder="${kind === 'expense' ? 'Ex.: mercado' : kind === 'income' ? 'Ex.: salário' : 'Ex.: pagamento da fatura'}"
    /></label>
    <div class="fields two">
      <label class="field"
        >${kind === 'transfer' ? 'De' : kind === 'income' ? 'Entrou em' : 'Pago com'}<select
          class="select"
          name="accountId"
        >
          ${accountOptions(from, accountId)}
        </select></label
      >
      ${
        kind === 'transfer'
          ? html`<label class="field"
              >Para<select class="select" name="toAccountId">
                ${accountOptions(to, tx?.toAccountId ?? d.toAccountId ?? to[0]?.id ?? '')}
              </select></label
            >`
          : html`<label class="field"
              >Categoria<select class="select" name="category">
                ${categories.map((c) => html`<option value="${c.id}" ${c.id === selectedCategory ? 'selected' : ''}>${c.label}</option>`)}
              </select></label
            >`
      }
    </div>
    <div class="fields two">
      <label class="field"
        >Data<input class="input" name="date" type="date" value="${tx?.date ?? d.date ?? dateKey()}"
      /></label>
      ${
        kind === 'expense' && onCard && !tx
          ? html`<label class="field"
              >Parcelas<select class="select" name="installments">
                ${Array.from({ length: 24 }, (_, i) => i + 1).map((n) => html`<option value="${n}">${n === 1 ? 'À vista' : `${n}x`}</option>`)}
              </select></label
            >`
          : ''
      }
    </div>
    <p class="small muted" id="money-hint"></p>
    ${tx && tx.installments > 1 ? html`<p class="small muted">Parcela ${tx.installment} de ${tx.installments}. As alterações valem só para esta parcela.</p>` : ''}`;
}

export function openTxForm(tx?: Transaction, defaults: TxDefaults = {}) {
  if (!tx && !finance().accounts.some((a) => !a.archived)) return openAccountForm();
  editing = { type: 'tx', id: tx?.id ?? '' };
  const group = tx?.group ? finance().transactions.filter((t) => t.group === tx.group).length : 0;
  open(
    tx ? 'Editar lançamento' : 'Novo lançamento',
    'Finanças',
    txFields(tx, defaults),
    !!tx,
    group > 1 ? `Excluir compra (${group} parcelas)` : 'Excluir',
  );
  updateHint();
}

/** Re-renders the form for another kind or account, keeping what was typed. */
function rerenderTx() {
  const kind =
    (form().querySelector<HTMLInputElement>('[name="txKind"]:checked')?.value as TransactionKind) || 'expense';
  const defaults: TxDefaults = {
    kind,
    amount: parseMoney(value('amount')) || 0,
    description: value('description'),
    accountId: value('accountId'),
    date: value('date'),
  };
  if (!accountsFor(kind, 'from').some((a) => a.id === defaults.accountId)) delete defaults.accountId;
  const fields = $('#money-fields');
  fields.innerHTML = txFields(undefined, defaults).html;
  hydrateIcons(fields);
  updateHint();
}

function updateHint() {
  const hint = maybe('#money-hint');
  if (!hint) return;
  const amount = parseMoney(value('amount'));
  const count = Number(value('installments') || 1);
  const account = accountById(value('accountId'));
  if (account?.kind === 'credit' && Number.isFinite(amount) && amount > 0) {
    const status = cardStatus(finance(), account);
    const part = count > 1 ? `${count}x de ${money(Math.floor(amount / count))}. ` : '';
    hint.textContent = `${part}Limite disponível: ${money(status.available)}.`;
  } else hint.textContent = '';
}

function saveTx() {
  const data = finance();
  const existing = editing?.type === 'tx' ? data.transactions.find((t) => t.id === editing!.id) : undefined;
  const kind =
    existing?.kind ??
    ((form().querySelector<HTMLInputElement>('[name="txKind"]:checked')?.value as TransactionKind) || 'expense');
  const amount = readMoney('amount', 'Valor');
  if (amount === null) return;
  const date = value('date');
  if (!isDateKey(date)) return fail('Escolha uma data válida.', 'date');
  const accountId = value('accountId');
  if (!accountById(accountId)) return fail('Escolha uma conta.', 'accountId');
  const toAccountId = kind === 'transfer' ? value('toAccountId') : '';
  if (kind === 'transfer' && (!accountById(toAccountId) || toAccountId === accountId))
    return fail('Escolha a conta de destino.', 'toAccountId');
  const fields = {
    amount,
    date,
    accountId,
    toAccountId,
    description: value('description').slice(0, 120),
    category: kind === 'transfer' ? '' : value('category'),
  };

  if (existing) {
    Object.assign(existing, fields);
    dialog().close();
    return commit('Lançamento atualizado.');
  }
  const base = { ...fields, kind, billId: '', createdAt: new Date().toISOString() };
  const count =
    kind === 'expense' && accountById(accountId)?.kind === 'credit' ? Number(value('installments') || 1) : 1;
  const created = splitInstallments(base, count, newId);
  data.transactions.push(...created);
  dialog().close();
  const label = kind === 'expense' ? 'Gasto' : kind === 'income' ? 'Receita' : 'Transferência';
  commit(count > 1 ? `Compra lançada em ${count}x.` : `${label} lançado${kind === 'expense' ? '' : 'a'}.`, () => {
    const ids = new Set(created.map((t) => t.id));
    finance().transactions = finance().transactions.filter((t) => !ids.has(t.id));
    commit('Lançamento desfeito.');
  });
}

function deleteTx(tx: Transaction) {
  const data = finance();
  const before = snapshot();
  const removed = tx.group ? data.transactions.filter((t) => t.group === tx.group) : [tx];
  data.transactions = data.transactions.filter((t) => !removed.includes(t));
  // Removing the payment of a one-off bill or a finished debt opens it again.
  const bill = tx.billId ? data.bills.find((b) => b.id === tx.billId) : undefined;
  if (bill && bill.paidAt) bill.paidAt = '';
  dialog().close();
  commit(removed.length > 1 ? `Compra excluída (${removed.length} parcelas).` : 'Lançamento excluído.', () =>
    restore(before, 'Lançamento restaurado.'),
  );
}

// ——— Snapshots for undo ———

const snapshot = (): Finance => structuredClone(finance());
function restore(before: Finance, message: string) {
  store.data.finance = before;
  commit(message);
}

// ——— Bills and debts ———

const today = () => dateKey();
const billById = (id: string) => finance().bills.find((b) => b.id === id);
const payableAccounts = () => finance().accounts.filter((a) => !a.archived && a.kind !== 'loan');

function categoryOptions(kind: Category['kind'], selected: string): Raw {
  return html`${categoriesOf(finance(), kind).map(
    (c) => html`<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.label}</option>`,
  )}`;
}

function billFields(bill: Bill | undefined, kind: BillKind): Raw {
  const debt = kind === 'debt';
  const monthlyChecked = bill ? bill.monthly : true;
  return html`<div class="segmented block" role="radiogroup" aria-label="Tipo">
      ${(
        [
          ['bill', 'Conta a pagar'],
          ['debt', 'Dívida'],
        ] as const
      ).map(
        ([k, label]) =>
          html`<label class="${bill ? 'disabled' : ''}"
            ><input
              type="radio"
              name="billKind"
              value="${k}"
              ${k === kind ? 'checked' : ''}
              ${bill ? 'disabled' : ''}
            /><span>${label}</span></label
          >`,
      )}
    </div>
    <label class="field"
      >Nome<input
        class="input"
        name="title"
        maxlength="120"
        required
        value="${bill?.title ?? ''}"
        placeholder="${debt ? 'Ex.: Empréstimo com o João' : 'Ex.: Aluguel, luz, fatura do cartão'}"
    /></label>
    ${
      debt
        ? html`<div class="fields two">
            ${moneyField('total', 'Valor total da dívida', bill?.total ?? 0)}
            ${moneyField('paidBefore', 'Já pago', bill?.paidBefore ?? 0, 'antes de cadastrar')}
          </div>`
        : ''
    }
    <div class="fields two">
      ${moneyField(
        'amount',
        debt ? 'Parcela por mês' : 'Valor',
        bill?.amount ?? 0,
        debt ? 'opcional' : bill?.variable ? 'aproximado' : '',
      )}
      <label class="field"
        >${debt ? 'Próximo pagamento' : 'Vencimento'} <span class="optional">opcional</span
        ><input class="input" name="dueDate" type="date" value="${bill?.dueDate ?? ''}"
      /></label>
    </div>
    ${
      debt
        ? html`<label class="field"
            >Meta: quitar até <span class="optional">opcional</span
            ><input class="input" name="goalDate" type="date" value="${bill?.goalDate ?? ''}"
          /></label>`
        : html`<label class="check-label"
              ><input class="check small" type="checkbox" name="monthly" ${monthlyChecked ? 'checked' : ''} />Repete
              todo mês</label
            >
            <label class="check-label"
              ><input class="check small" type="checkbox" name="variable" ${bill?.variable ? 'checked' : ''} />O valor
              muda todo mês (ex.: fatura do cartão)</label
            >`
    }
    ${
      bill
        ? ''
        : html`<label class="check-label"
            ><input class="check small" type="checkbox" name="alreadyPaid" />${
              debt ? 'Já paguei a parcela deste mês' : 'Já paguei a deste mês'
            }</label
          >`
    }
    <div class="fields two">
      <label class="field"
        >Categoria<select class="select" name="category">
          ${categoryOptions('expense', bill?.category ?? (debt ? 'debts' : 'bills'))}
        </select></label
      >
      <label class="field"
        >Pagar com<select class="select" name="accountId">
          <option value="">Escolher na hora</option>
          ${accountOptions(payableAccounts(), bill?.accountId ?? '')}
        </select></label
      >
    </div>
    <label class="field"
      >Observação <span class="optional">opcional</span
      ><textarea class="input" name="notes" rows="2" maxlength="500" placeholder="Ex.: combinar valor com o banco">
${bill?.notes ?? ''}</textarea>
    </label>
    <p class="small muted" id="money-hint"></p>`;
}

export function openBillForm(bill?: Bill, kind: BillKind = bill?.kind ?? 'bill') {
  editing = { type: 'bill', id: bill?.id ?? '' };
  open(
    bill ? `Editar ${bill.title}` : kind === 'debt' ? 'Nova dívida' : 'Nova conta a pagar',
    'Finanças',
    billFields(bill, kind),
    !!bill,
  );
  updateBillHint();
}

function updateBillHint() {
  const hint = maybe('#money-hint');
  if (!hint || editing?.type !== 'bill') return;
  const kind = (form().querySelector<HTMLInputElement>('[name="billKind"]:checked')?.value as BillKind) || 'bill';
  if (kind !== 'debt') {
    const date = value('dueDate');
    hint.textContent =
      !date && !field<HTMLInputElement>('alreadyPaid')?.checked
        ? 'Sem vencimento: fica em "Sem data" e não aparece como atrasada.'
        : '';
    return;
  }
  const total = parseMoney(value('total'));
  const before = parseMoney(value('paidBefore'));
  const amount = parseMoney(value('amount'));
  const goal = value('goalDate');
  const existing = editing.id ? billById(editing.id) : undefined;
  const paidHere = existing ? debtStatus(finance(), existing).paid - existing.paidBefore : 0;
  const paid = (Number.isFinite(before) ? before : 0) + paidHere;
  const left = Number.isFinite(total) ? Math.max(0, total - paid) : 0;
  const parts: string[] = [];
  if (Number.isFinite(total) && total) parts.push(`Falta ${money(left)}.`);
  if (left && isDateKey(goal) && goal >= today()) {
    const [g, t] = [fromKey(goal), fromKey(today())];
    const months = (g.getFullYear() - t.getFullYear()) * 12 + g.getMonth() - t.getMonth() + 1;
    parts.push(`Para quitar até a meta: ${money(Math.ceil(left / Math.max(1, months)))} por mês.`);
  }
  if (left && Number.isFinite(amount) && amount > 0) {
    const count = Math.ceil(left / amount);
    parts.push(
      `Pagando ${money(amount)} por mês, ${count === 1 ? 'falta 1 pagamento' : `faltam ${count} pagamentos`}.`,
    );
  }
  hint.textContent = parts.join(' ');
}

function saveBill() {
  const existing = editing?.id ? billById(editing.id) : undefined;
  const kind =
    existing?.kind ??
    ((form().querySelector<HTMLInputElement>('[name="billKind"]:checked')?.value as BillKind) || 'bill');
  const title = value('title');
  if (!title) return fail('Dê um nome.', 'title');
  const total = kind === 'debt' ? readMoney('total', 'Total da dívida') : 0;
  if (total === null) return;
  const paidBefore = kind === 'debt' ? readMoney('paidBefore', 'Já pago', { required: false }) : 0;
  if (paidBefore === null) return;
  if (kind === 'debt' && paidBefore > total)
    return fail('O valor já pago é maior que o total da dívida.', 'paidBefore');
  const variable = kind === 'bill' && !!field<HTMLInputElement>('variable')?.checked;
  const amount = readMoney('amount', kind === 'debt' ? 'Parcela' : 'Valor', {
    required: kind !== 'debt' && !variable,
  });
  if (amount === null) return;
  const dueDate = value('dueDate');
  if (dueDate && !isDateKey(dueDate)) return fail('Escolha uma data válida ou deixe sem prazo.', 'dueDate');
  const goalDate = kind === 'debt' ? value('goalDate') : '';
  if (goalDate && !isDateKey(goalDate)) return fail('Escolha uma data válida para a meta.', 'goalDate');
  const fields = {
    title: title.slice(0, 120),
    amount,
    dueDate,
    dueDay: dueDate ? fromKey(dueDate).getDate() : 1,
    monthly: kind === 'debt' ? true : !!field<HTMLInputElement>('monthly')?.checked,
    variable,
    category: value('category') || 'other',
    accountId: value('accountId'),
    total: total ?? 0,
    paidBefore: paidBefore ?? 0,
    goalDate,
    notes: (field<HTMLTextAreaElement>('notes')?.value ?? '').trim().slice(0, 500),
  };
  const before = snapshot();
  let message = existing ? 'Atualizado.' : kind === 'debt' ? 'Dívida adicionada.' : 'Conta a pagar adicionada.';
  if (existing) {
    Object.assign(existing, fields);
    if (
      existing.paidAt &&
      (kind !== 'debt' || debtStatus(finance(), existing).remaining > 0) &&
      existing.dueDate >= today()
    )
      existing.paidAt = '';
  } else {
    const bill: Bill = {
      id: newId(),
      kind,
      ...fields,
      paidAt: '',
      archived: false,
      createdAt: new Date().toISOString(),
    };
    finance().bills.push(bill);
    // Paid outside the app this month: move on without recording money again.
    if (field<HTMLInputElement>('alreadyPaid')?.checked) {
      advanceBill(finance(), bill, today());
      message += bill.paidAt
        ? ' Marcada como paga.'
        : bill.dueDate
          ? ` Próximo vencimento: ${fromKey(bill.dueDate).toLocaleDateString('pt-BR')}.`
          : '';
    }
  }
  dialog().close();
  commit(message, () => restore(before, 'Desfeito.'));
}

function deleteBill(bill: Bill) {
  const before = snapshot();
  finance().bills = finance().bills.filter((b) => b !== bill);
  // Payments already made stay as expenses.
  for (const t of finance().transactions) if (t.billId === bill.id) t.billId = '';
  dialog().close();
  commit('Excluído. Os pagamentos já feitos continuam nos lançamentos.', () => restore(before, 'Restaurado.'));
}

export function openPayForm(bill: Bill) {
  editing = { type: 'pay', id: bill.id };
  const debt = bill.kind === 'debt' && bill.total ? debtStatus(finance(), bill) : null;
  const amount = suggestedPayment(finance(), bill);
  const accounts = payableAccounts();
  const from = bill.accountId || mainAccount(finance())?.id || accounts[0]?.id || '';
  if (!accounts.length) return openAccountForm(undefined, 'checking');
  open(
    `Pagar ${bill.title}`,
    bill.kind === 'debt' ? 'Dívida' : 'Conta a pagar',
    html`${moneyField('amount', bill.variable ? 'Valor deste mês' : 'Valor pago', amount)}
      <div class="fields two">
        <label class="field"
          >Pago com<select class="select" name="accountId">
            ${accountOptions(accounts, from)}
          </select></label
        >
        <label class="field">Data<input class="input" name="date" type="date" value="${today()}" /></label>
      </div>
      <label class="check-label"
        ><input class="check small" type="checkbox" name="markOnly" />Só marcar como paga (já lancei ou paguei fora do
        app)</label
      >
      <p class="small muted">
        ${
          debt
            ? `Total ${money(bill.total)} · já pago ${money(debt.paid)} · falta ${money(debt.remaining)}.`
            : bill.monthly && bill.dueDate
              ? 'Depois de pago, o vencimento passa para o mês seguinte.'
              : 'Depois de pago, sai da lista de contas a pagar.'
        }
      </p>`,
    false,
  );
}

function savePayment() {
  const bill = editing ? billById(editing.id) : undefined;
  if (!bill) return;
  const before = snapshot();
  const markOnly = !!field<HTMLInputElement>('markOnly')?.checked;
  const date = value('date');
  if (!isDateKey(date)) return fail('Escolha uma data válida.', 'date');
  if (markOnly) advanceBill(finance(), bill, date);
  else {
    const amount = readMoney('amount', 'Valor');
    if (amount === null) return;
    const accountId = value('accountId');
    if (!accountById(accountId)) return fail('Escolha a conta usada.', 'accountId');
    payBill(finance(), bill, { amount, date, accountId }, newId);
  }
  dialog().close();
  const done = bill.paidAt
    ? bill.kind === 'debt'
      ? 'Dívida quitada! 🎉'
      : 'Conta paga.'
    : bill.dueDate
      ? `${markOnly ? 'Marcada como paga' : 'Pago'}. Próximo vencimento: ${fromKey(bill.dueDate).toLocaleDateString('pt-BR')}.`
      : markOnly
        ? 'Marcada como paga.'
        : 'Pagamento lançado.';
  commit(done, () => restore(before, 'Pagamento desfeito.'));
}

// ——— Budgets ———

export function openBudgetForm() {
  editing = { type: 'budget', id: '' };
  const budgets = finance().budgets;
  open(
    'Orçamento do mês',
    'Finanças',
    html`<p class="small muted">Quanto você quer gastar por mês em cada categoria. Deixe em branco para não limitar.</p>
      <div class="budget-fields">
        ${categoriesOf(finance(), 'expense').map(
          (c) =>
            html`<label class="budget-field"
              ><span><i data-cat style="--cat-hex:${paletteHex(c.color)}"></i>${c.label}</span
              ><span class="money-input"
                ><span aria-hidden="true">R$</span
                ><input
                  class="input"
                  name="budget-${c.id}"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="—"
                  value="${centsToInput(budgets[c.id] ?? 0)}" /></span
            ></label>`,
        )}
      </div>`,
    false,
  );
}

function saveBudget() {
  const budgets: Record<string, number> = {};
  for (const c of categoriesOf(finance(), 'expense')) {
    const raw = value(`budget-${c.id}`);
    if (!raw) continue;
    const cents = parseMoney(raw);
    if (!Number.isFinite(cents) || cents < 0 || cents > MAX_CENTS)
      return fail(`${c.label}: escreva um valor como 300 ou 1.200,00.`, `budget-${c.id}`);
    if (cents) budgets[c.id] = cents;
  }
  const before = snapshot();
  finance().budgets = budgets;
  dialog().close();
  commit('Orçamento salvo.', () => restore(before, 'Orçamento desfeito.'));
}

// ——— Categories ———

function categoryRow(c: Category): Raw {
  const used = categoryUsage(finance(), c.id);
  const fixed = FIXED_CATEGORIES.includes(c.id);
  return html`<div class="category-row">
    <input
      type="color"
      name="color-${c.id}"
      value="${paletteHex(c.color)}"
      list="joey-palette"
      aria-label="Cor de ${c.label}"
    />
    <input class="input" name="label-${c.id}" maxlength="40" value="${c.label}" aria-label="Nome da categoria" />
    ${
      fixed
        ? html`<span class="small muted category-note">fixa</span>`
        : html`<label class="check-label small" title="${used ? `${used} lançamento(s) passam para Outros` : ''}"
            ><input class="check small" type="checkbox" name="remove-${c.id}" />Excluir</label
          >`
    }
  </div>`;
}

export function openCategoriesForm() {
  editing = { type: 'categories', id: '' };
  open(
    'Categorias',
    'Finanças',
    html`<h3 class="form-section">Gastos</h3>
      ${categoriesOf(finance(), 'expense').map(categoryRow)}
      <h3 class="form-section">Receitas</h3>
      ${categoriesOf(finance(), 'income').map(categoryRow)}
      <h3 class="form-section">Nova categoria</h3>
      <div class="category-row">
        <input
          type="color"
          name="new-color"
          list="joey-palette"
          value="${CATEGORY_COLORS[finance().categories.length % CATEGORY_COLORS.length]}"
          aria-label="Cor"
        />
        <input
          class="input"
          name="new-label"
          maxlength="40"
          placeholder="Ex.: Combustível, Pets, Igreja"
          aria-label="Nome"
        />
        <select class="select" name="new-kind" aria-label="Tipo">
          <option value="expense">Gasto</option>
          <option value="income">Receita</option>
        </select>
      </div>
      <datalist id="joey-palette">${CATEGORY_PALETTE.map((hex) => html`<option value="${hex}"></option>`)}</datalist>
      <p class="small muted">
        As cores seguem a paleta do Joey. Ao excluir, os lançamentos, contas e orçamento da categoria passam para
        "Outros".
      </p>`,
    false,
  );
  maybe<HTMLInputElement>('[name="new-label"]')?.focus();
}

function saveCategories() {
  const data = finance();
  const before = snapshot();
  for (const c of [...data.categories]) {
    const label = value(`label-${c.id}`);
    if (!label) return fail('Toda categoria precisa de um nome.', `label-${c.id}`);
    c.label = label.slice(0, 40);
    // Only a color the person changed is saved (snapped to the palette); an old one stays as it was.
    const picked = value(`color-${c.id}`);
    if (picked && picked !== paletteHex(c.color)) c.color = paletteHex(picked);
    if (field<HTMLInputElement>(`remove-${c.id}`)?.checked) removeCategory(data, c.id);
  }
  const label = value('new-label');
  if (label) {
    if (data.categories.some((c) => c.label.toLowerCase() === label.toLowerCase()))
      return restore(before, 'Já existe uma categoria com esse nome.');
    data.categories.push({
      id: newId(),
      label: label.slice(0, 40),
      color: paletteHex(value('new-color') || NEUTRAL),
      kind: value('new-kind') === 'income' ? 'income' : 'expense',
    });
  }
  dialog().close();
  commit('Categorias salvas.', () => restore(before, 'Categorias restauradas.'));
}

// ——— Shortcuts from the account tiles ———

const firstAsset = () => mainAccount(finance());

function payCard(card: Account) {
  const status = cardStatus(finance(), card);
  const amount = status.closed && status.closed.remaining > 0 ? status.closed.remaining : status.open.total;
  const from = firstAsset();
  if (!from) return openAccountForm(undefined, 'checking');
  openTxForm(undefined, {
    kind: 'transfer',
    amount,
    accountId: from.id,
    toAccountId: card.id,
    description: `Pagamento da fatura ${card.name}`,
  });
}

function payLoan(loan: Account) {
  const status = loanStatus(finance(), loan);
  const from = firstAsset();
  if (!from) return openAccountForm(undefined, 'checking');
  openTxForm(undefined, {
    kind: 'transfer',
    amount: loan.installmentAmount,
    accountId: from.id,
    toAccountId: loan.id,
    description: `Parcela ${status.paid + 1} de ${loan.installments} · ${loan.name}`,
    date: dateKey(),
  });
}

export function setupFinance() {
  form().addEventListener('submit', (event) => {
    event.preventDefault();
    const type = editing?.type;
    if (type === 'account') saveAccount();
    else if (type === 'tx') saveTx();
    else if (type === 'bill') saveBill();
    else if (type === 'pay') savePayment();
    else if (type === 'budget') saveBudget();
    else if (type === 'categories') saveCategories();
  });
  $('#money-delete').addEventListener('click', () => {
    if (editing?.type === 'account') {
      const account = accountById(editing.id);
      if (account) deleteAccount(account);
    } else if (editing?.type === 'tx') {
      const tx = finance().transactions.find((t) => t.id === editing!.id);
      if (tx) deleteTx(tx);
    } else if (editing?.type === 'bill') {
      const bill = billById(editing.id);
      if (bill) deleteBill(bill);
    }
  });
  form().addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (editing?.type === 'account' && target.name === 'kind') {
      openAccountForm(undefined, target.value as AccountKind);
      form().querySelector<HTMLInputElement>(`[name="kind"][value="${target.value}"]`)?.focus();
    }
    if (editing?.type === 'tx' && !editing.id && (target.name === 'txKind' || target.name === 'accountId'))
      rerenderTx();
    if (editing?.type === 'bill' && !editing.id && target.name === 'billKind') {
      openBillForm(undefined, target.value as BillKind);
      form().querySelector<HTMLInputElement>(`[name="billKind"][value="${target.value}"]`)?.focus();
    }
    if (target.name === 'installments') updateHint();
    if (editing?.type === 'bill') updateBillHint();
  });
  form().addEventListener('input', (event) => {
    if ((event.target as HTMLInputElement).name === 'amount') updateHint();
    if (editing?.type === 'bill') updateBillHint();
    $('#money-message').textContent = '';
  });

  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-action^="finance-"]');
    if (!button) return;
    const { action, id = '' } = button.dataset;
    if (action === 'finance-new-account')
      openAccountForm(undefined, (button.dataset.kind as AccountKind) || 'checking');
    else if (action === 'finance-edit-account') {
      const account = accountById(id);
      if (account) openAccountForm(account);
    } else if (action === 'finance-new-tx') openTxForm();
    else if (action === 'finance-edit-tx') {
      const tx = finance().transactions.find((t) => t.id === id);
      if (tx) openTxForm(tx);
    } else if (action === 'finance-pay-card') {
      const card = accountById(id);
      if (card) payCard(card);
    } else if (action === 'finance-pay-loan') {
      const loan = accountById(id);
      if (loan) payLoan(loan);
    } else if (action === 'finance-new-bill') openBillForm(undefined, (button.dataset.kind as BillKind) || 'bill');
    else if (action === 'finance-edit-bill') {
      const bill = billById(id);
      if (bill) openBillForm(bill);
    } else if (action === 'finance-pay-bill') {
      const bill = billById(id);
      if (bill) openPayForm(bill);
    } else if (action === 'finance-budget') openBudgetForm();
    else if (action === 'finance-categories') openCategoriesForm();
    else if (action === 'finance-filter') {
      ui.financeAccount = ui.financeAccount === id ? '' : id;
      commit();
    } else if (action === 'finance-month') {
      const step = Number(button.dataset.step);
      ui.financeMonth = step === 0 ? 0 : ui.financeMonth + step;
      commit();
    } else if (action === 'finance-charts') {
      // The <summary> toggles the <details> itself; remember it so a re-render keeps it as the person left it.
      ui.financeCharts = !(button.closest('details') as HTMLDetailsElement | null)?.open;
    }
  });
}
