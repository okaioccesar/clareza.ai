import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  balance,
  cardStatus,
  invoiceClosing,
  loanStatus,
  monthSummary,
  moneyLine,
  normalizeFinance,
  overview,
  parseMoney,
  splitInstallments,
  upcomingBills,
  money,
  budgetStatus,
  debtStatus,
  dueState,
  mainAccount,
  payBill,
  removeCategory,
  billOpen,
  advanceBill,
  monthDues,
  suggestedPayment,
  dayLabel,
  groupByDay,
  pixLabel,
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
  billId: '',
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
  const empty = normalize({ tasks: [] }).finance;
  assert.deepEqual([empty.accounts, empty.transactions, empty.bills, empty.budgets], [[], [], [], {}]);
  assert.ok(empty.categories.some((c) => c.label === 'Combustível'));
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

test('conta mensal paga passa para o mês seguinte e conta avulsa sai da lista', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 }],
    bills: [
      { id: 'rent', title: 'Aluguel', amount: 150000, dueDate: '2026-12-10', monthly: true, category: 'home' },
      { id: 'ipva', title: 'IPVA', amount: 80000, dueDate: '2026-12-15', monthly: false, category: 'bills' },
    ],
  });
  const [rent, ipva] = f.bills;
  const due = upcomingBills(f, '2026-12-09', 30).filter((d) => d.billId);
  assert.deepEqual(
    due.map((d) => d.title),
    ['Aluguel', 'IPVA'],
  );
  assert.equal(dueState('2026-12-10', '2026-12-10'), 'today');
  assert.equal(dueState('2026-12-11', '2026-12-10'), 'tomorrow');
  assert.equal(dueState('2026-12-01', '2026-12-10'), 'overdue');

  const t = payBill(f, rent!, { accountId: 'bank', amount: 150000, date: '2026-12-09' }, id);
  assert.equal(rent!.dueDate, '2027-01-10');
  assert.equal(t.category, 'home');
  assert.equal(t.billId, 'rent');
  assert.equal(balance(f, f.accounts[0]!, '2026-12-09'), -50000);
  payBill(f, ipva!, { accountId: 'bank', amount: 80000, date: '2026-12-09' }, id);
  assert.equal(billOpen(f, ipva!), false);
});

test('dívida acompanha o quanto falta e a meta de quitação', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking' }],
    bills: [
      {
        id: 'd',
        kind: 'debt',
        title: 'Empréstimo',
        total: 120000,
        amount: 20000,
        dueDate: '2026-12-20',
        goalDate: '2027-03-31',
      },
    ],
  });
  const debt = f.bills[0]!;
  let s = debtStatus(f, debt, '2026-12-10');
  assert.equal(s.remaining, 120000);
  assert.equal(s.monthsLeft, 4);
  assert.equal(s.monthlyNeeded, 30000);
  assert.equal(s.onTrack, false); // 20 mil por mês termina em maio
  payBill(f, debt, { accountId: 'bank', amount: 100000, date: '2026-12-10' }, id);
  s = debtStatus(f, debt, '2026-12-10');
  assert.equal(s.remaining, 20000);
  assert.equal(s.percent, 83);
  assert.equal(debt.dueDate, '2027-01-20');
  payBill(f, debt, { accountId: 'bank', amount: 20000, date: '2027-01-20' }, id);
  assert.equal(debt.paidAt, '2027-01-20');
  assert.equal(billOpen(f, debt), false);
});

test('orçamento compara gasto com o limite de cada categoria', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking' }],
    transactions: [
      { id: 'a', kind: 'expense', amount: 30000, date: '2026-12-02', accountId: 'bank', category: 'fuel' },
      { id: 'b', kind: 'expense', amount: 5000, date: '2026-12-03', accountId: 'bank', category: 'food' },
    ],
    budgets: { fuel: 25000, food: 50000, inexistente: 100 },
  });
  const lines = budgetStatus(f, '2026-12');
  assert.deepEqual(
    lines.map((l) => [l.category.id, l.spent, l.percent]),
    [
      ['fuel', 30000, 120],
      ['food', 5000, 10],
    ],
  );
});

test('categorias próprias: criar, excluir manda lançamentos para Outros, fixas ficam', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking' }],
    categories: [
      { id: 'pets', label: 'Pets', color: '#123456', kind: 'expense' },
      { id: 'church', label: 'Igreja', color: 'invalid', kind: 'expense' },
    ],
    transactions: [{ id: 'a', kind: 'expense', amount: 100, date: '2026-12-02', accountId: 'bank', category: 'pets' }],
    budgets: { pets: 1000 },
  });
  assert.deepEqual(
    f.categories.map((c) => c.id),
    ['pets', 'church', 'other', 'other-income'],
  );
  assert.equal(f.categories[1]!.color, '#b5b5b5');
  removeCategory(f, 'pets');
  assert.equal(f.transactions[0]!.category, 'other');
  assert.deepEqual(f.budgets, {});
  removeCategory(f, 'other');
  assert.ok(f.categories.some((c) => c.id === 'other'));
});

test('conta principal é única e aparece primeiro', () => {
  const f = normalizeFinance({
    accounts: [
      { id: 'a', name: 'Itaú', kind: 'checking' },
      { id: 'b', name: 'Nubank', kind: 'checking', primary: true },
      { id: 'c', name: 'Carteira', kind: 'cash', primary: true },
      { id: 'd', name: 'Cartão', kind: 'credit', primary: true },
    ],
  });
  assert.deepEqual(
    f.accounts.map((a) => a.primary),
    [false, true, false, false],
  );
  assert.equal(mainAccount(f)!.id, 'b');
  f.accounts[1]!.primary = false;
  assert.equal(mainAccount(f)!.id, 'a');
});

test('conta e dívida sem data: não vencem nem aparecem como atrasadas, e pagar não fecha a mensal', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 }],
    bills: [
      { id: 'gym', title: 'Academia', amount: 9000, monthly: true, category: 'health' },
      { id: 'tio', kind: 'debt', title: 'Tio', total: 50000, category: 'debts' },
    ],
  });
  const [gym, tio] = f.bills;
  assert.equal(gym!.dueDate, '');
  assert.equal(dueState(gym!.dueDate, '2026-12-12'), 'none');
  assert.deepEqual(
    upcomingBills(f, '2026-12-12', 30).filter((d) => d.billId),
    [],
  );
  payBill(f, gym!, { accountId: 'bank', amount: 9000, date: '2026-12-12' }, id);
  assert.equal(billOpen(f, gym!), true, 'mensal sem data continua aberta');
  payBill(f, tio!, { accountId: 'bank', amount: 50000, date: '2026-12-12' }, id);
  assert.equal(billOpen(f, tio!), false, 'dívida quitada fecha');
});

test('fatura variável já paga no mês: avança sem lançar e não duplica', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 }],
    bills: [
      {
        id: 'nu',
        title: 'Fatura Nubank',
        amount: 0,
        variable: true,
        dueDate: '2026-12-10',
        monthly: true,
        notes: ' cartão roxo ',
      },
    ],
  });
  const [nu] = f.bills;
  assert.equal(nu!.notes, 'cartão roxo');
  advanceBill(f, nu!, '2026-12-12');
  assert.equal(nu!.dueDate, '2027-01-10');
  assert.equal(f.transactions.length, 0, 'só marcar não cria lançamento');
  assert.deepEqual(
    upcomingBills(f, '2026-12-12', 7).filter((d) => d.billId),
    [],
    'não nasce vencida',
  );
  payBill(f, nu!, { accountId: 'bank', amount: 187390, date: '2027-01-08' }, id);
  assert.equal(suggestedPayment(f, nu!), 187390, 'sugere o último valor pago');
});

test('dívida parcelada separa total, já pago e parcela; os três números do mês não se misturam', () => {
  const f = normalizeFinance({
    accounts: [
      { id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 },
      {
        id: 'car',
        name: 'Carro',
        kind: 'loan',
        installmentAmount: 80000,
        installments: 10,
        paidBefore: 8,
        firstDueDate: '2026-01-15',
      },
    ],
    bills: [
      {
        id: 'mae',
        kind: 'debt',
        title: 'Mãe',
        total: 300000,
        paidBefore: 100000,
        amount: 25000,
        dueDate: '2026-12-20',
        monthly: true,
      },
      { id: 'tio', kind: 'debt', title: 'Tio sem parcela', total: 500000, monthly: true },
      { id: 'luz', title: 'Luz', amount: 18000, dueDate: '2026-12-15', monthly: true },
      { id: 'ago', title: 'Fora do mês', amount: 99999, dueDate: '2027-01-02', monthly: true },
    ],
  });
  const mae = f.bills[0]!;
  const status = debtStatus(f, mae, '2026-12-12');
  assert.deepEqual([status.paid, status.remaining], [100000, 200000]);
  const dues = monthDues(f, '2026-12', '2026-12-12');
  assert.equal(
    dues.installments,
    25000 + 80000,
    'parcela da dívida + do financiamento; dívida sem parcela não presume quitação',
  );
  assert.equal(dues.bills, 18000);
  assert.equal(dues.debtTotal, 200000 + 500000 + 160000);
});

test('"Saiu no mês" é a soma auditável dos lançamentos, com fatura grande e gastos pequenos', () => {
  const f = normalizeFinance({
    accounts: [
      { id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 1000000 },
      { id: 'card', name: 'Cartão', kind: 'credit', limit: 900000, closingDay: 5, dueDay: 12 },
    ],
    transactions: [
      tx({ kind: 'expense', amount: 187390, date: '2026-12-10', accountId: 'bank', category: 'bills' }),
      tx({ kind: 'expense', amount: 1250, date: '2026-12-03', accountId: 'bank' }),
      tx({ kind: 'expense', amount: 990, date: '2026-12-04', accountId: 'card' }),
      tx({ kind: 'expense', amount: 3333, date: '2026-12-31', accountId: 'card' }),
      tx({ kind: 'income', amount: 500, date: '2026-12-05', accountId: 'card' }),
      tx({ kind: 'transfer', amount: 120000, date: '2026-12-12', accountId: 'bank', toAccountId: 'card' }),
      tx({ kind: 'expense', amount: 77777, date: '2026-11-30', accountId: 'bank' }),
    ],
  });
  const s = monthSummary(f, '2026-12');
  const listed = f.transactions
    .filter((t) => t.date.startsWith('2026-12') && t.kind === 'expense')
    .reduce((a, t) => a + t.amount, 0);
  assert.equal(s.spent, listed);
  assert.equal(s.spent, 187390 + 1250 + 990 + 3333);
  assert.equal(s.refunds, 500);
  assert.equal(s.expenses, s.spent - s.refunds);
  assert.equal(s.moved, 120000);
  assert.equal(
    s.byCategory.reduce((a, c) => a + c.amount, 0),
    s.spent,
    'categorias fecham com o total',
  );
});

test('linha calma de dinheiro na Hoje: disponível e próxima conta, alerta só hoje ou atrasada', () => {
  const today = '2026-12-14';
  assert.equal(moneyLine(normalizeFinance({}), today), null, 'sem dados, sem linha');
  const finance = normalizeFinance({
    accounts: [{ id: 'a1', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 150000 }],
    bills: [
      { id: 'b1', kind: 'bill', title: 'Luz', amount: 12000, dueDate: '2026-12-18', monthly: true },
      { id: 'b2', kind: 'bill', title: 'Internet', amount: 9990, dueDate: '2026-12-20', monthly: true },
    ],
  });
  const line = moneyLine(finance, today)!;
  assert.equal(line.available, 150000);
  assert.equal(line.next?.title, 'Luz');
  assert.equal(line.alert, false);
  assert.equal(moneyLine(finance, '2026-12-18')!.alert, true, 'vence hoje');
  assert.equal(moneyLine(finance, '2026-12-19')!.alert, true, 'Luz atrasada');
});

test('planejamento: "restam" é limite menos gasto e fica negativo ("passou") quando estoura', () => {
  const f = normalizeFinance({
    accounts: [{ id: 'bank', name: 'Banco', kind: 'checking' }],
    transactions: [
      { id: 'a', kind: 'expense', amount: 62000, date: '2026-12-02', accountId: 'bank', category: 'food' },
      { id: 'b', kind: 'expense', amount: 4550, date: '2026-12-03', accountId: 'bank', category: 'transport' },
      { id: 'c', kind: 'expense', amount: 9999, date: '2026-11-30', accountId: 'bank', category: 'transport' },
    ],
    budgets: { food: 50000, transport: 20000 },
  });
  const lines = budgetStatus(f, '2026-12');
  assert.deepEqual(
    lines.map((l) => [l.category.id, l.left]),
    [
      ['food', -12000],
      ['transport', 15450],
    ],
  );
  // Dados antigos sem orçamento continuam funcionando: nenhuma linha.
  assert.deepEqual(budgetStatus(normalizeFinance({ accounts: [] }), '2026-12'), []);
});

test('lançamentos agrupados por dia com rótulo e total do dia', () => {
  const list = [
    tx({ kind: 'expense', amount: 3000, date: '2026-12-14', accountId: 'bank' }),
    tx({ kind: 'income', amount: 500000, date: '2026-12-15', accountId: 'bank' }),
    tx({ kind: 'expense', amount: 2500, date: '2026-12-15', accountId: 'bank' }),
    tx({ kind: 'transfer', amount: 9000, date: '2026-12-15', accountId: 'bank', toAccountId: 'card' }),
    tx({ kind: 'expense', amount: 1000, date: '2026-12-08', accountId: 'bank' }),
  ];
  const days = groupByDay(list, '2026-12-15');
  assert.deepEqual(
    days.map((d) => [d.label, d.total, d.items.length]),
    [
      ['Hoje', 497500, 3],
      ['Ontem', -3000, 1],
      ['ter, 8 dez', -1000, 1],
    ],
  );
  assert.equal(dayLabel('2025-12-12', '2026-12-15'), 'sex, 12 dez 2025');
});

test('Pix identificado pela descrição: recebido na receita, enviado na despesa', () => {
  assert.equal(pixLabel({ kind: 'income', description: 'Pix da Ana' }), 'Pix recebido');
  assert.equal(pixLabel({ kind: 'expense', description: 'PIX aluguel' }), 'Pix enviado');
  assert.equal(pixLabel({ kind: 'expense', description: 'Mercado' }), '');
  assert.equal(pixLabel({ kind: 'expense', description: 'Pixel 9' }), '');
});

test('cartão: fatura aberta, limite disponível e fechamento', () => {
  const f = normalizeFinance({
    accounts: [
      { id: 'bank', name: 'Banco', kind: 'checking', openingBalance: 100000 },
      { id: 'card', name: 'Cartão', kind: 'credit', limit: 200000, closingDay: 20, dueDay: 28 },
    ],
    transactions: [
      { id: 'a', kind: 'expense', amount: 30000, date: '2026-12-05', accountId: 'card', category: 'food' },
      { id: 'b', kind: 'expense', amount: 12000, date: '2026-12-21', accountId: 'card', category: 'food' },
    ],
  });
  const card = f.accounts[1]!;
  const status = cardStatus(f, card, '2026-12-15');
  assert.equal(status.open.closing, '2026-12-20');
  assert.equal(status.open.due, '2026-12-28');
  assert.equal(status.open.total, 30000);
  assert.equal(status.used, 42000);
  assert.equal(status.available, 158000);
  // Cartão antigo sem limite: nada quebra, disponível fica zero.
  const old = normalizeFinance({ accounts: [{ id: 'c', name: 'Velho', kind: 'credit' }] });
  assert.equal(cardStatus(old, old.accounts[0]!, '2026-12-15').available, 0);
  assert.equal(old.accounts[0]!.closingDay, 1);
});
