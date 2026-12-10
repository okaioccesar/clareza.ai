import test from 'node:test';
import assert from 'node:assert/strict';
import { habitStreak, habitsFor, normalizeHabits, plannedOn, toggleHabit, type Habit } from '../src/core/habits.ts';
import { suggestForToday } from '../src/core/day.ts';
import { blankTask, normalize } from '../src/core/workspace.ts';
import { streak } from '../src/core/stats.ts';

const habit = (over: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  title: 'Leitura',
  areaId: '',
  color: 'green',
  days: [],
  log: [],
  archived: false,
  createdAt: '',
  ...over,
});

// 2026-12-07 is a Monday.
test('sequência conta dias seguidos e hoje ainda não quebra', () => {
  const h = habit({ log: ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'] });
  assert.equal(habitStreak(h, '2026-12-08').current, 4);
  assert.equal(habitStreak(h, '2026-12-09').current, 4, 'hoje sem marcar ainda mantém a sequência');
  assert.equal(habitStreak(h, '2026-12-10').current, 0, 'um dia planejado perdido zera');
  assert.equal(habitStreak(h, '2026-12-10').best, 4);
});

test('dias não planejados não quebram a sequência', () => {
  // Monday, Wednesday, Friday
  const h = habit({ days: [1, 3, 5], log: ['2026-12-02', '2026-12-04', '2026-12-07'] });
  assert.equal(plannedOn(h, '2026-12-08'), false);
  assert.equal(habitStreak(h, '2026-12-08').current, 3);
  assert.deepEqual(habitsFor([h], '2026-12-08'), []);
  assert.equal(habitsFor([h], '2026-12-09').length, 1);
});

test('marcar e desmarcar o dia', () => {
  const h = habit();
  assert.equal(toggleHabit(h, '2026-12-08'), true);
  assert.deepEqual(h.log, ['2026-12-08']);
  assert.equal(toggleHabit(h, '2026-12-08'), false);
  assert.deepEqual(h.log, []);
});

test('normaliza hábitos e mantém no espaço de trabalho', () => {
  const list = normalizeHabits(
    [
      { id: 'a', title: ' Bíblia ', days: [9, 1, 1, '3'], log: ['x', '2026-12-01', '2026-12-01'], color: 'nope' },
      { id: 'a', title: 'dup' },
      { title: 'sem id' },
    ],
    () => '',
  );
  assert.equal(list.length, 1);
  assert.deepEqual(
    [list[0]!.title, list[0]!.days, list[0]!.log, list[0]!.color],
    ['Bíblia', [1, 3], ['2026-12-01'], 'green'],
  );
  const workspace = normalize({ tasks: [], habits: [{ id: 'a', title: 'Cardio' }] });
  assert.equal(workspace.habits[0]!.title, 'Cardio');
});

test('marcar um hábito mantém a sequência geral viva', () => {
  const workspace = normalize({ tasks: [], habits: [habit({ log: ['2026-12-07', '2026-12-08'] })] });
  assert.equal(streak(workspace, '2026-12-08').current, 2);
});

test('sugere o dia a partir de prazos, andamento e prioridade alta', () => {
  const t = (over: { id: string; title: string } & Record<string, unknown>) => ({
    ...blankTask({ title: over.title }),
    ...over,
  });
  const workspace = normalize({
    tasks: [
      t({ id: 'today', title: 'Já é hoje', date: '2026-12-08' }),
      t({ id: 'late', title: 'Atrasada', date: '2026-12-01' }),
      t({ id: 'soon', title: 'Depois de amanhã', date: '2026-12-10' }),
      t({ id: 'far', title: 'Longe', date: '2027-02-01' }),
      t({ id: 'doing', title: 'Fazendo', status: 'doing' }),
      t({ id: 'high', title: 'Importante', priority: 'high' }),
      t({ id: 'done', title: 'Feita', done: true, status: 'done', date: '2026-12-09' }),
    ],
  });
  const ids = suggestForToday(workspace, '2026-12-08', 5).map((s) => s.task.id);
  assert.ok(!ids.includes('today') && !ids.includes('done') && !ids.includes('far'));
  assert.deepEqual(ids.slice(0, 2), ['doing', 'soon']);
  assert.ok(ids.includes('high'));
});
