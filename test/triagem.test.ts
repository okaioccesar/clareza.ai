// Pedido 030, item 2: local rules of "Joey, organiza pra mim".
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_PER_DAY, nextBusinessDay, suggestTriage } from '../src/core/triage.ts';
import { blankTask } from '../src/core/workspace.ts';

const friday = '2026-12-18';
const tuesday = '2026-12-15';

test('próximo dia útil pula o fim de semana', () => {
  assert.equal(nextBusinessDay(friday), '2026-12-21');
  assert.equal(nextBusinessDay(tuesday), '2026-12-16');
});

test('pagar/conta/boleto → próximo dia útil com prioridade alta; ligar/mandar → amanhã', () => {
  const tasks = [
    blankTask({ title: 'Pagar conta de luz' }),
    blankTask({ title: 'Boleto da escola' }),
    blankTask({ title: 'Ligar para o mecânico' }),
    blankTask({ title: 'Mandar orçamento' }),
  ];
  const [luz, boleto, ligar, mandar] = suggestTriage(tasks, tasks, friday);
  assert.deepEqual([luz!.date, luz!.priority], ['2026-12-21', 'high']);
  assert.deepEqual([boleto!.date, boleto!.priority], ['2026-12-21', 'high']);
  assert.deepEqual([ligar!.date, ligar!.priority], ['2026-12-19', 'normal']);
  assert.equal(mandar!.date, '2026-12-19');
});

test('ligar/mandar com amanhã cheio vai para o primeiro dia com espaço; e-mail não é contato', () => {
  const full = Array.from({ length: 5 }, (_, i) => blankTask({ title: `Cheio ${i}`, date: '2026-12-16' }));
  const call = blankTask({ title: 'Ligar para a Ana' });
  const mail = blankTask({ title: 'Limpar a caixa de e-mail' });
  const [a, b] = suggestTriage([call, mail], [...full, call, mail], tuesday);
  assert.equal(a!.date, '2026-12-17');
  assert.match(a!.reason, /cheio/);
  assert.equal(b!.reason, 'Dia mais livre da semana');
});

test('o resto é distribuído nos próximos 7 dias, no máximo ~5 por dia contando o que já existe', () => {
  const busy = Array.from({ length: 5 }, (_, i) => blankTask({ title: `Já marcada ${i}`, date: '2026-12-16' }));
  const undated = Array.from({ length: 20 }, (_, i) => blankTask({ title: `Organizar gaveta ${i}` }));
  const result = suggestTriage(undated, [...busy, ...undated], tuesday);
  assert.equal(result.length, 20);
  assert.deepEqual(
    result.map((s) => s.id),
    undated.map((t) => t.id),
    'mesma ordem da lista',
  );
  const perDay = new Map<string, number>();
  for (const s of result) perDay.set(s.date, (perDay.get(s.date) ?? 0) + 1);
  assert.equal(perDay.has('2026-12-16'), false, 'dia já cheio não recebe mais');
  for (const [date, count] of perDay) {
    assert.ok(date > tuesday && date <= '2026-12-22', `${date} dentro dos próximos 7 dias`);
    assert.ok(count <= MAX_PER_DAY);
  }
  assert.ok(result.every((s) => s.priority === 'normal'));
});

test('tarefas concluídas ou já com data ficam de fora', () => {
  const done = blankTask({ title: 'Pagar luz', done: true, status: 'done' });
  const dated = blankTask({ title: 'Ligar', date: tuesday });
  assert.deepEqual(suggestTriage([done, dated], [done, dated], tuesday), []);
});
