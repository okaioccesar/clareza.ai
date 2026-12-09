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
  createdAt: string;
}

export interface Finance {
  accounts: Account[];
  transactions: Transaction[];
}

export interface Category {
  id: string;
  label: string;
  color: string;
}

export const EXPENSE_CATEGORIES: Category[] = [
  { id: 'food', label: 'Alimentação', color: '#e0662a' },
  { id: 'home', label: 'Moradia', color: '#3f6ee8' },
  { id: 'transport', label: 'Transporte', color: '#8360cf' },
  { id: 'health', label: 'Saúde', color: '#2f9467' },
  { id: 'education', label: 'Educação', color: '#0e9aa7' },
  { id: 'leisure', label: 'Lazer', color: '#d24f78' },
  { id: 'shopping', label: 'Compras', color: '#c08a00' },
  { id: 'bills', label: 'Contas e serviços', color: '#6b7a8f' },
  { id: 'subscriptions', label: 'Assinaturas', color: '#a35ad1' },
  { id: 'other', label: 'Outros', color: '#9a9c93' },
];
export const INCOME_CATEGORIES: Category[] = [
  { id: 'salary', label: 'Salário', color: '#4f8a00' },
  { id: 'extra', label: 'Renda extra', color: '#7cb518' },
  { id: 'yield', label: 'Rendimentos', color: '#2f9467' },
  { id: 'other-income', label: 'Outras receitas', color: '#9a9c93' },
];
const ALL_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
export const category = (id: string): Category => ALL_CATEGORIES.find((c) => c.id === id) ?? EXPENSE_CATEGORIES.at(-1)!;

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

export const emptyFinance = (): Finance => ({ accounts: [], transactions: [] });

export function normalizeFinance(raw: unknown): Finance {
  if (!isObject(raw)) return emptyFinance();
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
      };
    });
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
            : ALL_CATEGORIES.some((c) => c.id === t.category)
              ? (t.category as string)
              : kind === 'income'
                ? 'other-income'
                : 'other',
        accountId: text(t.accountId, 200),
        toAccountId: kind === 'transfer' ? text(t.toAccountId, 200) : '',
        group: text(t.group, 200),
        installment: Math.min(installments, Math.max(1, Math.trunc(Number(t.installment)) || 1)),
        installments,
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
  return { accounts, transactions };
}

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
  expenses: number;
  net: number;
  byCategory: { category: string; amount: number }[];
}

/** Income and spending in a month (YYYY-MM). Transfers, card payments and refunds are not spending. */
export function monthSummary(finance: Finance, month: string): MonthSummary {
  const accounts = new Map(finance.accounts.map((a) => [a.id, a]));
  let income = 0;
  let expenses = 0;
  const categories = new Map<string, number>();
  for (const t of finance.transactions) {
    if (monthOf(t.date) !== month || t.kind === 'transfer') continue;
    const onCard = accounts.get(t.accountId)?.kind === 'credit';
    if (t.kind === 'income') {
      if (!onCard) income += t.amount;
      else expenses -= t.amount; // a refund on a card reduces spending
      continue;
    }
    expenses += t.amount;
    categories.set(t.category, (categories.get(t.category) || 0) + t.amount);
  }
  const byCategory = [...categories]
    .map(([c, amount]) => ({ category: c, amount }))
    .sort((a, b) => b.amount - a.amount);
  return { income, expenses: Math.max(0, expenses), net: income - Math.max(0, expenses), byCategory };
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

/** Bills coming up in the next `days` days: card invoices and loan installments. */
export function upcomingBills(
  finance: Finance,
  today = dateKey(),
  days = 30,
): { account: Account; due: string; amount: number; label: string }[] {
  const limit = addDays(today, days);
  const bills: { account: Account; due: string; amount: number; label: string }[] = [];
  for (const account of finance.accounts) {
    if (account.archived) continue;
    if (account.kind === 'credit') {
      const status = cardStatus(finance, account, today);
      if (status.closed && status.closed.remaining > 0 && status.closed.due >= today && status.closed.due <= limit)
        bills.push({ account, due: status.closed.due, amount: status.closed.remaining, label: 'Fatura fechada' });
      else if (status.open.total > 0 && status.open.due <= limit)
        bills.push({ account, due: status.open.due, amount: status.open.total, label: 'Fatura aberta' });
    } else if (account.kind === 'loan') {
      const status = loanStatus(finance, account);
      if (status.remaining && status.nextDue && status.nextDue <= limit)
        bills.push({
          account,
          due: status.nextDue,
          amount: account.installmentAmount,
          label: `Parcela ${status.paid + 1} de ${account.installments}`,
        });
    }
  }
  return bills.sort((a, b) => a.due.localeCompare(b.due));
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
