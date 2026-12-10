import test from 'node:test';
import assert from 'node:assert/strict';
import { blankTask, merge, newId, normalize } from '../src/core/workspace.ts';
import { clearMilestones, currentMilestone, milestonesOf, splitIntoWeeks } from '../src/core/milestones.ts';
import { suggestForToday } from '../src/core/day.ts';

const project = { id: 'p1', title: 'Projeto 1', color: 'blue' };
const tasks = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    ...blankTask({ title: `Tarefa ${i + 1}`, projectId: 'p1' }),
    id: `t${i + 1}`,
    createdAt: `2026-01-${String(i + 1).padStart(2, '0')}`,
  }));

test('divide projeto grande em marcos semanais com prazo no domingo', () => {
  const ws = normalize({ projects: [project], tasks: tasks(12) });
  // 2026-12-09 is a Wednesday
  const created = splitIntoWeeks(ws, 'p1', 5, newId, '2026-12-09');
  assert.deepEqual(
    created.map((m) => [m.title, m.dueDate]),
    [
      ['Semana 1', '2026-12-13'],
      ['Semana 2', '2026-12-20'],
      ['Semana 3', '2026-12-27'],
    ],
  );
  assert.equal(ws.tasks.filter((t) => t.milestoneId === created[0]!.id).length, 5);
  assert.equal(ws.tasks.filter((t) => t.milestoneId === created[2]!.id).length, 2);
  assert.equal(currentMilestone(ws, 'p1', '2026-12-09')?.milestone.id, created[0]!.id);

  // Survives a round trip and a merge.
  const again = normalize(JSON.parse(JSON.stringify(ws)));
  assert.equal(milestonesOf(again, 'p1').length, 3);
  assert.equal(merge(again, normalize({ tasks: [] })).milestones.length, 3);

  // Milestone tasks due this week are suggested for today.
  const reasons = suggestForToday(again, '2026-12-09', 10).map((s) => s.reason);
  assert.ok(reasons.includes('milestone'));

  clearMilestones(again, 'p1');
  assert.equal(again.milestones.length, 0);
  assert.ok(again.tasks.every((t) => !t.milestoneId));
});

test('marco de outro projeto é descartado na normalização', () => {
  const ws = normalize({
    projects: [project, { id: 'p2', title: 'Projeto 2' }],
    milestones: [
      { id: 'm1', projectId: 'p2', title: 'Semana 1', dueDate: '2026-12-13' },
      { id: 'm2', projectId: 'nope', title: 'X' },
    ],
    tasks: [{ ...tasks(1)[0], milestoneId: 'm1' }],
  });
  assert.equal(ws.milestones.length, 1);
  assert.equal(ws.tasks[0]!.milestoneId, '');
});
