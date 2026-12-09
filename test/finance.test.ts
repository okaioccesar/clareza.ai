import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  balance,
  cardStatus,
  invoiceClosing,
  loanStatus,
  monthSummary,
  normalizeFinance,
  overview,
  parseMoney,
  splitInstallments,
  upcomingBills,
  money,
  type Transaction,
} from '../src/core/finance.ts';
import { normalize, merge } from '../src/core/workspace.ts';

let n = 0;
const id = () => 'id' + ++n;
const tx = (
  fields: Partial<Transaction> & Pick<Transaction, 'kind' | 'amount' | 'date' | 'accountId'>,
): Transaction => ({
  id: id(),
  description: '',
  category: fields.kind === 'income' ? 'salary' : 'food',
  toAccountId: '',
  group: '',
  installment: 1,
  installments: 1,
  createdAt: '',
  ...fields,
});

const finance = normalizeFinance({
  accounts: [
    { id: 'wallet', name: 'Carteira', kind: 'cash', openingBalance: 5000 },
    { id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 },
    { id: 'card', name: 'Nubank', kind: 'credit', limit: 300000, closingDay: 5, dueDay: 12 },
    {
      id: 'car',
      name: 'Carro',
      kind: 'loan',
      installmentAmount: 80000,
      installments: 48,
      paidBefore: 10,
      firstDueDate: '2026-12-15',
    },
  ],
  transactions: [],
});

test('saldo considera receitas, gastos e transferências até hoje, mas não lançamentos futuros', () => {
  const f = structuredClone(finance);
  f.transactions.push(
    tx({ kind: 'income', amount: 500000, date: '2026-12-05', accountId: 'bank' }),
    tx({ kind: 'expense', amount: 12000, date: '2026-12-06', accountId: 'bank' }),
    tx({ kind: 'transfer', amount: 2000, date: '2026-12-07', accountId: 'bank', toAccountId: 'wallet' }),
    tx({ kind: 'expense', amount: 99900, date: '2026-12-20', accountId: 'bank' }),
  );
  const [wallet, bank] = f.accounts;
  assert.equal(balance(f, bank!, '2026-12-09'), 100000 + 500000 - 12000 - 2000);
  assert.equal(balance(f, wallet!, '2026-12-09'), 7000);
});

test('fatura: compras no dia de fechamento ou depois vão para a próxima', () => {
  const card = finance.accounts[2]!;
  assert.equal(invoiceClosing(card, '2026-12-04'), '2026-12-05');
  assert.equal(invoiceClosing(card, '2026-12-05'), '2027-01-05');
  assert.equal(invoiceClosing(card, '2026-12-31'), '2027-01-05');
});

test('compra parcelada: parcelas somam o total, uma por mês, e reservam o limite inteiro', () => {
  const parts = splitInstallments(
    {
      kind: 'expense',
      amount: 100000,
      date: '2026-12-08',
      description: 'Celular',
      category: 'shopping',
      accountId: 'card',
      toAccountId: '',
      createdAt: '',
    },
    3,
    id,
  );
  assert.deepEqual(
    parts.map((p) => p.amount),
    [33334, 33333, 33333],
  );
  assert.deepEqual(
    parts.map((p) => p.date),
    ['2026-12-08', '2027-01-08', '2027-02-08'],
  );
  assert.ok(parts.every((p) => p.group && p.group === parts[0]!.group));
  assert.deepEqual(
    parts.map((p) => `${p.installment}/${p.installments}`),
    ['1/3', '2/3', '3/3'],
  );

  const f = structuredClone(finance);
  f.transactions.push(...parts);
  const status = cardStatus(f, f.accounts[2]!, '2026-12-09');
  assert.equal(status.used, 100000);
  assert.equal(status.available, 200000);
  assert.equal(status.open.total, 33334, 'fatura aberta tem só a 1ª parcela');
  assert.equal(status.open.due, '2027-01-12');
});

test('pagamento da fatura fechada reduz o uso e marca o que falta pagar', () => {
  const f = structuredClone(finance);
  f.transactions.push(
    tx({ kind: 'expense', amount: 50000, date: '2026-11-20', accountId: 'card' }), // fecha em 05/12
    tx({ kind: 'transfer', amount: 30000, date: '2026-12-08', accountId: 'bank', toAccountId: 'card' }),
  );
  const status = cardStatus(f, f.accounts[2]!, '2026-12-09');
  assert.equal(status.closed?.total, 50000);
  assert.equal(status.closed?.remaining, 20000);
  assert.equal(status.closed?.due, '2026-12-12');
  assert.equal(status.used, 20000);
  const bills = upcomingBills(f, '2026-12-09');
  assert.equal(bills[0]?.amount, 20000);
  assert.equal(bills[0]?.label, 'Fatura fechada');
});

test('financiamento: cada pagamento conta uma parcela e a próxima vence no mês seguinte', () => {
  const f = structuredClone(finance);
  const loan = f.accounts[3]!;
  let status = loanStatus(f, loan);
  assert.deepEqual([status.paid, status.remaining, status.owed, status.nextDue], [10, 38, 38 * 80000, '2026-12-15']);
  f.transactions.push(
    tx({ kind: 'transfer', amount: 80000, date: '2026-12-14', accountId: 'bank', toAccountId: 'car' }),
  );
  status = loanStatus(f, loan);
  assert.deepEqual([status.paid, status.remaining, status.nextDue], [11, 37, '2027-01-15']);
});

test('resumo do mês não conta transferências nem pagamento de fatura como gasto', () => {
  const f = structuredClone(finance);
  f.transactions.push(
    tx({ kind: 'income', amount: 500000, date: '2026-12-05', accountId: 'bank', category: 'salary' }),
    tx({ kind: 'expense', amount: 20000, date: '2026-12-06', accountId: 'card', category: 'food' }),
    tx({ kind: 'expense', amount: 10000, date: '2026-12-07', accountId: 'wallet', category: 'transport' }),
    tx({ kind: 'transfer', amount: 20000, date: '2026-12-08', accountId: 'bank', toAccountId: 'card' }),
    tx({ kind: 'income', amount: 5000, date: '2026-12-09', accountId: 'card', category: 'other-income' }), // estorno
  );
  const summary = monthSummary(f, '2026-12');
  assert.equal(summary.income, 500000);
  assert.equal(summary.expenses, 25000);
  assert.deepEqual(
    summary.byCategory.map((c) => c.category),
    ['food', 'transport'],
  );
});

test('patrimônio = disponível − cartões − financiamentos', () => {
  const f = structuredClone(finance);
  f.transactions.push(tx({ kind: 'expense', amount: 40000, date: '2026-12-08', accountId: 'card' }));
  const o = overview(f, '2026-12-09');
  assert.equal(o.available, 105000);
  assert.equal(o.cardDebt, 40000);
  assert.equal(o.loanDebt, 38 * 80000);
  assert.equal(o.netWorth, 105000 - 40000 - 38 * 80000);
});

test('normalização descarta valores e referências inválidos', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'a', name: 'A', kind: 'weird', limit: -5 }],
    transactions: [
      { id: 't1', kind: 'expense', amount: 1.5, date: '2026-12-01', accountId: 'a' },
      { id: 't2', kind: 'expense', amount: 100, date: '2026-02-30', accountId: 'a' },
      { id: 't3', kind: 'expense', amount: 100, date: '2026-12-01', accountId: 'missing' },
      { id: 't4', kind: 'transfer', amount: 100, date: '2026-12-01', accountId: 'a', toAccountId: 'a' },
      { id: 't5', kind: 'expense', amount: 100, date: '2026-12-01', accountId: 'a', category: 'nope' },
    ],
  });
  assert.equal(f.accounts[0]!.kind, 'checking');
  assert.equal(f.accounts[0]!.limit, 0);
  assert.deepEqual(
    f.transactions.map((t) => t.id),
    ['t1', 't5'],
  );
  assert.equal(f.transactions[0]!.amount, 1, 'centavos inválidos viram o mínimo');
  assert.equal(f.transactions[1]!.category, 'other');
});

test('o espaço antigo ganha finanças vazias e a importação preserva lançamentos', () => {
  assert.deepEqual(normalize({ tasks: [] }).finance, { accounts: [], transactions: [] });
  const local = normalize({
    tasks: [],
    finance: {
      accounts: [{ id: 'a', name: 'A' }],
      transactions: [{ id: 'x', kind: 'expense', amount: 100, date: '2026-12-01', accountId: 'a' }],
    },
  });
  const incoming = normalize({
    tasks: [],
    finance: {
      accounts: [{ id: 'b', name: 'B' }],
      transactions: [{ id: 'y', kind: 'income', amount: 200, date: '2026-12-02', accountId: 'b' }],
    },
  });
  const merged = merge(local, incoming);
  assert.equal(merged.finance.accounts.length, 2);
  assert.equal(merged.finance.transactions.length, 2);
});

test('valores em formato brasileiro', () => {
  assert.equal(parseMoney('1.234,56'), 123456);
  assert.equal(parseMoney('R$ 12,3'), 1230);
  assert.equal(parseMoney('12'), 1200);
  assert.equal(parseMoney('1234.56'), 123456);
  assert.equal(parseMoney('1.000'), 100000);
  assert.ok(Number.isNaN(parseMoney('abc')));
  assert.equal(money(123456).replace(/\s/g, ' '), 'R$ 1.234,56');
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
});
