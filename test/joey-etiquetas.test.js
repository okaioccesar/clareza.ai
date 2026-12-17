// Pedido 046: cor com significado sobre o Branco Puro (dinheiro, cor de área/projeto) e etiquetas de tarefa.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { open, tick } from './helpers/browser.js';
import { normalize, merge, emptyWorkspace, changeStatus, blankTask } from '../src/core/workspace.ts';
import { dueTone, moneySign, moneyTone } from '../src/core/money-tone.ts';
import {
  TAG_COLORS,
  createLabel,
  createSuggested,
  deleteLabel,
  filterByLabel,
  labelsOf,
  tagOf,
  toggleTaskLabel,
  updateLabel,
} from '../src/core/labels.ts';

const tokens = fs.readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
function block(index) {
  const parts = tokens.split(/^:root\[data-theme='dark'\]/m);
  return Object.fromEntries([...parts[index].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
}
function luminance(hex) {
  const [r, g, b] = hex
    .replace('#', '')
    .match(/../g)
    .map((c) => parseInt(c, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => m - n);
  return (y + 0.05) / (x + 0.05);
};
/** color-mix(in srgb, color p%, base) for a hex pair. */
const mix = (color, base, p) =>
  '#' +
  [0, 2, 4]
    .map((i) =>
      Math.round(parseInt(color.slice(1 + i, 3 + i), 16) * p + parseInt(base.slice(1 + i, 3 + i), 16) * (1 - p))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');

// ——— 1. Dinheiro ———

test('dinheiro: entrada verde com +, saída vermelha com −, zero sem cor nem sinal', () => {
  assert.equal(moneyTone('income'), 'money-in');
  assert.equal(moneyTone('expense'), 'money-out');
  assert.equal(moneyTone('transfer'), '');
  assert.equal(moneyTone(500), 'money-in');
  assert.equal(moneyTone(-1), 'money-out');
  assert.equal(moneyTone(0), '');
  assert.equal(moneySign('income'), '+');
  assert.equal(moneySign('expense'), '−');
  assert.equal(moneySign(0), '');
  assert.equal(dueTone('overdue'), 'money-late');
  assert.equal(dueTone('today'), 'due-soon');
  assert.equal(dueTone('tomorrow'), 'due-soon');
  assert.equal(dueTone('week'), '');
});

test('tokens de dinheiro e etiquetas nos dois temas, com contraste AA', () => {
  const light = block(0);
  const dark = block(1);
  const names = ['--money-in', '--money-out', '--due-soon', ...TAG_COLORS.map((c) => `--tag-${c}`)];
  for (const name of names) {
    for (const surface of ['--bg', '--bg-sunken', '--surface', '--surface-2'])
      assert.ok(contrast(light[name], light[surface]) >= 4.5, `claro: ${name} sobre ${surface}`);
    for (const surface of ['--bg', '--surface', '--surface-2'])
      assert.ok(contrast(dark[name], dark[surface]) >= 4.5, `escuro: ${name} sobre ${surface}`);
    assert.notEqual(light[name], dark[name], `${name} tem variante para o escuro`);
  }
  // Label pill: the color as text on its own tint.
  for (const c of TAG_COLORS) {
    const name = `--tag-${c}`;
    assert.ok(contrast(light[name], mix(light[name], light['--surface'], 0.12)) >= 4.5, `pílula clara ${c}`);
    assert.ok(contrast(dark[name], mix(dark[name], dark['--surface'], 0.16)) >= 4.5, `pílula escura ${c}`);
  }
  assert.equal(light['--tag-tint'], '12%');
  assert.equal(dark['--tag-tint'], '16%');
});

const checking = { id: 'acc', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 100000 };
const today = new Date();
const key = (d) => d.toISOString().slice(0, 10);
const shift = (days) => key(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 12));

test('Dinheiro: lançamentos, topo e conta atrasada com classe, sinal e ícone', async (t) => {
  const app = await open(t, {
    finance: {
      accounts: [checking],
      transactions: [
        {
          id: 'i',
          kind: 'income',
          accountId: 'acc',
          amount: 80000,
          date: shift(0),
          description: 'Freela',
          category: 'salary',
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 'e',
          kind: 'expense',
          accountId: 'acc',
          amount: 5000,
          date: shift(0),
          description: 'Mercado',
          category: 'food',
          createdAt: '2026-01-01T00:00:01Z',
        },
      ],
      bills: [{ id: 'b', kind: 'bill', title: 'Luz', amount: 12000, dueDate: shift(-3), monthly: true }],
    },
  });
  await app.go('#finance');
  const income = app.$('[data-id="i"] .tx-amount');
  const expense = app.$('[data-id="e"] .tx-amount');
  assert.ok(income.classList.contains('money-in'));
  assert.match(income.textContent, /^\+R\$/);
  assert.ok(expense.classList.contains('money-out'));
  assert.match(expense.textContent, /^−R\$/);
  assert.ok(app.$('.finance-flow dd.money-in'), 'Entrou em verde');
  assert.ok(app.$('.finance-flow dd.money-out'), 'Saiu em vermelho');
  const late = app.$('.due-row.overdue .due-when');
  assert.ok(late.classList.contains('money-late'));
  assert.ok(late.querySelector('svg, [data-icon], .icon'), 'atrasada tem ícone');
  assert.match(late.textContent, /Atrasada/);
  // The launch form: "− R$" in red for a gasto.
  app.$('#quick-create').click();
  assert.ok(app.$('#money-form .money-input.money-out'));
  assert.match(app.text('#money-form .money-prefix'), /−\s*R\$/);
  app.$('[name="txKind"][value="income"]').checked = true;
  app.change(app.$('[name="txKind"][value="income"]'));
  assert.ok(app.$('#money-form .money-input.money-in'));
});

test('Hoje: cartão Dinheiro com + e −, linha de dinheiro com a conta atrasada em vermelho', async (t) => {
  const app = await open(t, {
    finance: {
      accounts: [checking],
      transactions: [
        {
          id: 'e',
          kind: 'expense',
          accountId: 'acc',
          amount: 5000,
          date: shift(0),
          category: 'food',
          createdAt: '2026-01-01T00:00:01Z',
        },
      ],
      bills: [{ id: 'b', kind: 'bill', title: 'Luz', amount: 12000, dueDate: shift(-1), monthly: true }],
    },
  });
  await app.go('#today');
  assert.match(app.text('.money-today-stats .money-out'), /^−R\$/);
  const alert = app.$('.money-line-alert');
  assert.ok(alert.classList.contains('money-late'), 'atrasada: vermelho + negrito + sublinhado');
  assert.ok(alert.querySelector('svg, [data-icon], .icon'));
});

// ——— 2. Cor por área/projeto ———

test('cor de área/projeto: opcional, só as 8 cores; cores antigas continuam salvas e sem cor', () => {
  const ws = normalize({
    tasks: [],
    areas: [
      { id: 'a', title: 'Saúde', color: 'lima' },
      { id: 'b', title: 'Trabalho', color: '#b08a3e', tag: 'blue' },
      { id: 'c', title: 'Casa', color: 'green', tag: 'neon' },
    ],
    projects: [{ id: 'p', title: 'Site', color: 'terracota', tag: 'purple' }],
  });
  assert.equal(ws.areas[0].color, 'lima', 'cor antiga salva não muda');
  assert.equal('tag' in ws.areas[0], false, 'sem tag = sem cor');
  assert.equal(ws.areas[1].tag, 'blue');
  assert.equal(ws.areas[1].color, '#b08a3e');
  assert.equal('tag' in ws.areas[2], false, 'cor fora da paleta não vira tag');
  assert.equal(ws.projects[0].tag, 'purple');
  assert.equal(tagOf('lima'), undefined);
  assert.equal(tagOf('terracota'), undefined);
  assert.equal(TAG_COLORS.length, 8);
});

test('área com cor mostra o ponto colorido; sem cor continua cinza; formulário salva e limpa a cor', async (t) => {
  const app = await open(t, {
    areas: [
      { id: 'a', title: 'Saúde', color: 'lima' },
      { id: 'b', title: 'Trabalho', color: 'blue', tag: 'orange' },
    ],
  });
  await app.go('#area/b');
  assert.equal(app.$('.sidebar [data-id="b"] .dot').dataset.tag, 'orange');
  assert.equal(app.$('.sidebar [data-id="a"] .dot').dataset.tag, undefined);
  await app.go('#area/a');
  const edit = app.$('[data-action="edit-area"]');
  edit.click();
  assert.equal(app.$('#entity-form [name="tag"][value=""]').checked, true, '"Sem cor" marcado');
  app.$('#entity-form [name="tag"][value="green"]').checked = true;
  app.submit('#entity-form');
  await tick();
  let saude = app.data().areas.find((a) => a.id === 'a');
  assert.equal(saude.tag, 'green');
  assert.equal(saude.color, 'lima', 'cor antiga preservada');
  app.$('[data-action="edit-area"]').click();
  app.$('#entity-form [name="tag"][value=""]').checked = true;
  app.submit('#entity-form');
  await tick();
  saude = app.data().areas.find((a) => a.id === 'a');
  assert.equal('tag' in saude, false, 'voltou para sem cor');
});

// ——— 3. Etiquetas ———

test('etiquetas: criar, renomear, aplicar, filtrar e excluir tirando das tarefas', () => {
  const ws = emptyWorkspace();
  const a = blankTask({ title: 'Ligar para o cliente' });
  const b = blankTask({ title: 'Comprar tinta' });
  ws.tasks.push(a, b);
  const urgente = createLabel(ws, '  Urgente  ', 'red');
  const rua = createLabel(ws, 'Rua', 'cor-inventada');
  assert.equal(urgente.name, 'Urgente');
  assert.equal(rua.color, 'slate', 'cor desconhecida vira cinza-azulado');
  assert.equal(createLabel(ws, '   '), null);
  assert.ok(updateLabel(ws, rua.id, { name: 'Na rua', color: 'orange' }));
  assert.deepEqual([rua.name, rua.color], ['Na rua', 'orange']);
  assert.equal(updateLabel(ws, rua.id, { name: '' }), false, 'nome vazio não apaga');
  toggleTaskLabel(a, urgente.id);
  toggleTaskLabel(a, rua.id);
  toggleTaskLabel(b, rua.id);
  assert.deepEqual(
    labelsOf(ws, a).map((l) => l.name),
    ['Urgente', 'Na rua'],
  );
  assert.deepEqual(filterByLabel(ws.tasks, urgente.id), [a]);
  assert.equal(filterByLabel(ws.tasks, '').length, 2);
  toggleTaskLabel(a, urgente.id);
  assert.deepEqual(a.labels, [rua.id]);
  assert.equal(deleteLabel(ws, rua.id), 2, 'saiu das duas tarefas');
  assert.equal('labels' in a, false);
  assert.equal('labels' in b, false);
  assert.deepEqual(
    ws.labels.map((l) => l.name),
    ['Urgente'],
  );
});

test('etiquetas sugeridas só para quem não tem nenhuma', () => {
  const ws = emptyWorkspace();
  assert.deepEqual(
    createSuggested(ws).map((l) => [l.name, l.color]),
    [
      ['Urgente', 'red'],
      ['Cliente', 'blue'],
      ['Rua', 'orange'],
      ['Casa', 'green'],
    ],
  );
  assert.deepEqual(createSuggested(ws), [], 'não duplica');
});

test('migração: espaço sem etiquetas funciona; ids inexistentes somem; tarefa repetida leva as etiquetas', () => {
  const old = normalize({ tasks: [{ id: 't', title: 'Antiga' }] });
  assert.deepEqual(old.labels, []);
  assert.equal('labels' in old.tasks[0], false);
  const ws = normalize({
    labels: [
      { id: 'u', name: 'Urgente', color: 'red' },
      { id: 'u', name: 'Repetida', color: 'blue' },
      { id: 'x', name: '' },
      { name: 'Sem id' },
    ],
    tasks: [{ id: 't', title: 'A', labels: ['u', 'sumiu', 'u', 3], date: '2026-01-05', repeat: 'daily' }],
  });
  assert.deepEqual(ws.labels, [{ id: 'u', name: 'Urgente', color: 'red' }]);
  assert.deepEqual(ws.tasks[0].labels, ['u']);
  const next = changeStatus(ws.tasks, ws.tasks[0], 'done', new Date('2026-01-05T12:00:00'));
  assert.deepEqual(next.labels, ['u']);
  const merged = merge(old, ws);
  assert.deepEqual(
    merged.labels.map((l) => l.id),
    ['u'],
  );
  assert.equal(JSON.stringify(normalize(JSON.parse(JSON.stringify(ws)))), JSON.stringify(ws), 'estável ao salvar');
});

const LABELS = [
  { id: 'urg', name: 'Urgente', color: 'red' },
  { id: 'cli', name: 'Cliente', color: 'blue' },
];

test('tarefa mostra as etiquetas como pílulas e a tela Tarefas filtra por etiqueta', async (t) => {
  const app = await open(t, {
    labels: LABELS,
    tasks: [
      { id: 'a', title: 'Proposta', labels: ['urg', 'cli'], createdAt: '2026-01-01T00:00:00Z' },
      { id: 'b', title: 'Lavar o carro', createdAt: '2026-01-01T00:00:00Z' },
    ],
  });
  await app.go('#all');
  const pills = [...app.$('[data-task-row="a"]').querySelectorAll('.label-pill')];
  assert.deepEqual(
    pills.map((p) => [p.textContent, p.dataset.tag]),
    [
      ['Urgente', 'red'],
      ['Cliente', 'blue'],
    ],
  );
  assert.equal(app.$('[data-task-row="b"] .label-pill'), null);
  app.$('[data-action="filter-label"][data-id="cli"]').click();
  assert.ok(app.$('[data-task-row="a"]'));
  assert.equal(app.$('[data-task-row="b"]'), null, 'filtrada');
  assert.equal(app.$('[data-action="filter-label"][data-id="cli"]').getAttribute('aria-pressed'), 'true');
  app.$('[data-action="filter-label"][data-id="cli"]').click();
  assert.ok(app.$('[data-task-row="b"]'), 'clicar de novo tira o filtro');
});

test('formulário da tarefa: aplica etiquetas, cria uma nova e as sugeridas', async (t) => {
  const app = await open(t, { tasks: [{ id: 'a', title: 'Proposta', createdAt: '2026-01-01T00:00:00Z' }] });
  await app.go('#all');
  app.$('[data-action="edit-task"][data-id="a"]').click();
  assert.match(app.text('#label-selector'), /Nenhuma etiqueta ainda/);
  app.$('[data-label-action="suggested"]').click();
  assert.equal(app.data().labels.length, 4);
  const boxes = () => [...app.$$('#entity-form [name="labels"]')];
  assert.equal(boxes().length, 4);
  boxes()[0].checked = true;
  app.$('#new-label-name').value = 'Banco';
  app.$('[data-label-action="create-inline"]').click();
  assert.equal(boxes().length, 5);
  assert.equal(boxes()[0].checked, true, 'mantém a marcação ao criar');
  assert.equal(boxes()[4].checked, true, 'a nova já vem marcada');
  app.submit('#entity-form');
  await tick();
  const task = app.data().tasks.find((x) => x.id === 'a');
  const names = app
    .data()
    .labels.filter((l) => task.labels.includes(l.id))
    .map((l) => l.name);
  assert.deepEqual(names, ['Urgente', 'Banco']);
  assert.notEqual(app.data().labels.find((l) => l.name === 'Banco').color, 'red', 'cor nova diferente das usadas');
});

test('Preferências → Etiquetas: renomear, trocar a cor e excluir (sai das tarefas, com desfazer)', async (t) => {
  const app = await open(t, {
    labels: LABELS,
    tasks: [{ id: 'a', title: 'Proposta', labels: ['urg', 'cli'], createdAt: '2026-01-01T00:00:00Z' }],
  });
  app.$('#settings-open').click();
  assert.equal(app.$$('#label-manager .label-row').length, 2);
  app.change('[data-label-name="urg"]', 'Pra já');
  app.change('[data-label-color="cli"]', 'purple');
  assert.deepEqual(app.data().labels, [
    { id: 'urg', name: 'Pra já', color: 'red' },
    { id: 'cli', name: 'Cliente', color: 'purple' },
  ]);
  app.$('#label-manager [data-label-action="delete"][data-id="urg"]').click();
  assert.deepEqual(
    app.data().labels.map((l) => l.id),
    ['cli'],
  );
  assert.deepEqual(app.data().tasks[0].labels, ['cli']);
  app.$('#manager-label-name').value = 'Casa';
  app.$('[data-label-action="create"]').click();
  assert.deepEqual(
    app.data().labels.map((l) => l.name),
    ['Cliente', 'Casa'],
  );
});
