// Pedido 030, item 2: "Joey, organiza pra mim" on Semana and Tarefas, approve all or one by one, with undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey } from '../src/core/dates.ts';
import { open, tick } from './helpers/browser.js';

const today = dateKey();
const undated = [
  { id: 'a', title: 'Pagar boleto do condomínio' },
  { id: 'b', title: 'Ligar para a Ana' },
  { id: 'c', title: 'Arrumar a garagem' },
];

test('Semana e Tarefas mostram o botão só com tarefas sem data', async (t) => {
  const empty = await open(t);
  await empty.go('#week');
  assert.equal(empty.$('[data-action="joey-triage"]'), null);
  const app = await open(t, { tasks: undated });
  await app.go('#week');
  assert.match(app.text('[data-action="joey-triage"]'), /Joey, organiza pra mim/);
  await app.go('#all');
  assert.ok(app.$('#view .page-heading [data-action="joey-triage"]'));
});

test('sugestões com checkbox; "Aprovar todas" aplica e Desfazer volta tudo', async (t) => {
  const app = await open(t, { tasks: undated });
  await app.go('#week');
  app.$('[data-action="joey-triage"]').click();
  await tick();
  assert.equal(app.$('#triage-dialog').open, true);
  const items = app.$$('.triage-item');
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => i.querySelector('[data-triage-check]').checked));
  assert.match(app.text('#triage-approve-all'), /Aprovar selecionadas \(3\)/);
  const boleto = app.$('[data-triage-item="a"]');
  assert.match(boleto.textContent, /Alta/);
  // Unchecking one: the footer approves only the checked ones.
  app.$('[data-triage-check="c"]').checked = false;
  app.change(app.$('[data-triage-check="c"]'));
  assert.match(app.text('#triage-approve-all'), /Aprovar selecionadas \(2\)/);
  app.$('#triage-approve-all').click();
  const data = app.data();
  const byId = Object.fromEntries(data.tasks.map((t) => [t.id, t]));
  assert.equal(byId.a.priority, 'high');
  assert.ok(byId.a.date > today);
  assert.equal(byId.b.date, addDays(today, 1));
  assert.equal(byId.c.date, '', 'desmarcada continua sem data');
  assert.equal(data.joeyLog.at(-1).kind, 'triage');
  assert.match(app.text('#toast'), /Joey organizou 2 tarefas/);
  assert.equal(app.$('#triage-dialog').open, true, 'sobra uma sugestão');
  assert.equal(app.$$('.triage-item').length, 1);
  // The batch is one item in "O que o Joey fez", undone as a whole from there.
  app.$('#triage-dialog').close();
  app.$('#joey-open').click();
  app.$('#joey-history-open').click();
  const [item] = app.$$('.joey-history-item');
  assert.match(item.textContent, /Organizou 2 tarefas sem data/);
  item.querySelector('[data-joey-undo]').click();
  const back = Object.fromEntries(app.data().tasks.map((t) => [t.id, t]));
  assert.equal(back.a.date, '');
  assert.equal(back.a.priority, 'normal');
  assert.equal(back.b.date, '');
});

test('aprovar uma a uma; a última fecha a janela', async (t) => {
  const app = await open(t, { tasks: undated.slice(1) });
  await app.go('#all');
  app.$('[data-action="joey-triage"]').click();
  await tick();
  // Unchecking "c" then approving "b" alone: only "b" changes and "c" stays unchecked.
  app.$('[data-triage-check="c"]').checked = false;
  app.change(app.$('[data-triage-check="c"]'));
  app.$('[data-triage-approve="b"]').click();
  assert.equal(app.$('[data-triage-item="b"]'), null, 'a linha aprovada sai da lista');
  assert.equal(app.$('[data-triage-check="c"]').checked, false);
  assert.equal(app.data().tasks.find((t) => t.id === 'c').date, '');
  assert.match(app.text('#triage-approve-all'), /Aprovar selecionadas \(0\)/);
  assert.equal(app.data().tasks.find((t) => t.id === 'b').date, addDays(today, 1));
  assert.match(app.text('#toast'), /Joey organizou: Ligar para a Ana → amanhã/);
  assert.equal(app.$$('.triage-item').length, 1);
  app.$('[data-triage-approve="c"]').click();
  assert.equal(app.$('#triage-dialog').open, false);
  assert.equal(app.data().joeyLog.length, 2);
});
