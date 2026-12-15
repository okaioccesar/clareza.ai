// Pedido 030, item 1: Joey character states, "Joey criou" with undo, money confirmation card, history and voice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey } from '../src/core/dates.ts';
import { open, tick } from './helpers/browser.js';

const today = dateKey();
const BANK = { accounts: [{ id: 'b', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 100000 }] };

async function write(app, text) {
  app.$('#joey-open').click();
  app.$('#joey-write').click();
  app.input('#voice-text', text);
  app.submit('#voice-form');
  await tick();
}

function fakeSpeech(w) {
  const spoken = [];
  w.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  w.speechSynthesis = { cancel() {}, getVoices: () => [], speak: (u) => spoken.push(u) };
  return spoken;
}

test('personagem: cabeça do canguru com estados no topo, no painel e no assistente', async (t) => {
  const app = await open(t);
  await app.go('#today');
  const avatars = app.$$('[data-joey-avatar]');
  assert.ok(avatars.length >= 3);
  assert.ok(avatars.every((a) => a.dataset.state === 'idle' && a.querySelector('use[href="#brand-mark"]')));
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
  assert.equal(app.$('#joey-panel [data-joey-avatar]').dataset.state, 'listening');
  instance.onresult({ results: [[{ transcript: 'ligar para a Ana amanhã' }]] });
  instance.onend();
  await tick();
  assert.equal(app.$('#joey-open [data-joey-avatar]').dataset.state, 'confirming');
});

test('desfazer criação pelo Joey: toast "Joey criou" com Desfazer remove a tarefa', async (t) => {
  const app = await open(t);
  await app.go('#today');
  await write(app, 'pagar luz amanhã às 9h');
  assert.equal(app.data().tasks.length, 1);
  assert.match(app.text('#toast span'), /^Joey criou: Pagar luz · amanhã às 09:00\.$/);
  app.$('#toast button').click();
  assert.equal(app.data().tasks.length, 0);
  assert.equal(app.data().joeyLog[0].undone, true);
  assert.match(app.text('#toast'), /Desfeito/);
});

test('hábito criado pelo Joey também tem desfazer', async (t) => {
  const app = await open(t);
  await app.go('#today');
  await write(app, 'criar hábito beber água');
  assert.equal(app.data().habits[0].title, 'Beber água');
  assert.match(app.text('#toast'), /Joey criou: Hábito Beber água/);
  app.$('#toast button').click();
  assert.equal(app.data().habits.length, 0);
});

test('cartão de confirmação de dinheiro: nada é salvo antes de Confirmar', async (t) => {
  const app = await open(t, { finance: BANK });
  await app.go('#today');
  await write(app, 'gastei 50 no mercado');
  const card = app.$('#joey-confirm');
  assert.equal(card.hidden, false);
  assert.match(app.text('#joey-confirm-text'), /^Saída · R\$\s50,00 · Mercado · Banco · hoje$/);
  assert.equal(app.data().finance.transactions.length, 0, 'ainda não lançou');
  app.$('#joey-confirm-yes').click();
  const [tx] = app.data().finance.transactions;
  assert.equal(tx.amount, 5000);
  assert.equal(tx.category, 'food');
  assert.equal(tx.date, today);
  assert.equal(tx.accountId, 'b');
  assert.equal(app.$('#joey-panel').open, false);
  assert.match(app.text('#toast'), /Joey criou: R\$\s50,00 em Mercado · hoje/);
  app.$('#toast button').click();
  assert.equal(app.data().finance.transactions.length, 0, 'Desfazer tira o lançamento');
});

test('cartão de dinheiro: Editar abre o formulário preenchido; sem conta, avisa', async (t) => {
  const app = await open(t, { finance: BANK });
  await app.go('#today');
  await write(app, 'gastei 12,50 na padaria ontem');
  assert.match(app.text('#joey-confirm-text'), /^Saída · R\$\s12,50 · Padaria · Banco · ontem$/);
  app.$('#joey-confirm-edit').click();
  assert.equal(app.$('#joey-panel').open, false);
  assert.equal(app.$('#money-dialog').open, true);
  assert.equal(app.$('#money-fields [name="description"]').value, 'Padaria');
  assert.equal(app.$('#money-fields [name="date"]').value, addDays(today, -1));
  assert.equal(app.$('#money-dialog [name="txKind"]:checked').value, 'expense');
  assert.equal(app.$('#money-fields [name="accountId"]').value, 'b');
  assert.equal(app.$('#money-fields [name="category"]').value, 'food');
  assert.equal(app.data().finance.transactions.length, 0);

  const empty = await open(t);
  await empty.go('#today');
  await write(empty, 'gastei 50 no mercado');
  empty.$('#joey-confirm-yes').click();
  assert.match(empty.text('#joey-status'), /crie primeiro uma conta/);
  assert.equal(empty.data().finance.transactions.length, 0);
});

test('histórico "O que o Joey fez": lista o que ele criou, com desfazer enquanto existir', async (t) => {
  const app = await open(t);
  await app.go('#today');
  await write(app, 'ligar para o contador sexta');
  await write(app, 'comprar ração');
  app.$('#joey-open').click();
  app.$('#joey-history-open').click();
  assert.equal(app.$('#assistant-dialog').open, true);
  assert.equal(app.$('#joey-history').hidden, false);
  assert.equal(app.$('#assistant-form').hidden, true);
  const items = app.$$('.joey-history-item');
  assert.equal(items.length, 2);
  assert.match(items[0].textContent, /Comprar ração/);
  assert.match(items[0].textContent, /Por escrito/);
  items[1].querySelector('[data-joey-undo]').click();
  assert.deepEqual(
    app.data().tasks.map((t) => t.title),
    ['Comprar ração'],
  );
  assert.match(app.$$('.joey-history-item')[1].textContent, /Desfeito/);
  // Deleted by hand: no undo anymore.
  app.$('[data-assistant-tab="chat"]').click();
  assert.equal(app.$('#joey-history').hidden, true);
});

test('voz própria: fala a confirmação só quando a pessoa usou "Falar" (padrão); Preferências muda', async (t) => {
  const app = await open(t);
  const spoken = fakeSpeech(app.w);
  await app.go('#today');
  await write(app, 'pagar luz amanhã às 9h');
  assert.equal(spoken.length, 0, 'escrito: em silêncio por padrão');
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
  instance.onresult({ results: [[{ transcript: 'pagar luz amanhã às 9h' }]] });
  instance.onend();
  await tick();
  assert.equal(spoken.length, 1);
  assert.equal(spoken[0].text, 'Anotei: pagar luz amanhã às 9.');
  assert.equal(spoken[0].lang, 'pt-BR');

  app.change('#joey-voice-preference', 'sempre');
  await write(app, 'comprar pão');
  assert.equal(spoken.length, 2);
  app.change('#joey-voice-preference', 'nunca');
  await write(app, 'comprar leite');
  assert.equal(spoken.length, 2);
});

test('cartão de dinheiro: entrada diz "Entrada" e a conta; Editar abre como entrada', async (t) => {
  const app = await open(t, {
    finance: {
      accounts: [
        { id: 'c', name: 'Carteira', kind: 'cash', color: 'green', openingBalance: 0 },
        { id: 'b', name: 'Conta principal', kind: 'checking', color: 'blue', openingBalance: 0, primary: true },
      ],
    },
  });
  await app.go('#today');
  await write(app, 'recebi 200 de freela');
  assert.match(app.text('#joey-confirm-text'), /^Entrada · R\$\s200,00 · .+ · Conta principal · hoje$/);
  app.$('#joey-confirm-edit').click();
  assert.equal(app.$('#money-dialog [name="txKind"]:checked').value, 'income');
  assert.equal(app.$('#money-fields [name="accountId"]').value, 'b');
});

test('histórico: todo item começa com maiúscula, inclusive os antigos', async (t) => {
  const app = await open(t, {
    joeyLog: [
      {
        id: 'j1',
        at: new Date().toISOString(),
        kind: 'habit',
        source: 'voz',
        label: 'hábito Alongar · todo dia',
        created: [],
        changes: [],
        undone: true,
      },
      {
        id: 'j2',
        at: new Date().toISOString(),
        kind: 'money',
        source: 'texto',
        label: 'receita de R$ 10,00 (Pix) · hoje',
        created: [],
        changes: [],
        undone: true,
      },
    ],
  });
  await app.go('#today');
  app.$('#joey-open').click();
  app.$('#joey-history-open').click();
  const labels = app.$$('.joey-history-item strong').map((s) => s.textContent.trim());
  assert.equal(labels.length, 2);
  for (const label of labels) assert.match(label, /^[A-ZÀ-Ú]/, label);
});
