// Pedido 030, item 1: what the Joey understands locally, and its history with undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent } from '../src/core/joey.ts';
import { canUndoJoey, logJoey, normalizeJoeyLog, undoJoey } from '../src/core/joey-log.ts';
import { blankTask, normalize } from '../src/core/workspace.ts';

const today = '2026-12-15'; // a Tuesday

test('dinheiro falado vira lançamento (valor, descrição, categoria e dia)', () => {
  assert.deepEqual(parseIntent('gastei 50 no mercado', today), {
    kind: 'money',
    money: { kind: 'expense', amount: 5000, description: 'Mercado', category: 'food', date: today },
  });
  assert.deepEqual(parseIntent('lançar R$ 32,90 em gasolina ontem', today), {
    kind: 'money',
    money: { kind: 'expense', amount: 3290, description: 'Gasolina', category: 'fuel', date: '2026-12-14' },
  });
  const income = parseIntent('recebi 1.200,50 de freela', today);
  assert.equal(income.kind, 'money');
  if (income.kind === 'money') {
    assert.equal(income.money.kind, 'income');
    assert.equal(income.money.amount, 120050);
    assert.equal(income.money.description, 'Freela');
  }
});

test('hábito e tarefa continuam pelo parser local (voiceToTask)', () => {
  assert.deepEqual(parseIntent('criar hábito beber água', today), { kind: 'habit', habit: { title: 'Beber água' } });
  assert.deepEqual(parseIntent('adicionar tarefa pagar luz amanhã às 9h', today), {
    kind: 'task',
    task: { title: 'Pagar luz', date: '2026-12-16', time: '09:00' },
  });
  assert.deepEqual(parseIntent('   ', today), { kind: 'none' });
});

test('histórico: dados antigos sem joeyLog abrem com histórico vazio; lixo é descartado', () => {
  assert.deepEqual(normalize({ tasks: [] }).joeyLog, []);
  const log = normalizeJoeyLog([
    {
      id: 'a',
      at: '2026-12-15T10:00:00.000Z',
      kind: 'task',
      source: 'voz',
      label: 'X',
      created: [{ type: 'task', id: 't' }],
    },
    { id: 'a', label: 'duplicado' },
    'lixo',
    { id: 'b', kind: 'inventado', created: [{ type: 'senha', id: 'x' }] },
  ]);
  assert.equal(log.length, 2);
  assert.equal(log[0]!.source, 'voz');
  assert.equal(log[1]!.kind, 'task');
  assert.deepEqual(log[1]!.created, []);
});

test('desfazer criação do Joey remove o que ainda existe e marca como desfeito', () => {
  const ws = normalize({ tasks: [] });
  const task = blankTask({ title: 'Pagar luz' });
  ws.tasks.push(task);
  const entry = logJoey(
    ws,
    { kind: 'task', source: 'voz', label: 'Pagar luz', created: [{ type: 'task', id: task.id }] },
    'e1',
  );
  assert.equal(canUndoJoey(ws, entry), true);
  assert.equal(undoJoey(ws, 'e1'), true);
  assert.equal(ws.tasks.length, 0);
  assert.equal(ws.joeyLog[0]!.undone, true);
  assert.equal(undoJoey(ws, 'e1'), false, 'não desfaz duas vezes');
  // Saved and loaded again: the history survives.
  assert.equal(normalize(JSON.parse(JSON.stringify(ws))).joeyLog[0]!.undone, true);
});

test('desfazer organização devolve data e prioridade; sem a tarefa, não há o que desfazer', () => {
  const ws = normalize({ tasks: [] });
  const task = blankTask({ title: 'Boleto', date: '2026-12-16', priority: 'high' });
  ws.tasks.push(task);
  logJoey(
    ws,
    {
      kind: 'triage',
      source: 'triagem',
      label: 'Organizou 1',
      changes: [{ id: task.id, date: '', priority: 'normal' }],
    },
    'e2',
  );
  assert.equal(undoJoey(ws, 'e2'), true);
  assert.equal(ws.tasks[0]!.date, '');
  assert.equal(ws.tasks[0]!.priority, 'normal');
  const gone = logJoey(
    ws,
    { kind: 'task', source: 'texto', label: 'Sumiu', created: [{ type: 'task', id: 'nao-existe' }] },
    'e3',
  );
  assert.equal(canUndoJoey(ws, gone), false);
});
