// Pedido 030, item 4: Semana with "+" in each day's heading and a quiet empty state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey, weekDates } from '../src/core/dates.ts';
import { open } from './helpers/browser.js';

const today = dateKey();

test('Semana: "+" no cabeçalho de cada dia abre nova tarefa naquele dia', async (t) => {
  const app = await open(t, { tasks: [{ id: 'a', title: 'Reunião', date: today }] });
  await app.go('#week');
  const columns = app.$$('.day-column');
  assert.equal(columns.length, 7);
  for (const column of columns) {
    const add = column.querySelector('.day-heading [data-action="new-task"]');
    assert.ok(add, 'cada dia tem o + no cabeçalho');
    assert.equal(add.dataset.date, column.dataset.dropDate);
  }
  assert.equal(app.$$('.day-column > .day-add').length, 0, 'sem o "Adicionar" no fim da coluna');
  const target = weekDates(0).find((d) => d !== today);
  app.$('.day-column[data-drop-date="' + target + '"] .day-add').click();
  assert.equal(app.$('#entity-dialog').open, true);
  assert.equal(app.$('#entity-form [name="date"]').value, target);
});

test('Semana: dia vazio mostra um estado discreto; dia com tarefa não', async (t) => {
  const app = await open(t, { tasks: [{ id: 'a', title: 'Reunião', date: today }] });
  await app.go('#week');
  assert.equal(app.$('.day-column.today .day-empty'), null);
  for (const date of weekDates(0).filter((d) => d > today))
    assert.equal(app.text('.day-column[data-drop-date="' + date + '"] .day-empty'), 'Livre');
});
