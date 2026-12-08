import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize } from '../src/core/workspace.ts';
import {
  dailyCompletions,
  streak,
  weeklyComparison,
  onTimeRate,
  byArea,
  byPeriod,
  heatmap,
  byWeekday,
  overview,
} from '../src/core/stats.ts';

const doneAt = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).toISOString();
// "Today" is Tuesday 2026-12-08.
const today = '2026-12-08';
const data = normalize({
  areas: [{ id: 'saude', title: 'Saúde' }],
  projects: [{ id: 'p', title: 'Corrida', areaId: 'saude' }],
  tasks: [
    { id: 'a', title: 'A', done: true, completedAt: doneAt(2026, 12, 8, 7), date: '2026-12-08', areaId: 'saude' },
    { id: 'b', title: 'B', done: true, completedAt: doneAt(2026, 12, 7, 14), date: '2026-12-05', projectId: 'p' },
    { id: 'c', title: 'C', done: true, completedAt: doneAt(2026, 12, 6, 20) },
    { id: 'd', title: 'D', done: true, completedAt: doneAt(2026, 11, 30, 9) },
    { id: 'e', title: 'E', done: true, completedAt: doneAt(2026, 11, 29, 9) },
    { id: 'f', title: 'F', done: true, completedAt: doneAt(2026, 11, 28, 9) },
    { id: 'g', title: 'G', date: '2026-12-01' },
    { id: 'h', title: 'H', date: '2026-12-10' },
  ],
});

test('conclusões por dia, do mais antigo para hoje', () => {
  const days = dailyCompletions(data, 3, today);
  assert.deepEqual(days, [
    { date: '2026-12-06', count: 1 },
    { date: '2026-12-07', count: 1 },
    { date: '2026-12-08', count: 1 },
  ]);
});

test('sequência atual e melhor sequência', () => {
  assert.deepEqual(streak(data, today), { current: 3, best: 3 });
  assert.equal(streak(data, '2026-12-09').current, 3, 'o dia de hoje ainda não quebra a sequência');
  assert.equal(streak(data, '2026-12-10').current, 0);
});

test('comparação semanal, pontualidade e distribuição', () => {
  assert.deepEqual(weeklyComparison(data, today), { current: 3, previous: 3, change: 0 });
  assert.equal(onTimeRate(data, 30, today), 50, 'A no prazo, B atrasada');
  assert.deepEqual(
    byArea(data, 30, today),
    [
      { areaId: 'saude', count: 2 },
      { areaId: '', count: 4 },
    ].sort((x, y) => y.count - x.count),
  );
  assert.deepEqual(byPeriod(data, 30, today), [0, 4, 1, 1]);
  assert.equal(byWeekday(data, 56, today)[1], 2, 'duas conclusões em segundas-feiras');
});

test('mapa de constância começa na segunda e marca dias futuros', () => {
  const grid = heatmap(data, 2, today);
  assert.equal(grid.length, 2);
  assert.equal(grid[0]![0]!.date, '2026-11-30');
  assert.equal(grid[1]![1]!.count, 1, 'terça de hoje');
  assert.equal(grid[1]![2]!.count, -1, 'quarta ainda não chegou');
});

test('visão geral de tarefas abertas', () => {
  assert.deepEqual(overview(data, today), { open: 2, late: 1, upcoming: 1, doneTotal: 6 });
});
