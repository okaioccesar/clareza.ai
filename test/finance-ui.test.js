// Finance screen: accounts, card purchases in installments, payments and undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey } from '../src/core/dates.ts';
import { open } from './helpers/browser.js';

const today = dateKey();

const checking = {
  id: 'acc-bank',
  name: 'Banco',
  kind: 'checking',
  color: 'blue',
  openingBalance: 500000,
};
const card = {
  id: 'acc-card',
  name: 'Roxinho',
  kind: 'credit',
  color: 'purple',
  limit: 300000,
  closingDay: 5,
  dueDay: 12,
};

function fill(app, values) {
  for (const [name, value] of Object.entries(values)) {
    const element = app.$('#money-form').elements.namedItem(name);
    element.value = value;
    element.dispatchEvent(new app.w.Event('input', { bubbles: true }));
  }
}

test('lista vazia oferece começar e cria cartão com lembrete mensal nas tarefas', async (t) => {
  const app = await open(t);
  await app.go('#finance');
  assert.match(app.text('.finance-start'), /Comece cadastrando/);
  app.$('.finance-start [data-kind="credit"]').click();
  assert.equal(app.$('#money-dialog').open, true);
  assert.equal(app.$('[name="kind"]:checked').value, 'credit');
  fill(app, { name: 'Nubank', limit: '2.500,00', closingDay: '5', dueDay: '12' });
  app.submit('#money-form');

  const { finance, tasks } = app.data();
  assert.equal(finance.accounts.length, 1);
  const [account] = finance.accounts;
  assert.deepEqual([account.kind, account.limit, account.closingDay, account.dueDay], ['credit', 250000, 5, 12]);
  assert.equal(tasks.length, 1);
  assert.match(tasks[0].title, /Pagar fatura do Nubank/);
  assert.equal(tasks[0].repeat, 'monthly');
  assert.equal(tasks[0].date.slice(-2), '12');
  assert.match(app.text('.accounts-grid'), /Nubank/);
  assert.match(app.text('.accounts-grid'), /R\$\s2\.500,00/);
});

test('valor inválido mostra erro e não salva', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('#quick-create').click();
  fill(app, { amount: 'abc' });
  app.submit('#money-form');
  assert.equal(app.$('#money-dialog').open, true);
  assert.match(app.text('#money-message'), /Valor/);
  assert.equal(app.data().finance.transactions.length, 0);
});

test('compra parcelada no cartão gera parcelas, usa o limite e exclui o grupo com desfazer', async (t) => {
  const app = await open(t, { finance: { accounts: [checking, card], transactions: [] } });
  await app.go('#finance');
  app.$('#quick-create').click();
  app.change(app.$('[name="accountId"]'), card.id);
  assert.ok(app.$('[name="installments"]'), 'parcelas aparecem para cartão');
  fill(app, { amount: '1000', description: 'Geladeira' });
  app.change(app.$('[name="installments"]'), '3');
  assert.match(app.text('#money-hint'), /3x de R\$\s333,33/);
  app.submit('#money-form');

  let txs = app.data().finance.transactions;
  assert.equal(txs.length, 3);
  assert.deepEqual(
    txs.map((t) => t.amount),
    [33334, 33333, 33333],
  );
  assert.equal(new Set(txs.map((t) => t.group)).size, 1);
  assert.match(app.text('.account-tile.purple'), /Usado R\$\s1\.000,00 de R\$\s3\.000,00/);
  assert.match(app.text('.account-tile.purple'), /Disponível R\$\s2\.000,00/);

  app.$(`[data-action="finance-edit-tx"][data-id="${txs[0].id}"]`).click();
  assert.match(app.text('#money-delete'), /3 parcelas/);
  app.$('#money-delete').click();
  assert.equal(app.data().finance.transactions.length, 0);
  app.$('#toast button').click();
  assert.equal(app.data().finance.transactions.length, 3);
});

test('pagar fatura abre transferência já preenchida e reduz o saldo da conta', async (t) => {
  const purchase = {
    id: 'tx-1',
    kind: 'expense',
    amount: 12000,
    date: today,
    description: 'Mercado',
    category: 'food',
    accountId: card.id,
    createdAt: new Date().toISOString(),
  };
  const app = await open(t, { finance: { accounts: [checking, card], transactions: [purchase] } });
  await app.go('#finance');
  app.$(`[data-action="finance-pay-card"][data-id="${card.id}"]`).click();
  assert.equal(app.$('[name="txKind"]:checked').value, 'transfer');
  assert.equal(app.$('[name="amount"]').value, '120,00');
  assert.equal(app.$('[name="toAccountId"]').value, card.id);
  app.submit('#money-form');

  const { transactions } = app.data().finance;
  assert.equal(transactions.length, 2);
  assert.match(app.text('.account-tile.blue'), /R\$\s4\.880,00/);
  assert.match(app.text('.account-tile.purple'), /Disponível R\$\s3\.000,00/);
});

test('receita entra no resumo do mês e o filtro por conta funciona', async (t) => {
  const cash = { id: 'acc-cash', name: 'Carteira', kind: 'cash', color: 'green', openingBalance: 5000 };
  const app = await open(t, { finance: { accounts: [checking, cash], transactions: [] } });
  await app.go('#finance');
  app.$('#quick-create').click();
  app.$('[name="txKind"][value="income"]').checked = true;
  app.change(app.$('[name="txKind"][value="income"]'));
  fill(app, { amount: '3.200,50', description: 'Salário' });
  app.submit('#money-form');
  assert.match(app.text('.finance-flow'), /Entrou\s*\+R\$\s3\.200,50/);

  app.$('[data-action="finance-filter"][data-id="acc-cash"]').click();
  assert.match(app.text('.finance-entries'), /Só Carteira/);
  assert.doesNotMatch(app.text('.finance-entries'), /Salário/);
});

test('conta a pagar mensal: cadastra, paga e vence no mês seguinte, com desfazer', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('[data-action="finance-new-bill"][data-kind="bill"]').click();
  fill(app, { title: 'Aluguel', amount: '1.500', dueDate: today });
  app.submit('#money-form');
  const [bill] = app.data().finance.bills;
  assert.equal(bill.monthly, true);
  assert.equal(bill.category, 'bills');
  assert.match(app.text('.bills'), /Aluguel/);
  assert.match(app.text('.bills'), /Vence hoje/);

  app.$(`[data-action="finance-pay-bill"][data-id="${bill.id}"]`).click();
  assert.equal(app.$('[name="amount"]').value, '1500,00');
  app.submit('#money-form');
  const after = app.data().finance;
  assert.equal(after.transactions.length, 1);
  assert.equal(after.transactions[0].billId, bill.id);
  assert.notEqual(after.bills[0].dueDate, today);
  app.$('#toast button').click();
  assert.equal(app.data().finance.transactions.length, 0);
  assert.equal(app.data().finance.bills[0].dueDate, today);
});

test('dívida com meta mostra quanto pagar por mês', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('[data-action="finance-new-bill"][data-kind="debt"]').click();
  assert.equal(app.$('[name="billKind"]:checked').value, 'debt');
  fill(app, { title: 'Cartão renegociado', total: '1.200', amount: '100', dueDate: today });
  assert.match(app.text('#money-hint'), /12 pagamentos/);
  app.submit('#money-form');
  assert.equal(app.data().finance.bills[0].kind, 'debt');
  assert.match(app.text('.debt-card'), /Falta R\$\s1\.200,00/);
});

test('orçamento e categorias próprias', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('[data-action="finance-categories"]').click();
  fill(app, { 'new-label': 'Pets' });
  app.submit('#money-form');
  const pets = app.data().finance.categories.find((c) => c.label === 'Pets');
  assert.ok(pets);
  app.$('[data-action="finance-budget"]').click();
  fill(app, { 'budget-fuel': '400', [`budget-${pets.id}`]: '150' });
  app.submit('#money-form');
  assert.deepEqual(app.data().finance.budgets, { fuel: 40000, [pets.id]: 15000 });
  assert.match(app.text('.budget-list'), /Combustível\s*restam R\$\s400,00/);
});

test('Dinheiro: topo com entrou e saiu, dias agrupados e Pix identificado', async (t) => {
  const tx = (id, kind, amount, description, category) => ({
    id,
    kind,
    amount,
    description,
    category,
    date: today,
    accountId: 'acc-bank',
    createdAt: id,
  });
  const app = await open(t, {
    finance: {
      accounts: [checking],
      transactions: [
        tx('t1', 'income', 80000, 'Pix da Ana', 'other-income'),
        tx('t2', 'expense', 5000, 'Mercado', 'food'),
      ],
      budgets: { food: 3000 },
    },
  });
  await app.go('#finance');
  assert.match(app.text('.finance-flow'), /Entrou\s*\+R\$\s800,00\s*Saiu\s*−R\$\s50,00/);
  assert.match(app.text('.tx-day h3'), /Hoje\s*\+R\$\s750,00/);
  assert.match(app.text('.tx-day'), /Pix recebido/);
  assert.match(app.text('.plan-panel'), /passou R\$\s20,00/);
});

test('marcar conta principal desmarca a outra', async (t) => {
  const other = { ...checking, id: 'acc-2', name: 'Inter', primary: true };
  const app = await open(t, { finance: { accounts: [checking, other], transactions: [] } });
  await app.go('#finance');
  app.$(`[data-action="finance-edit-account"][data-id="${checking.id}"]`).click();
  app.$('[name="primary"]').checked = true;
  app.submit('#money-form');
  assert.deepEqual(
    app.data().finance.accounts.map((a) => a.primary),
    [true, false],
  );
});

test('conta sem vencimento e fatura variável já paga no mês, sem lançamento duplicado', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('[data-action="finance-new-bill"][data-kind="bill"]').click();
  fill(app, { title: 'Academia', amount: '90', dueDate: '' });
  assert.match(app.text('#money-hint'), /Sem vencimento/);
  app.submit('#money-form');
  assert.equal(app.data().finance.bills[0].dueDate, '');
  assert.match(app.text('.column-side'), /Sem data/);

  app.$('[data-action="finance-new-bill"][data-kind="bill"]').click();
  fill(app, { title: 'Fatura Nubank', amount: '', dueDate: today, notes: 'cartão roxo' });
  app.$('[name="variable"]').checked = true;
  app.$('[name="alreadyPaid"]').checked = true;
  app.submit('#money-form');
  const fatura = app.data().finance.bills.find((b) => b.title === 'Fatura Nubank');
  assert.equal(fatura.variable, true);
  assert.notEqual(fatura.dueDate, today, 'passou para o mês seguinte');
  assert.equal(fatura.notes, 'cartão roxo');
  assert.equal(app.data().finance.transactions.length, 0);

  app.$(`[data-action="finance-pay-bill"][data-id="${fatura.id}"]`).click();
  app.$('[name="markOnly"]').checked = true;
  app.submit('#money-form');
  assert.equal(app.data().finance.transactions.length, 0, 'só marcar não lança de novo');
});

test('dívida mostra total, já pago e parcela separados', async (t) => {
  const app = await open(t, { finance: { accounts: [checking], transactions: [] } });
  await app.go('#finance');
  app.$('[data-action="finance-new-bill"][data-kind="debt"]').click();
  fill(app, { title: 'Mãe', total: '3.000', paidBefore: '1.000', amount: '1.000', dueDate: '' });
  assert.match(app.text('#money-hint'), /Falta R\$\s2\.000,00.*faltam 2 pagamentos/);
  fill(app, { amount: '2.000' });
  assert.match(app.text('#money-hint'), /falta 1 pagamento\./);
  app.submit('#money-form');
  const card = app.text('.debt-card');
  assert.match(card, /Total\s+R\$\s3\.000,00/);
  assert.match(card, /já pago\s+R\$\s1\.000,00/);
  assert.match(card, /parcela\s+R\$\s2\.000,00/);
  assert.match(app.text('.dues-summary'), /Em dívidas\s*R\$\s2\.000,00/);
});

test('Dinheiro v2: abre no saldo com a composição, duas entradas, lista única a pagar e gráficos recolhidos', async (t) => {
  const cash = { id: 'acc-cash', name: 'Carteira', kind: 'cash', color: 'green', openingBalance: 5000 };
  const tx = (id, kind, amount, description, category) => ({
    id,
    kind,
    amount,
    description,
    category,
    date: today,
    accountId: 'acc-bank',
    createdAt: id,
  });
  const app = await open(t, {
    finance: {
      accounts: [checking, cash],
      transactions: [
        tx('t1', 'income', 80000, 'Pix recebido do Leo', 'other-income'),
        tx('t2', 'expense', 5000, 'Pix feira', 'food'),
      ],
      bills: [
        { id: 'b1', kind: 'bill', title: 'Luz', amount: 18000, dueDate: today, monthly: true, category: 'bills' },
      ],
    },
  });
  await app.go('#finance');
  const view = app.$('#view');
  assert.equal(view.querySelector('.page-heading'), null, 'sem eyebrow, título e subtítulo');
  assert.equal(view.querySelector('.finance-main').firstElementChild.className, 'finance-hero');
  assert.match(app.text('.finance-composition'), /Banco R\$\s5\.750,00 · Espécie R\$\s50,00/);
  assert.equal(
    view.querySelectorAll('[data-action="finance-new-tx"]').length,
    0,
    'sem segundo “Novo lançamento” no meio',
  );
  assert.equal(app.$('#quick-create').dataset.action, 'finance-new-tx', 'o + do topo lança no Dinheiro');
  assert.equal(app.$('#quick-create').getAttribute('aria-label'), 'Novo lançamento');
  assert.doesNotMatch(app.text('#view'), /Saiu no mês =/);
  const rows = [...view.querySelectorAll('.tx-row')].map((r) => r.textContent.replace(/\s+/g, ' '));
  assert.doesNotMatch(
    rows.find((r) => r.includes('Leo')),
    /Pix recebido Outras/,
    'título já diz Pix recebido',
  );
  assert.match(
    rows.find((r) => r.includes('feira')),
    /Pix enviado/,
  );
  assert.equal(app.text('#view').match(/Luz/g).length, 1, 'a conta aparece uma vez só');
  assert.equal(view.querySelector('.finance-charts').open, false);
  await app.go('#today');
  assert.equal(app.$('#quick-create').dataset.action, 'new-task');
});
