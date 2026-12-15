// Pedido 030, item 3: Tarefas with grouped Lista, completed hidden by default and no duplicate status picker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey } from '../src/core/dates.ts';
import { groupByDue } from '../src/core/day.ts';
import { blankTask } from '../src/core/workspace.ts';
import { open } from './helpers/browser.js';

const today = dateKey();

test('agrupamento da Lista: Atrasadas / Hoje / Próximas / Sem data (+ Concluídas), sem grupos vazios', () => {
  const late = blankTask({ title: 'Atrasada', date: addDays(today, -2) });
  const now = blankTask({ title: 'Hoje', date: today });
  const next = blankTask({ title: 'Depois', date: addDays(today, 3) });
  const none = blankTask({ title: 'Sem data' });
  const done = blankTask({ title: 'Feita', date: addDays(today, -1), done: true, status: 'done' });
  const groups = groupByDue([none, next, now, late, done], today);
  assert.deepEqual(
    groups.map((g) => [g.key, g.tasks.map((t) => t.title)]),
    [
      ['late', ['Atrasada']],
      ['today', ['Hoje']],
      ['upcoming', ['Depois']],
      ['undated', ['Sem data']],
      ['done', ['Feita']],
    ],
  );
  assert.deepEqual(
    groupByDue([none], today).map((g) => g.key),
    ['undated'],
  );
});

test('Tarefas: Lista agrupada, concluídas ocultas até "Mostrar concluídas" e esmaecidas', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'l', title: 'Renovar CNH', date: addDays(today, -1) },
      { id: 't', title: 'Reunião', date: today },
      { id: 'u', title: 'Dentista', date: addDays(today, 4) },
      { id: 'n', title: 'Ler livro' },
      { id: 'd', title: 'Feita ontem', date: addDays(today, -1), done: true, status: 'done' },
    ],
  });
  await app.go('#all');
  const titles = () => app.$$('.task-group-title').map((h) => h.textContent.replace(/\s+/g, ' ').trim());
  assert.deepEqual(titles(), ['Atrasadas 1', 'Hoje 1', 'Próximas 1', 'Sem data 1']);
  assert.equal(app.$('[data-task-row="d"]'), null, 'concluída oculta por padrão');
  const toggle = app.$('[data-action="toggle-done"]');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  assert.match(toggle.textContent, /Mostrar concluídas/);
  toggle.click();
  assert.equal(app.$('[data-action="toggle-done"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(titles().at(-1), 'Concluídas 1');
  assert.ok(app.$('[data-task-row="d"]').classList.contains('done'));
  assert.equal(app.$('[data-change="filter-status"]'), null, 'sem o seletor antigo');
});

test('Quadro: o cartão não repete o seletor de status (a coluna já diz)', async (t) => {
  const app = await open(t, { tasks: [{ id: 'a', title: 'Aberta' }] });
  await app.go('#all');
  app.$('[data-mode="board"]').click();
  assert.ok(app.$('.card[data-drag-task="a"]'));
  assert.equal(app.$('.card select'), null);
  assert.equal(app.$('[data-change="status"]'), null);
});
