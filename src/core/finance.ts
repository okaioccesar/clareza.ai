/**
 * Personal finance: accounts (cash, checking, savings, credit cards, loans) and transactions.
 *
 * Amounts are integer cents. Everything is entered by hand; nothing connects to a bank.
 *
 * Credit cards follow the usual Brazilian rules: purchases from the closing day on go to the
 * next invoice, an installment purchase becomes one transaction per month (one per invoice),
 * and the whole purchase reserves the card limit until it is paid.
 */
import { COLORS, type Color } from './model.ts';
import { addDays, dateKey, daysInMonth, fromKey, isDateKey } from './dates.ts';

export const ACCOUNT_KINDS = ['cash', 'checking', 'savings', 'credit', 'loan'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
export const ASSET_KINDS: AccountKind[] = ['cash', 'checking', 'savings'];

export const TRANSACTION_KINDS = ['expense', 'income', 'transfer'] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  color: Color;
  /** Cash, checking, savings: balance when the account was added. */
  openingBalance: number;
  /** Credit card. */
  limit: number;
  closingDay: number;
  dueDay: number;
  /** Loan / financing. */
  installmentAmount: number;
  installments: number;
  /** Installments already paid before the account was added. */
  paidBefore: number;
  /** Due date of the first installment still to pay when the account was added. */
  firstDueDate: string;
  archived: boolean;
  /** The main account: its balance shows on the Today screen. At most one. */
  primary: boolean;
}

export interface Transaction {
  id: string;
  kind: TransactionKind;
  /** Positive amount in cents. */
  amount: number;
  date: string;
  description: string;
  category: string;
  accountId: string;
  /** Transfers (including card and loan payments): the destination account. */
  toAccountId: string;
  /** Installment purchases share a group; `installment` of `installments`. */
  group: string;
  installment: number;
  installments: number;
  /** Payment of a bill or debt (Bill.id), or ''. */
  billId: string;
  createdAt: string;
}

export const BILL_KINDS = ['bill', 'debt'] as const;
export type BillKind = (typeof BILL_KINDS)[number];

/**
 * Something to pay: a bill (rent, power, phone) or a debt being paid off.
 * Paying it records an expense; a monthly bill then moves to the next month.
 */
export interface Bill {
  id: string;
  kind: BillKind;
  title: string;
  /** Amount of each payment, in cents. */
  amount: number;
  /** Next due date (YYYY-MM-DD), or '' when it has no date yet. */
  dueDate: string;
  /** Monthly bills come back every month on `dueDay`. */
  monthly: boolean;
  dueDay: number;
  category: string;
  /** Account usually used to pay it ('' = choose when paying). */
  accountId: string;
  /** Debts: total still owed when added, and the date to be free of it ('' = no goal). */
  total: number;
  goalDate: string;
  /** One-off bills: when it was paid ('' = open). */
  paidAt: string;
  /** The amount changes every month (a card bill): it is asked when paying. */
  variable: boolean;
  /** Debts: how much was already paid before the debt was added here. */
  paidBefore: number;
  notes: string;
  archived: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  label: string;
  color: string;
  kind: 'expense' | 'income';
}

export interface Finance {
  accounts: Account[];
  transactions: Transaction[];
  bills: Bill[];
  categories: Category[];
  /** Monthly budget per expense category id, in cents. */
  budgets: Record<string, number>;
}

const expense = (id: string, label: string, color: string): Category => ({ id, label, color, kind: 'expense' });
const income = (id: string, label: string, color: string): Category => ({ id, label, color, kind: 'income' });

export const EXPENSE_CATEGORIES: Category[] = [
  expense('food', 'Alimentação', '#e0662a'),
  expense('home', 'Moradia', '#6cc800'),
  expense('transport', 'Transporte', '#c9a45c'),
  expense('fuel', 'Combustível', '#b5532d'),
  expense('health', 'Saúde', '#2f9467'),
  expense('education', 'Educação', '#5fc9a0'),
  expense('leisure', 'Lazer', '#f0846a'),
  expense('shopping', 'Compras', '#c08a00'),
  expense('bills', 'Contas e serviços', '#85877e'),
  expense('subscriptions', 'Assinaturas', '#5f7d4a'),
  expense('debts', 'Dívidas', '#c8412b'),
  expense('other', 'Outros', '#9a9c93'),
];
export const INCOME_CATEGORIES: Category[] = [
  income('salary', 'Salário', '#4f8a00'),
  income('extra', 'Renda extra', '#7cb518'),
  income('yield', 'Rendimentos', '#2f9467'),
  income('other-income', 'Outras receitas', '#9a9c93'),
];
export const DEFAULT_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
/** Fallback categories: they always exist and cannot be removed. */
export const FIXED_CATEGORIES = ['other', 'other-income'];
/** Old default colors (blue, teal, pink, slate) and their Joey replacement: saved categories are shown in the new palette. */
export const OLD_CATEGORY_COLORS: Record<string, string> = {
  '#3f6ee8': '#6cc800',
  '#2b7fb8': '#c9a45c',
  '#0e9aa7': '#5fc9a0',
  '#d24f78': '#f0846a',
  '#6b7a8f': '#85877e',
};
export const CATEGORY_COLORS = [
  '#e0662a',
  '#6cc800',
  '#c9a45c',
  '#b5532d',
  '#2f9467',
  '#5fc9a0',
  '#f0846a',
  '#c08a00',
  '#85877e',
  '#5f7d4a',
  '#c8412b',
  '#4f8a00',
  '#7cb518',
  '#9a9c93',
];
const FALLBACK = DEFAULT_CATEGORIES.find((c) => c.id === 'other')!;

/** The category with this id (from the person's list), or "Outros". */
export const category = (finance: Pick<Finance, 'categories'>, id: string): Category =>
  finance.categories.find((c) => c.id === id) ?? DEFAULT_CATEGORIES.find((c) => c.id === id) ?? FALLBACK;
export const categoriesOf = (finance: Pick<Finance, 'categories'>, kind: Category['kind']) =>
  finance.categories.filter((c) => c.kind === kind);

export const MAX_CENTS = 100_000_000_00; // R$ 100 milhões
export const MAX_TRANSACTIONS = 20_000;

// ——— Normalization ———

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const cents = (v: unknown, min = 0) => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= min && n <= MAX_CENTS ? n : min;
};
const day = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : fallback;
};

export const emptyFinance = (): Finance => ({
  accounts: [],
  transactions: [],
  bills: [],
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
  budgets: {},
});

const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

function normalizeCategories(raw: unknown): Category[] {
  // Older workspaces have no list yet: they start with the defaults (Combustível included).
  if (!Array.isArray(raw)) return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const seen = new Set<string>();
  const list = raw
    .filter((c): c is Raw => isObject(c) && typeof c.id === 'string' && !!c.id && typeof c.label === 'string')
    .filter((c) => !seen.has(c.id as string) && !!seen.add(c.id as string))
    .slice(0, 100)
    .map((c) => ({
      id: text(c.id, 80),
      label: text(c.label, 40).trim() || 'Categoria',
      color: COLOR_PATTERN.test(String(c.color))
        ? (OLD_CATEGORY_COLORS[String(c.color).toLowerCase()] ?? String(c.color))
        : '#9a9c93',
      kind: c.kind === 'income' ? ('income' as const) : ('expense' as const),
    }));
  for (const id of FIXED_CATEGORIES) if (!seen.has(id)) list.push({ ...DEFAULT_CATEGORIES.find((c) => c.id === id)! });
  return list;
}

export function normalizeFinance(raw: unknown): Finance {
  if (!isObject(raw)) return emptyFinance();
  const categories = normalizeCategories(raw.categories);
  const categoryKind = new Map(categories.map((c) => [c.id, c.kind]));
  const seen = new Set<string>();
  const accounts: Account[] = (Array.isArray(raw.accounts) ? raw.accounts : [])
    .filter((a): a is Raw => isObject(a) && typeof a.id === 'string' && typeof a.name === 'string')
    .filter((a) => !seen.has(a.id as string) && !!seen.add(a.id as string))
    .slice(0, 200)
    .map((a) => {
      const installments = Math.min(600, Math.max(1, Math.trunc(Number(a.installments)) || 1));
      return {
        id: a.id as string,
        name: text(a.name, 80) || 'Conta',
        kind: ACCOUNT_KINDS.includes(a.kind as AccountKind) ? (a.kind as AccountKind) : 'checking',
        color: COLORS.includes(a.color as Color) ? (a.color as Color) : 'blue',
        openingBalance:
          Number.isSafeInteger(a.openingBalance) && Math.abs(a.openingBalance as number) <= MAX_CENTS
            ? (a.openingBalance as number)
            : 0,
        limit: cents(a.limit),
        closingDay: day(a.closingDay, 1),
        dueDay: day(a.dueDay, 10),
        installmentAmount: cents(a.installmentAmount),
        installments,
        paidBefore: Math.min(installments, Math.max(0, Math.trunc(Number(a.paidBefore)) || 0)),
        firstDueDate: isDateKey(a.firstDueDate) ? a.firstDueDate : '',
        archived: !!a.archived,
        primary: !!a.primary,
      };
    });
  // Only one main account, and only cash/checking/savings can be it.
  let primaryFound = false;
  for (const a of accounts) {
    if (a.primary && ASSET_KINDS.includes(a.kind) && !a.archived && !primaryFound) primaryFound = true;
    else a.primary = false;
  }
  const accountIds = new Set(accounts.map((a) => a.id));
  const txIds = new Set<string>();
  const transactions: Transaction[] = (Array.isArray(raw.transactions) ? raw.transactions : [])
    .filter((t): t is Raw => isObject(t) && typeof t.id === 'string')
    .filter((t) => !txIds.has(t.id as string) && !!txIds.add(t.id as string))
    .map((t) => {
      const kind = TRANSACTION_KINDS.includes(t.kind as TransactionKind) ? (t.kind as TransactionKind) : 'expense';
      const installments = Math.min(48, Math.max(1, Math.trunc(Number(t.installments)) || 1));
      return {
        id: t.id as string,
        kind,
        amount: cents(t.amount, 1),
        date: isDateKey(t.date) ? t.date : '',
        description: text(t.description, 120),
        category:
          kind === 'transfer'
            ? ''
            : categoryKind.get(t.category as string) === kind
              ? (t.category as string)
              : kind === 'income'
                ? 'other-income'
                : 'other',
        accountId: text(t.accountId, 200),
        toAccountId: kind === 'transfer' ? text(t.toAccountId, 200) : '',
        group: text(t.group, 200),
        installment: Math.min(installments, Math.max(1, Math.trunc(Number(t.installment)) || 1)),
        installments,
        billId: text(t.billId, 200),
        createdAt: text(t.createdAt, 50),
      };
    })
    // A transaction must point to existing accounts and have a valid date.
    .filter(
      (t) =>
        t.date &&
        accountIds.has(t.accountId) &&
        (t.kind !== 'transfer' || (accountIds.has(t.toAccountId) && t.toAccountId !== t.accountId)),
    )
    .slice(0, MAX_TRANSACTIONS);

  const billIds = new Set<string>();
  const bills: Bill[] = (Array.isArray(raw.bills) ? raw.bills : [])
    .filter((b): b is Raw => isObject(b) && typeof b.id === 'string' && typeof b.title === 'string')
    .filter((b) => !billIds.has(b.id as string) && !!billIds.add(b.id as string))
    .slice(0, 300)
    .map((b) => {
      const dueDate = isDateKey(b.dueDate) ? b.dueDate : '';
      return {
        id: b.id as string,
        kind: b.kind === 'debt' ? ('debt' as const) : ('bill' as const),
        title: text(b.title, 120).trim() || 'Conta',
        amount: cents(b.amount),
        dueDate,
        monthly: !!b.monthly,
        dueDay: day(b.dueDay, dueDate ? fromKey(dueDate).getDate() : 1),
        category: categoryKind.get(b.category as string) === 'expense' ? (b.category as string) : 'other',
        accountId: accountIds.has(b.accountId as string) ? (b.accountId as string) : '',
        total: cents(b.total),
        goalDate: isDateKey(b.goalDate) ? b.goalDate : '',
        paidAt: isDateKey(b.paidAt) ? b.paidAt : '',
        variable: !!b.variable,
        paidBefore: cents(b.paidBefore),
        notes: text(b.notes, 500).trim(),
        archived: !!b.archived,
        createdAt: text(b.createdAt, 50),
      };
    });

  const budgets: Record<string, number> = {};
  if (isObject(raw.budgets))
    for (const [id, amount] of Object.entries(raw.budgets))
      if (categoryKind.get(id) === 'expense' && cents(amount) > 0) budgets[id] = cents(amount);

  return { accounts, transactions, bills, categories, budgets };
}

// ——— Categories ———

/** Removes a category: its entries, bills and budget move to "Outros". */
export function removeCategory(finance: Finance, id: string): void {
  const target = finance.categories.find((c) => c.id === id);
  if (!target || FIXED_CATEGORIES.includes(id)) return;
  const fallback = target.kind === 'income' ? 'other-income' : 'other';
  finance.categories = finance.categories.filter((c) => c.id !== id);
  for (const t of finance.transactions) if (t.category === id) t.category = fallback;
  for (const b of finance.bills) if (b.category === id) b.category = 'other';
  delete finance.budgets[id];
}

export const categoryUsage = (finance: Finance, id: string) =>
  finance.transactions.filter((t) => t.category === id).length + finance.bills.filter((b) => b.category === id).length;

// ——— Dates ———

/** Adds months to a date, keeping the day when possible (31 → last day of shorter months). */
export function addMonths(key: string, months: number, anchorDay = fromKey(key).getDate()): string {
  const base = fromKey(key);
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1, 12);
  target.setDate(Math.min(anchorDay, daysInMonth(target.getFullYear(), target.getMonth())));
  return dateKey(target);
}

const monthOf = (key: string) => key.slice(0, 7);

function dateIn(year: number, month: number, dayOfMonth: number): string {
  const normalized = new Date(year, month, 1, 12);
  normalized.setDate(Math.min(dayOfMonth, daysInMonth(normalized.getFullYear(), normalized.getMonth())));
  return dateKey(normalized);
}

// ——— Creating transactions ———

/**
 * Splits a purchase into monthly installments. Cents that do not divide evenly go to the
 * first installment, so the parts always add up to the total.
 */
export function splitInstallments(
  base: Omit<Transaction, 'installment' | 'installments' | 'group' | 'id'>,
  count: number,
  newId: () => string,
): Transaction[] {
  const n = Math.min(48, Math.max(1, Math.trunc(count)));
  const part = Math.floor(base.amount / n);
  const remainder = base.amount - part * n;
  const group = n > 1 ? newId() : '';
  return Array.from({ length: n }, (_, i) => ({
    ...base,
    id: newId(),
    amount: part + (i === 0 ? remainder : 0),
    date: i ? addMonths(base.date, i) : base.date,
    group,
    installment: i + 1,
    installments: n,
  }));
}

// ——— Balances ———

const accountTx = (finance: Finance, id: string) =>
  finance.transactions.filter((t) => t.accountId === id || t.toAccountId === id);

/** Effect of a transaction on an account: positive adds money, negative removes it. */
function effect(t: Transaction, accountId: string): number {
  if (t.kind === 'income') return t.accountId === accountId ? t.amount : 0;
  if (t.kind === 'expense') return t.accountId === accountId ? -t.amount : 0;
  if (t.accountId === accountId) return -t.amount;
  return t.toAccountId === accountId ? t.amount : 0;
}

/** Cash, checking and savings: money available today (future-dated entries are not counted yet). */
export function balance(finance: Finance, account: Account, today = dateKey()): number {
  return accountTx(finance, account.id)
    .filter((t) => t.date <= today)
    .reduce((sum, t) => sum + effect(t, account.id), account.openingBalance);
}

export interface CardStatus {
  /** Amount reserved on the limit: all purchases (including future installments) minus payments and refunds. */
  used: number;
  available: number;
  /** Open invoice (the one that closes next). */
  open: Invoice;
  /** Most recent closed invoice, with how much of it is still unpaid. */
  closed: Invoice | null;
  usedPercent: number;
}

export interface Invoice {
  /** YYYY-MM of the closing date. */
  month: string;
  closing: string;
  due: string;
  total: number;
  paid: number;
  remaining: number;
}

/** Closing date of the invoice that a purchase on `date` belongs to. */
export function invoiceClosing(card: Account, date: string): string {
  const d = fromKey(date);
  const thisMonth = dateIn(d.getFullYear(), d.getMonth(), card.closingDay);
  // Purchases on the closing day or later go to the next invoice.
  return date < thisMonth ? thisMonth : dateIn(d.getFullYear(), d.getMonth() + 1, card.closingDay);
}

function invoiceDue(card: Account, closing: string): string {
  const c = fromKey(closing);
  return card.dueDay > card.closingDay
    ? dateIn(c.getFullYear(), c.getMonth(), card.dueDay)
    : dateIn(c.getFullYear(), c.getMonth() + 1, card.dueDay);
}

function invoice(finance: Finance, card: Account, closing: string): Invoice {
  let total = 0;
  let paid = 0;
  for (const t of accountTx(finance, card.id)) {
    if (t.kind === 'transfer' && t.toAccountId === card.id) {
      // Payments made after this invoice closed (and before the next one) pay it.
      if (t.date >= closing && t.date < addMonths(closing, 1, card.closingDay)) paid += t.amount;
      continue;
    }
    if (invoiceClosing(card, t.date) !== closing) continue;
    if (t.kind === 'expense' && t.accountId === card.id) total += t.amount;
    if (t.kind === 'income' && t.accountId === card.id) total -= t.amount; // refund
  }
  return {
    month: monthOf(closing),
    closing,
    due: invoiceDue(card, closing),
    total,
    paid,
    remaining: Math.max(0, total - paid),
  };
}

export function cardStatus(finance: Finance, card: Account, today = dateKey()): CardStatus {
  const used = Math.max(0, -accountTx(finance, card.id).reduce((sum, t) => sum + effect(t, card.id), 0));
  const openClosing = invoiceClosing(card, today);
  const open = invoice(finance, card, openClosing);
  const lastClosing = addMonths(openClosing, -1, card.closingDay);
  const closed = invoice(finance, card, lastClosing);
  return {
    used,
    available: Math.max(0, card.limit - used),
    open,
    closed: closed.total > 0 || closed.paid > 0 ? closed : null,
    usedPercent: card.limit ? Math.min(100, Math.round((used / card.limit) * 100)) : 0,
  };
}

export interface LoanStatus {
  paid: number;
  remaining: number;
  /** Debt still to pay (remaining installments × installment amount). */
  owed: number;
  total: number;
  nextDue: string;
  percent: number;
}

/** Each transfer into the loan account counts as one installment paid. */
export function loanStatus(finance: Finance, loan: Account): LoanStatus {
  const payments = finance.transactions.filter((t) => t.kind === 'transfer' && t.toAccountId === loan.id).length;
  const paid = Math.min(loan.installments, loan.paidBefore + payments);
  const remaining = loan.installments - paid;
  return {
    paid,
    remaining,
    owed: remaining * loan.installmentAmount,
    total: loan.installments * loan.installmentAmount,
    nextDue: remaining && loan.firstDueDate ? addMonths(loan.firstDueDate, payments) : '',
    percent: Math.round((paid / loan.installments) * 100),
  };
}

// ——— Summaries ———

export interface MonthSummary {
  income: number;
  /** Spending minus card refunds: the "Saiu no mês" number. */
  expenses: number;
  /** Sum of every expense entry of the month. */
  spent: number;
  /** Money returned to a card (counts against spending, not as income). */
  refunds: number;
  /** Transfers and card bill payments: moving money between your own accounts, not spending. */
  moved: number;
  net: number;
  byCategory: { category: string; amount: number }[];
}

/**
 * Income and spending in a month (YYYY-MM). Every number is a plain sum of the month's
 * entries, so it can be checked against the list: expenses = spent − refunds. Transfers and
 * card bill payments are listed apart in `moved` (the card purchases were already counted).
 */
export function monthSummary(finance: Finance, month: string): MonthSummary {
  const accounts = new Map(finance.accounts.map((a) => [a.id, a]));
  let income = 0;
  let spent = 0;
  let refunds = 0;
  let moved = 0;
  const categories = new Map<string, number>();
  for (const t of finance.transactions) {
    if (monthOf(t.date) !== month) continue;
    if (t.kind === 'transfer') {
      moved += t.amount;
      continue;
    }
    if (t.kind === 'income') {
      if (accounts.get(t.accountId)?.kind === 'credit') refunds += t.amount;
      else income += t.amount;
      continue;
    }
    spent += t.amount;
    categories.set(t.category, (categories.get(t.category) || 0) + t.amount);
  }
  const byCategory = [...categories]
    .map(([c, amount]) => ({ category: c, amount }))
    .sort((a, b) => b.amount - a.amount);
  const expenses = spent - refunds;
  return { income, expenses, spent, refunds, moved, net: income - expenses, byCategory };
}

/** Spending per day of a month, for the chart. */
export function dailySpending(finance: Finance, month: string): { date: string; count: number }[] {
  const [year, m] = month.split('-').map(Number);
  const days = daysInMonth(year!, m! - 1);
  const totals = new Map<string, number>();
  for (const t of finance.transactions)
    if (t.kind === 'expense' && monthOf(t.date) === month) totals.set(t.date, (totals.get(t.date) || 0) + t.amount);
  return Array.from({ length: days }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { date, count: totals.get(date) || 0 };
  });
}

export interface Overview {
  /** Money in cash, checking and savings today. */
  available: number;
  cardDebt: number;
  loanDebt: number;
  /** What you have minus what you owe. */
  netWorth: number;
}

export function overview(finance: Finance, today = dateKey()): Overview {
  let available = 0;
  let cardDebt = 0;
  let loanDebt = 0;
  for (const account of finance.accounts) {
    if (account.archived) continue;
    if (ASSET_KINDS.includes(account.kind)) available += balance(finance, account, today);
    else if (account.kind === 'credit') cardDebt += cardStatus(finance, account, today).used;
    else loanDebt += loanStatus(finance, account).owed;
  }
  return { available, cardDebt, loanDebt, netWorth: available - cardDebt - loanDebt };
}

/** The main account: the one marked as main, else the first checking account, else any cash/savings. */
export function mainAccount(finance: Finance): Account | undefined {
  const assets = finance.accounts.filter((a) => !a.archived && ASSET_KINDS.includes(a.kind));
  return assets.find((a) => a.primary) ?? assets.find((a) => a.kind === 'checking') ?? assets[0];
}

// ——— Bills and debts ———

export const billPayments = (finance: Finance, bill: Bill) => finance.transactions.filter((t) => t.billId === bill.id);

export interface DebtStatus {
  paid: number;
  remaining: number;
  percent: number;
  /** With a goal date: how much to pay per month to make it ('' goal → 0). */
  monthlyNeeded: number;
  monthsLeft: number;
  /** When it ends paying `amount` every month ('' when there is no amount). */
  projectedEnd: string;
  onTrack: boolean;
}

const monthsBetween = (from: string, to: string) => {
  const a = fromKey(from);
  const b = fromKey(to);
  return (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
};

export function debtStatus(finance: Finance, bill: Bill, today = dateKey()): DebtStatus {
  const paid = bill.paidBefore + billPayments(finance, bill).reduce((sum, t) => sum + t.amount, 0);
  const remaining = Math.max(0, bill.total - paid);
  const monthsLeft = bill.goalDate && bill.goalDate >= today ? monthsBetween(today, bill.goalDate) + 1 : 0;
  const monthlyNeeded = monthsLeft ? Math.ceil(remaining / monthsLeft) : remaining;
  const payments = bill.amount ? Math.ceil(remaining / bill.amount) : 0;
  const projectedEnd = remaining && payments && bill.dueDate ? addMonths(bill.dueDate, payments - 1, bill.dueDay) : '';
  return {
    paid,
    remaining,
    percent: bill.total ? Math.min(100, Math.round((paid / bill.total) * 100)) : 0,
    monthlyNeeded,
    monthsLeft,
    projectedEnd,
    onTrack: !bill.goalDate || !remaining || (!!projectedEnd && projectedEnd <= bill.goalDate),
  };
}

/** Whether a bill still has something to pay. */
export function billOpen(finance: Finance, bill: Bill): boolean {
  if (bill.archived || bill.paidAt) return false;
  return bill.kind !== 'debt' || !bill.total || debtStatus(finance, bill).remaining > 0;
}

export type DueState = 'none' | 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';
export function dueState(due: string, today = dateKey()): DueState {
  if (!due) return 'none';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due === addDays(today, 1)) return 'tomorrow';
  return due <= addDays(today, 7) ? 'week' : 'later';
}

/**
 * Records the payment of a bill (an expense in the bill's category) and moves the bill on:
 * a monthly bill to its next month, a one-off bill to paid, a debt to paid when nothing is left.
 * Returns the transaction, already added to `finance`.
 */
export function payBill(
  finance: Finance,
  bill: Bill,
  payment: { accountId: string; amount: number; date: string },
  newId: () => string,
): Transaction {
  const transaction: Transaction = {
    id: newId(),
    kind: 'expense',
    amount: payment.amount,
    date: payment.date,
    description: bill.title,
    category: bill.category,
    accountId: payment.accountId,
    toAccountId: '',
    group: '',
    installment: 1,
    installments: 1,
    billId: bill.id,
    createdAt: new Date().toISOString(),
  };
  finance.transactions.push(transaction);
  advanceBill(finance, bill, payment.date);
  return transaction;
}

/**
 * Moves a bill past the current payment without recording money: a monthly bill goes to
 * next month, a one-off bill or a paid-off debt is closed. Used by "já paga" so a bill
 * that was paid outside the app is not recorded twice.
 */
export function advanceBill(finance: Finance, bill: Bill, date = dateKey()) {
  const debtLeft = bill.kind === 'debt' && bill.total ? debtStatus(finance, bill).remaining : null;
  if (debtLeft === 0) bill.paidAt = date;
  else if (bill.monthly || bill.kind === 'debt') {
    // Without a date there is nothing to move: it stays open for the next payment.
    if (bill.dueDate) bill.dueDate = addMonths(bill.dueDate, 1, bill.dueDay);
  } else bill.paidAt = date;
}

/** Amount suggested when paying: the last payment for variable bills, else the set amount. */
export function suggestedPayment(finance: Finance, bill: Bill, today = dateKey()): number {
  const debt = bill.kind === 'debt' && bill.total ? debtStatus(finance, bill, today) : null;
  if (bill.variable) {
    const last = billPayments(finance, bill).sort((a, b) => b.date.localeCompare(a.date))[0];
    return last?.amount ?? bill.amount;
  }
  return debt ? Math.min(bill.amount || debt.remaining, debt.remaining) : bill.amount;
}

export interface MonthDues {
  /** Monthly installments of debts and financings. */
  installments: number;
  /** Bills (not debts) that fall due in the month, open or paid. */
  bills: number;
  /** Everything still owed in debts and financings. */
  debtTotal: number;
}

/** The three numbers of "Contas a pagar e dívidas", kept apart on purpose. */
export function monthDues(finance: Finance, month: string, today = dateKey()): MonthDues {
  let installments = 0;
  let bills = 0;
  let debtTotal = 0;
  for (const bill of finance.bills) {
    if (bill.archived) continue;
    if (bill.kind === 'debt') {
      const status = bill.total ? debtStatus(finance, bill, today) : null;
      if (status) debtTotal += status.remaining;
      if (billOpen(finance, bill) && bill.monthly && bill.amount)
        installments += status ? Math.min(bill.amount, status.remaining) : bill.amount;
      continue;
    }
    const paidThisMonth = billPayments(finance, bill)
      .filter((t) => monthOf(t.date) === month)
      .reduce((sum, t) => sum + t.amount, 0);
    const dueThisMonth = billOpen(finance, bill) && monthOf(bill.dueDate) === month ? bill.amount : 0;
    bills += paidThisMonth + dueThisMonth;
  }
  for (const account of finance.accounts) {
    if (account.archived || account.kind !== 'loan') continue;
    const status = loanStatus(finance, account);
    debtTotal += status.owed;
    if (status.remaining) installments += account.installmentAmount;
  }
  return { installments, bills, debtTotal };
}

// ——— Budgets ———

export interface BudgetLine {
  category: Category;
  budget: number;
  spent: number;
  percent: number;
  /** What is still left this month ("restam"); negative when the limit was passed ("passou"). */
  left: number;
}

/** Spending against each category budget in a month (YYYY-MM), most used first. */
export function budgetStatus(finance: Finance, month: string): BudgetLine[] {
  const spent = new Map(monthSummary(finance, month).byCategory.map((c) => [c.category, c.amount]));
  return Object.entries(finance.budgets)
    .map(([id, budget]) => {
      const used = spent.get(id) || 0;
      return {
        category: category(finance, id),
        budget,
        spent: used,
        percent: Math.round((used / budget) * 100),
        left: budget - used,
      };
    })
    .sort((a, b) => b.percent - a.percent);
}

// ——— Transactions by day ———

/** "Hoje", "Ontem" or "seg, 12 dez" (with the year when it is not this year). */
export function dayLabel(date: string, today = dateKey()): string {
  if (date === today) return 'Hoje';
  if (date === addDays(today, -1)) return 'Ontem';
  const d = fromKey(date);
  const clean = (s: string) => s.replace('.', '');
  const weekday = clean(d.toLocaleDateString('pt-BR', { weekday: 'short' }));
  const month = clean(d.toLocaleDateString('pt-BR', { month: 'short' }));
  const year = d.getFullYear() === fromKey(today).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${weekday}, ${d.getDate()} ${month}${year}`;
}

export interface TransactionDay {
  date: string;
  label: string;
  /** Income minus spending of the day (transfers do not count). */
  total: number;
  items: Transaction[];
}

/** Groups transactions by date, newest day first, keeping the given order inside each day. */
export function groupByDay(transactions: Transaction[], today = dateKey()): TransactionDay[] {
  const days = new Map<string, TransactionDay>();
  for (const t of [...transactions].sort((a, b) => b.date.localeCompare(a.date))) {
    let group = days.get(t.date);
    if (!group) days.set(t.date, (group = { date: t.date, label: dayLabel(t.date, today), total: 0, items: [] }));
    group.items.push(t);
    if (t.kind === 'income') group.total += t.amount;
    if (t.kind === 'expense') group.total -= t.amount;
  }
  return [...days.values()];
}

/** "Pix recebido" / "Pix enviado" when the description mentions Pix; '' otherwise. */
export function pixLabel(t: Pick<Transaction, 'kind' | 'description'>): string {
  if (!/\bpix\b/i.test(t.description)) return '';
  return t.kind === 'income' ? 'Pix recebido' : t.kind === 'expense' ? 'Pix enviado' : 'Pix';
}

// ——— Upcoming payments ———

export interface Due {
  key: string;
  title: string;
  label: string;
  due: string;
  amount: number;
  color: string;
  icon: 'card' | 'loan' | 'bill' | 'debt';
  billId: string;
  accountId: string;
}

/**
 * Everything to pay up to `days` days from now (overdue bills included): bills, debts,
 * card invoices and loan installments, soonest first.
 */
export function upcomingBills(finance: Finance, today = dateKey(), days = 30): Due[] {
  const limit = addDays(today, days);
  const items: Due[] = [];
  const add = (item: Omit<Due, 'billId' | 'accountId'> & Partial<Due>) =>
    items.push({ billId: '', accountId: '', ...item });
  for (const account of finance.accounts) {
    if (account.archived) continue;
    const base = { title: account.name, color: account.color, accountId: account.id };
    if (account.kind === 'credit') {
      const status = cardStatus(finance, account, today);
      if (status.closed && status.closed.remaining > 0 && status.closed.due >= today && status.closed.due <= limit)
        add({
          ...base,
          key: `card-${account.id}`,
          due: status.closed.due,
          amount: status.closed.remaining,
          label: 'Fatura fechada',
          icon: 'card',
        });
      else if (status.open.total > 0 && status.open.due <= limit)
        add({
          ...base,
          key: `card-${account.id}`,
          due: status.open.due,
          amount: status.open.total,
          label: 'Fatura aberta',
          icon: 'card',
        });
    } else if (account.kind === 'loan') {
      const status = loanStatus(finance, account);
      if (status.remaining && status.nextDue && status.nextDue <= limit)
        add({
          ...base,
          key: `loan-${account.id}`,
          due: status.nextDue,
          amount: account.installmentAmount,
          label: `Parcela ${status.paid + 1} de ${account.installments}`,
          icon: 'loan',
        });
    }
  }
  for (const bill of finance.bills) {
    if (!billOpen(finance, bill) || !bill.dueDate || bill.dueDate > limit) continue;
    add({
      key: `bill-${bill.id}`,
      title: bill.title,
      label: bill.kind === 'debt' ? 'Dívida' : bill.monthly ? 'Conta mensal' : 'Conta a pagar',
      due: bill.dueDate,
      amount: suggestedPayment(finance, bill, today),
      color: category(finance, bill.category).color,
      icon: bill.kind === 'debt' ? 'debt' : 'bill',
      billId: bill.id,
    });
  }
  return items.sort((a, b) => a.due.localeCompare(b.due));
}

/** The calm money line on "Hoje": what is available now and the next thing to pay. Null without money data. */
export interface MoneyLine {
  available: number | null;
  next: Due | null;
  /** True only when the next payment is due today or already late. */
  alert: boolean;
}

export function moneyLine(finance: Finance, today = dateKey()): MoneyLine | null {
  const hasAssets = finance.accounts.some((a) => !a.archived && ASSET_KINDS.includes(a.kind));
  const { next } = billsForToday(finance, today);
  if (!hasAssets && !next) return null;
  const state = next ? dueState(next.due, today) : 'none';
  return {
    available: hasAssets ? overview(finance, today).available : null,
    next,
    alert: state === 'overdue' || state === 'today',
  };
}

/**
 * The single source for bills on "Hoje" (the money line at the top and the Dinheiro panel below):
 * the next 60 days, the urgent ones (late, today, tomorrow) and the next one. Both read this, so
 * the top can never warn about a late bill while the panel says everything is paid.
 */
export function billsForToday(finance: Finance, today = dateKey()) {
  const upcoming = upcomingBills(finance, today, 60);
  const urgent = upcoming.filter((d) => ['overdue', 'today', 'tomorrow'].includes(dueState(d.due, today)));
  return { upcoming, urgent, next: upcoming[0] ?? null };
}

// ——— Money formatting (pt-BR) ———

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (cents: number) => BRL.format(cents / 100);

/** Parses "1.234,56", "1234.56", "R$ 12,3" or "12" into cents; NaN when invalid. */
export function parseMoney(input: string): number {
  let value = String(input).replace(/[R$\s]/g, '');
  if (!value) return NaN;
  if (value.includes(',')) value = value.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(value)) value = value.replace(/\./g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return NaN;
  return Math.round(Number(value) * 100);
}
