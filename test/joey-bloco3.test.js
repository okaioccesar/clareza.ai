// Pedido 030, bloco 3: modo rua, resumo da noite e cadastro de 1 minuto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey } from '../src/core/dates.ts';
import { isNightTime, nightHour, nightSpeech, nightSummary, planTomorrow } from '../src/core/night.ts';
import { firstSetup, undoSetup } from '../src/core/setup.ts';
import { undoJoey, logJoey } from '../src/core/joey-log.ts';
import { normalize } from '../src/core/workspace.ts';
import { money } from '../src/core/finance.ts';
import { open, tick } from './helpers/browser.js';

const today = dateKey();
const yesterday = addDays(today, -1);
const tomorrow = addDays(today, 1);
const at = (hour) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d;
};
const tx = (id, kind, amount, date = today) => ({
  id,
  kind,
  amount,
  date,
  description: id,
  category: kind === 'income' ? 'other-income' : 'other',
  accountId: 'c',
});
const ACCOUNT = { id: 'c', name: 'Conta', kind: 'checking' };

// ——— Núcleo ———

test('resumo da noite: horário padrão 19h, configurável e desligável', () => {
  assert.equal(nightHour(null), 19);
  assert.equal(nightHour('21'), 21);
  assert.equal(nightHour('off'), null);
  assert.equal(nightHour('lixo'), 19);
  assert.equal(isNightTime(null, at(18)), false);
  assert.equal(isNightTime(null, at(19)), true);
  assert.equal(isNightTime('off', at(23)), false);
});

test('resumo da noite: concluídas, o que ficou e dinheiro do dia; planejar amanhã é desfeito pelo histórico', () => {
  const w = normalize({
    tasks: [
      { id: 'a', title: 'Feita', date: today, done: true, status: 'done', completedAt: new Date().toISOString() },
      { id: 'b', title: 'Hoje', date: today, priority: 'high' },
      { id: 'c', title: 'Atrasada', date: yesterday },
      { id: 'd', title: 'Amanhã', date: tomorrow },
      { id: 'e', title: 'Sem data' },
    ],
    finance: {
      accounts: [ACCOUNT],
      transactions: [tx('t1', 'income', 10000), tx('t2', 'expense', 2500), tx('t3', 'expense', 999, yesterday)],
    },
  });
  const s = nightSummary(w, today);
  assert.deepEqual(
    s.done.map((t) => t.id),
    ['a'],
  );
  assert.deepEqual(s.left.map((t) => t.id).sort(), ['b', 'c']);
  assert.equal(s.income, 10000);
  assert.equal(s.expenses, 2500);
  assert.match(nightSpeech(s, money), /^Fechei seu dia: você concluiu 1 tarefa, 2 tarefas ficaram em aberto, entrou/);

  const changes = planTomorrow(w, today);
  logJoey(w, { kind: 'plan', source: 'texto', label: 'x', changes }, 'log1');
  const date = (id) => w.tasks.find((t) => t.id === id).date;
  assert.equal(date('b'), tomorrow);
  assert.equal(date('c'), tomorrow);
  assert.equal(date('e'), '', 'sem data continua sem data');
  assert.ok(undoJoey(w, 'log1'));
  assert.equal(date('b'), today);
  assert.equal(date('c'), yesterday);
  assert.equal(w.tasks.find((t) => t.id === 'b').priority, 'high');
});

test('cadastro: cria só o que foi escolhido, sem conta duplicada, e desfaz tudo', () => {
  const w = normalize({ tasks: [] });
  const result = firstSetup(w, { focus: ['tarefas'], balance: null, income: null }, money, today);
  assert.equal(w.tasks.length, 1);
  assert.equal(w.habits.length, 0);
  assert.equal(w.finance.accounts.length, 0, 'sem dinheiro, sem conta');
  undoSetup(w, result);
  assert.equal(w.tasks.length, 0);

  const withMoney = normalize({ tasks: [], finance: { accounts: [ACCOUNT] } });
  firstSetup(withMoney, { focus: ['dinheiro'], balance: 5000, income: null }, money, today);
  assert.equal(withMoney.finance.accounts.length, 1, 'não cria segunda conta');
  // Saved format unchanged: everything normalizes back the same.
  assert.deepEqual(normalize(JSON.parse(JSON.stringify(w))), w);
});

// ——— Interface ———

test('modo rua: sem botão na Hoje, aberto pelo canguru, tela simples com a próxima tarefa, concluir com desfazer, lembrado e sair', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Entregar pedido 12', date: today, time: '14:00' },
      { id: 'b', title: 'Abastecer', date: today, time: '16:00' },
    ],
  });
  await app.go('#today');
  assert.equal(app.$('.today-hero [data-street-toggle]'), null, 'Hoje sem botão de modo rua (Pedido 040)');
  app.$('#joey-open').click();
  app.$('#joey-panel [data-street-toggle="on"]').click();
  assert.ok(app.w.document.body.classList.contains('street-mode'));
  assert.equal(app.w.localStorage.getItem('joey.modoRua'), '1');
  assert.equal(app.text('#street-next'), 'Entregar pedido 12');
  assert.match(app.text('.street-when'), /14:00/);
  const labels = app.$$('.street-button').map((b) => b.textContent.trim());
  assert.deepEqual(labels, ['Falar', 'Concluir esta tarefa', 'Lançar gasto', 'Sair do modo rua']);
  assert.equal(app.$('.today-hero'), null, 'a Hoje completa sai da tela');

  app.$('[data-street="done"]').click();
  assert.equal(app.data().tasks.find((x) => x.id === 'a').done, true);
  assert.equal(app.text('#street-next'), 'Abastecer');
  app.$('#toast button').click();
  assert.equal(app.data().tasks.find((x) => x.id === 'a').done, false);
  assert.equal(app.text('#street-next'), 'Entregar pedido 12');

  // Navigating keeps the street screen until the person leaves it.
  await app.go('#week');
  assert.ok(app.$('.street'));

  app.$('[data-street="speak"]').click();
  assert.equal(app.$('#joey-panel').open, true, 'Falar abre o Joey');
  app.$('#joey-panel').close();

  app.$('[data-street="exit"]').click();
  assert.equal(app.w.document.body.classList.contains('street-mode'), false);
  assert.equal(app.w.localStorage.getItem('joey.modoRua'), '0');
  assert.equal(app.$('.street'), null);
});

test('modo rua: lembrado ao abrir de novo e ativável pelo menu do canguru', async (t) => {
  const app = await open(t, {}, { beforeStart: (w) => w.localStorage.setItem('joey.modoRua', '1') });
  await tick();
  assert.ok(app.$('.street'), 'abre direto no modo rua');
  assert.equal(app.text('#street-next'), 'Nada pendente para hoje.');
  assert.equal(app.$('[data-street="done"]').disabled, true);
  app.$('[data-street="exit"]').click();
  app.$('#joey-open').click();
  app.$('#joey-panel [data-street-toggle="on"]').click();
  assert.equal(app.$('#joey-panel').open, false);
  assert.ok(app.$('.street'));
});

test('modo rua: Lançar gasto abre o lançamento de saída', async (t) => {
  const app = await open(
    t,
    { finance: { accounts: [ACCOUNT] } },
    {
      beforeStart: (w) => w.localStorage.setItem('joey.modoRua', '1'),
    },
  );
  await tick();
  app.$('[data-street="money"]').click();
  assert.equal(app.$('#money-dialog').open, true);
  assert.equal(app.$('[name="txKind"]:checked').value, 'expense');
});

test('resumo da noite: cartão na Hoje, planejar amanhã com confirmação e desfazer, e Ouvir', async (t) => {
  const spoken = [];
  const app = await open(
    t,
    {
      tasks: [
        { id: 'a', title: 'Feita', date: today, done: true, status: 'done', completedAt: new Date().toISOString() },
        { id: 'b', title: 'Ligar para o cliente', date: today },
        { id: 'c', title: 'Pagar boleto', date: yesterday },
      ],
      finance: { accounts: [ACCOUNT], transactions: [tx('t1', 'income', 12000), tx('t2', 'expense', 2000)] },
    },
    {
      beforeStart(w) {
        w.localStorage.setItem('joey.resumoNoite', '0');
        w.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        w.speechSynthesis = { cancel() {}, getVoices: () => [], speak: (u) => spoken.push(u.text) };
      },
    },
  );
  await app.go('#today');
  const card = () => app.$('.night-card');
  assert.ok(card(), 'cartão aparece depois do horário');
  const stats = app.$$('.night-stats dd').map((d) => d.textContent.trim());
  assert.equal(stats[0], '1');
  assert.equal(stats[1], '2');
  assert.match(stats[2], /\+R\$\s100,00/);
  assert.match(app.text('.night-left'), /Ligar para o cliente/);

  app.$('[data-night="speak"]').click();
  assert.match(spoken[0], /^Fechei seu dia/);

  app.$('[data-night="plan"]').click();
  assert.match(app.text('.night-confirm'), /Levar 2 tarefas para amanhã\?/);
  assert.equal(app.data().tasks.find((x) => x.id === 'b').date, today, 'nada muda antes de confirmar');
  app.$('[data-night="confirm"]').click();
  const date = (id) => app.data().tasks.find((x) => x.id === id).date;
  assert.equal(date('b'), tomorrow);
  assert.equal(date('c'), tomorrow);
  assert.match(app.text('.night-clear'), /Amanhã começa limpo/);
  assert.equal(app.data().joeyLog.at(-1).kind, 'plan');
  app.$('#toast button').click();
  assert.equal(date('b'), today);
  assert.equal(date('c'), yesterday);
});

test('resumo da noite: escondido antes do horário e desligável em Preferências', async (t) => {
  const app = await open(
    t,
    { tasks: [{ id: 'b', title: 'X', date: today }] },
    {
      beforeStart: (w) => w.localStorage.setItem('joey.resumoNoite', '0'),
    },
  );
  await app.go('#today');
  assert.ok(app.$('.night-card'));
  assert.ok(app.$('#night-hour'), 'horário em Preferências → Joey e voz');
  app.change('#night-hour', 'off');
  assert.equal(app.w.localStorage.getItem('joey.resumoNoite'), 'off');
  assert.equal(app.$('.night-card'), null);
});
