import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDate, describe } from '../src/core/recurrence.ts';
import { normalize, changeStatus } from '../src/core/workspace.ts';

// 2026-12-07 is a Monday.
test('a cada N dias mantém o ritmo a partir da data original', () => {
  assert.equal(nextDate('2026-12-07', { repeat: 'daily', every: 3 }, '2026-12-07'), '2026-12-10');
  assert.equal(nextDate('2026-12-01', { repeat: 'daily', every: 3 }, '2026-12-08'), '2026-12-10');
  assert.equal(
    nextDate('2026-12-20', { repeat: 'daily', every: 2 }, '2026-12-08'),
    '2026-12-22',
    'tarefa futura avança a partir da própria data',
  );
});

test('dias úteis pulam o fim de semana', () => {
  const rule = { repeat: 'weekly' as const, days: [1, 2, 3, 4, 5] };
  assert.equal(nextDate('2026-12-11', rule, '2026-12-11'), '2026-12-14', 'sexta → segunda');
  assert.equal(nextDate('2026-12-07', rule, '2026-12-07'), '2026-12-08');
});

test('semanal com dias escolhidos e intervalo de semanas', () => {
  const rule = { repeat: 'weekly' as const, days: [1, 4], every: 2 };
  assert.equal(nextDate('2026-12-07', rule, '2026-12-07'), '2026-12-10', 'seg → qui da mesma semana');
  assert.equal(nextDate('2026-12-10', rule, '2026-12-10'), '2026-12-21', 'pula a semana seguinte');
  assert.equal(
    nextDate('2026-12-07', { repeat: 'weekly' }, '2026-12-07'),
    '2026-12-14',
    'sem dias: mesmo dia da semana',
  );
});

test('a cada N meses e anual, inclusive 29 de fevereiro', () => {
  assert.equal(nextDate('2026-01-31', { repeat: 'monthly', every: 3 }, '2026-01-31'), '2026-04-30');
  assert.equal(nextDate('2026-01-15', { repeat: 'monthly', every: 2 }, '2026-06-20'), '2026-07-15');
  assert.equal(nextDate('2028-02-29', { repeat: 'yearly' }, '2028-02-29'), '2029-02-28');
  assert.equal(nextDate('2026-03-10', { repeat: 'yearly', every: 2 }, '2026-12-08'), '2028-03-10');
});

test('descrição curta das regras', () => {
  assert.equal(describe({ repeat: 'none' }), 'Não repetir');
  assert.equal(describe({ repeat: 'daily' }), 'Todo dia');
  assert.equal(describe({ repeat: 'weekly', days: [1, 2, 3, 4, 5] }), 'Dias úteis');
  assert.equal(describe({ repeat: 'weekly', every: 2, days: [1, 3] }), 'A cada 2 semanas: seg, qua');
  assert.equal(describe({ repeat: 'monthly', every: 3 }), 'A cada 3 meses');
});

test('concluir tarefa de dias úteis cria a próxima ocorrência com a mesma regra', () => {
  const data = normalize({
    tasks: [{ id: 't', title: 'Stand-up', date: '2026-12-11', repeat: 'weekly', repeatDays: [1, 2, 3, 4, 5, 9] }],
  });
  const task = data.tasks[0]!;
  assert.deepEqual(task.repeatDays, [1, 2, 3, 4, 5], 'dias inválidos são descartados');
  const next = changeStatus(data.tasks, task, 'done', new Date(2026, 11, 11, 12));
  assert.equal(next!.date, '2026-12-14');
  assert.deepEqual(next!.repeatDays, [1, 2, 3, 4, 5]);
});
