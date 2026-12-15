// Today screen: habits, suggestions to fill the day and the money summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey } from '../src/core/dates.ts';
import { blankTask } from '../src/core/workspace.ts';
import { open, tick } from './helpers/browser.js';

const today = dateKey();

test('cria hábito, marca hoje, mostra a sequência e desfaz', async (t) => {
  const app = await open(t);
  await app.go('#today');
  app.$('.habits-panel [data-action="habit-new"]').click();
  assert.equal(app.$('#habit-dialog').open, true);
  const form = app.$('#habit-form');
  form.elements.namedItem('title').value = 'Bíblia';
  app.submit('#habit-form');
  assert.equal(app.data().habits.length, 1);
  assert.deepEqual(app.data().habits[0].days, []);

  app.$('[data-action="habit-toggle"]').click();
  assert.deepEqual(app.data().habits[0].log, [today]);
  assert.match(app.text('.habits-panel'), /1\/1/);
  assert.equal(app.$('.habit-streak').textContent.trim(), '1');
  assert.equal(app.$('[data-action="habit-toggle"]').getAttribute('aria-pressed'), 'true');

  app.$('[data-action="habit-toggle"]').click();
  assert.deepEqual(app.data().habits[0].log, []);
});

test('tarefa vira hábito com os dias da repetição', async (t) => {
  const task = { ...blankTask({ title: 'Treino', date: today }), repeat: 'weekly', repeatDays: [1, 3, 5] };
  const app = await open(t, { tasks: [task] });
  await app.go('#today');
  app.$(`[data-action="edit-task"][data-id="${task.id}"]`).click();
  app.$('#entity-habit').click();
  assert.equal(app.$('#habit-dialog').open, true);
  const checked = [...app.$('#habit-form').querySelectorAll('[name="days"]:checked')].map((b) => Number(b.value));
  assert.deepEqual(checked, [1, 3, 5]);
  app.submit('#habit-form');
  const data = app.data();
  assert.equal(data.tasks.length, 0);
  assert.deepEqual([data.habits[0].title, data.habits[0].days], ['Treino', [1, 3, 5]]);
  app.$('#toast button').click();
  assert.equal(app.data().tasks.length, 1);
  assert.equal(app.data().habits.length, 0);
});

test('dia vazio recebe sugestões e traz para hoje', async (t) => {
  const soon = blankTask({ title: 'Entregar trabalho', date: addDays(today, 2) });
  const app = await open(t, { tasks: [soon] });
  await app.go('#today');
  assert.match(app.text('.suggestions'), /Entregar trabalho/);
  assert.match(app.text('.suggestions'), /Vence em 2 dias/);
  app.$(`.suggestions [data-action="plan-today"][data-id="${soon.id}"]`).click();
  assert.equal(app.data().tasks[0].date, today);
  app.$('#toast button').click();
  assert.equal(app.data().tasks[0].date, addDays(today, 2));
  app.$('.suggestions [data-action="plan-all"]').click();
  assert.equal(app.data().tasks[0].date, today);
});

test('resumo do dinheiro na Hoje: saldo só no topo, entradas e contas vencendo', async (t) => {
  const app = await open(t, {
    finance: {
      accounts: [
        { id: 'a1', name: 'Carteira', kind: 'cash', color: 'green', openingBalance: 1000 },
        { id: 'a2', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 250000, primary: true },
      ],
      transactions: [
        {
          id: 't1',
          kind: 'income',
          accountId: 'a2',
          amount: 100000,
          date: today,
          description: 'Salário',
          category: 'salary',
        },
      ],
      bills: [{ id: 'b1', kind: 'bill', title: 'Internet', amount: 9990, dueDate: today, monthly: true }],
    },
  });
  await app.go('#today');
  const panel = app.text('.money-today');
  // The balance lives only in the top line; the panel does not repeat it.
  assert.match(app.text('.money-line'), /Disponível\s*R\$\s3\.510,00/);
  assert.doesNotMatch(panel, /disponível/i);
  assert.match(panel, /Entrou no mês/);
  assert.match(panel, /1\.000,00/);
  assert.match(panel, /Internet/);
  assert.ok(app.$('.money-today [data-action="finance-pay-bill"][data-id="b1"]'));
});

test('Hoje minimalista: só as 3 tarefas que importam, com "ver todas"', async (t) => {
  const tasks = ['Um', 'Dois', 'Três', 'Quatro', 'Cinco'].map((title, i) => ({ id: 't' + i, title, date: today }));
  const app = await open(t, { tasks });
  await app.go('#today');
  assert.equal(app.$$('.day-results [data-task-row]').length, 3);
  app.$('[data-action="day-all"]').click();
  assert.equal(app.$$('.day-results [data-task-row]').length, 5);
  assert.equal(app.$('.voice-button'), null, 'sem o botão de voz grande no meio da Hoje');
  assert.doesNotMatch(app.text('.today-main'), /Diga “adicionar tarefa”/);
});

test('o canguru no topo abre o painel com Falar e Escrever; Esc e toque fora fecham', async (t) => {
  const app = await open(t);
  await app.go('#today');
  const top = app.$('#joey-open');
  assert.equal(top.getAttribute('aria-label'), 'Falar ou escrever para o Joey');
  top.click();
  const panel = app.$('#joey-panel');
  assert.equal(panel.open, true);
  assert.equal(app.w.document.activeElement, app.$('#joey-speak'), 'foco vai para o painel');
  assert.match(app.text('#joey-panel'), /Falar/);
  assert.match(app.text('#joey-panel'), /Escrever/);
  assert.match(app.text('#joey-panel'), /Conversar com o Joey/);
  // Esc: <dialog> aberto com showModal fecha sozinho no navegador.
  assert.equal(panel.tagName, 'DIALOG');
  panel.dispatchEvent(new app.w.MouseEvent('click', { bubbles: true }));
  assert.equal(panel.open, false, 'toque fora (no fundo) fecha');
  top.click();
  app.$('#assistant-open').click();
  assert.equal(panel.open, false);
  assert.equal(app.$('#assistant-dialog').open, true, '"Conversar com o Joey" abre o assistente');
});

test('"Escrever" no painel cria tarefa com hora, fecha e confirma', async (t) => {
  const app = await open(t);
  await app.go('#today');
  app.$('#joey-open').click();
  assert.equal(app.$('#voice-form').hidden, true);
  app.$('#joey-write').click();
  assert.equal(app.$('#voice-form').hidden, false);
  assert.equal(app.w.document.activeElement, app.$('#voice-text'));
  app.input('#voice-text', 'lembrete às 15h ligar para o médico');
  app.submit('#voice-form');
  await tick();
  const task = app.data().tasks.at(-1);
  assert.equal(task.title, 'Ligar para o médico');
  assert.equal(task.date, today);
  assert.equal(task.time, '15:00');
  assert.equal(app.$('#joey-panel').open, false, 'fecha após criar');
  assert.match(app.text('#toast'), /Joey criou: Ligar para o médico/);
  assert.match(app.text('.day-results'), /Ligar para o médico/);
});

test('sem reconhecimento de voz, "Falar" leva ao "Escrever"', async (t) => {
  const app = await open(t);
  await app.go('#today');
  app.$('#joey-open').click();
  app.$('#joey-speak').click();
  assert.equal(app.$('#voice-form').hidden, false);
  assert.match(app.text('#joey-status'), /não reconhece voz/);
});

test('com reconhecimento de voz, o que foi dito vira tarefa pelo mesmo caminho', async (t) => {
  const app = await open(t);
  await app.go('#today');
  let instance;
  app.w.webkitSpeechRecognition = class {
    constructor() {
      instance = this;
    }
    start() {}
    stop() {}
  };
  app.$('#joey-open').click();
  app.$('#joey-speak').click();
  assert.equal(instance.lang, 'pt-BR');
  assert.equal(app.$('#joey-speak').getAttribute('aria-pressed'), 'true');
  instance.onresult({ results: [[{ transcript: 'adicionar tarefa pagar luz amanhã às 9h' }]] });
  instance.onend();
  await tick();
  const task = app.data().tasks.at(-1);
  assert.equal(task.title, 'Pagar luz');
  assert.equal(task.date, addDays(today, 1));
  assert.equal(task.time, '09:00');
  assert.equal(app.$('#joey-speak').getAttribute('aria-pressed'), 'false');
  assert.equal(app.$('#joey-panel').open, false);
  assert.match(app.text('#toast'), /Joey criou: Pagar luz/);
});

test('erro de microfone mostra a mensagem em português e abre o "Escrever"', async (t) => {
  const app = await open(t);
  await app.go('#today');
  let instance;
  app.w.webkitSpeechRecognition = class {
    constructor() {
      instance = this;
    }
    start() {}
    stop() {}
  };
  app.$('#joey-open').click();
  app.$('#joey-speak').click();
  instance.onerror({ error: 'not-allowed' });
  instance.onend();
  assert.match(app.text('#joey-status'), /Sem permissão para o microfone/);
  assert.equal(app.$('#voice-form').hidden, false);
  assert.equal(app.$('#joey-panel').open, true);
  assert.equal(app.data().tasks.length, 0);
});

test('linha calma de dinheiro na Hoje: some sem dados, vermelha só quando vence hoje', async (t) => {
  const empty = await open(t);
  await empty.go('#today');
  assert.equal(empty.$('.money-line'), null);

  const app = await open(t, {
    finance: {
      accounts: [{ id: 'a1', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 120000 }],
      bills: [{ id: 'b1', kind: 'bill', title: 'Aluguel', amount: 90000, dueDate: addDays(today, 3), monthly: true }],
    },
  });
  await app.go('#today');
  assert.match(app.text('.money-line'), /Disponível\s*R\$\s1\.200,00\s*Próxima conta: Aluguel dia/);
  assert.equal(app.$('.money-line .money-line-alert'), null);

  const due = await open(t, {
    finance: {
      accounts: [],
      bills: [{ id: 'b2', kind: 'bill', title: 'Luz', amount: 9000, dueDate: today, monthly: true }],
    },
  });
  await due.go('#today');
  assert.equal(due.text('.money-line').trim(), 'Próxima conta: Luz hoje');
  assert.ok(due.$('.money-line .money-line-alert'), 'vence hoje: em vermelho');
});

test('“Mais do seu dia” fica sempre aberto e o painel de dinheiro mostra a mesma conta atrasada do topo', async (t) => {
  const app = await open(t, {
    finance: {
      accounts: [{ id: 'a1', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 120000 }],
      bills: [
        { id: 'b0', kind: 'bill', title: 'Aluguel', amount: 90000, dueDate: addDays(today, -2), monthly: true },
        { id: 'b1', kind: 'bill', title: 'Luz', amount: 9000, dueDate: addDays(today, 5), monthly: true },
      ],
    },
  });
  await app.go('#today');
  assert.equal(app.$('details.today-more'), null, 'sem recolher');
  assert.match(app.text('.today-more'), /Mais do seu dia/);
  assert.ok(app.$('.today-more .habits-panel'), 'conteúdo visível sem abrir');
  assert.match(app.text('.money-line'), /Aluguel atrasada/);
  assert.ok(app.$('.money-line .money-line-alert'));
  // The panel lists the same late bill (single source: billsForToday).
  assert.match(app.text('.money-today'), /Aluguel/);
  assert.doesNotMatch(app.text('.money-today'), /Nenhum vencimento/);
});
