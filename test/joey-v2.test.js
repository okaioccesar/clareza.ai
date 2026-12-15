// Joey v2 (Pedidos 021–027): desktop sidebar, one container, Hoje without duplicates, top bar and texts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, dateKey, weekStart } from '../src/core/dates.ts';
import { reviewWeekLabel } from '../src/app/views/review.ts';
import { CATEGORY_COLORS, normalizeFinance } from '../src/core/finance.ts';
import { COLOR_LABEL } from '../src/app/format.ts';
import { open } from './helpers/browser.js';

const today = dateKey();

test('barra lateral: Hoje, Semana, Dinheiro e Você, e “Mais” com Tarefas, Painel e Revisão', async (t) => {
  const app = await open(t);
  await app.go('#today');
  const nav = app.$('#navigation');
  const labels = [...nav.querySelectorAll('.nav-item .nav-label')].map((el) => el.textContent.trim());
  assert.deepEqual(labels, ['Hoje', 'Semana', 'Dinheiro', 'Você', 'Tarefas', 'Painel', 'Revisão']);
  assert.match(nav.querySelector('.nav-group').textContent, /Mais/);
  nav.querySelector('[data-view="space"]').click();
  await app.go('#space');
  assert.equal(app.text('#breadcrumb'), 'Meu espaço');
});

test('títulos sem eyebrow repetido e Revisão na voz do Joey', async (t) => {
  const app = await open(t);
  await app.go('#all');
  assert.equal(app.$('#view .page-heading .eyebrow'), null);
  await app.go('#dashboard');
  assert.equal(app.$('#view .page-heading .eyebrow'), null);
  await app.go('#review');
  assert.match(app.text('#view h1'), /Feche a semana com o Joey/);
  assert.doesNotMatch(app.text('#view'), /clareza/i);
  assert.match(app.text('#view .eyebrow'), /^(Esta semana|Semana passada) · /);
});

test('rótulo da semana revisada: passada na segunda, atual nos outros dias', () => {
  const monday = weekStart(today);
  const last = addDays(monday, -7);
  assert.match(reviewWeekLabel(last, addDays(last, 6), monday), /^Semana passada · /);
  assert.match(reviewWeekLabel(monday, addDays(monday, 6), addDays(monday, 2)), /^Esta semana · /);
});

test('Hoje: um caminho só de nova tarefa, Joey como ação do assistente e saldo uma vez', async (t) => {
  const app = await open(t, {
    tasks: [{ id: 'a', title: 'Ligar para o contador', date: today }],
    finance: { accounts: [{ id: 'b', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 100000 }] },
  });
  await app.go('#today');
  const view = app.$('#view');
  assert.equal(view.querySelectorAll('[data-action="new-task"]').length, 0, 'sem “+ Nova tarefa” na tela');
  assert.ok(view.querySelector('#quick-task-title'), 'fica o campo “Adicionar tarefa…”');
  const more = view.querySelector('.today-more');
  assert.equal(more.querySelector('.today-more-title').textContent.trim(), 'Mais do seu dia');
  assert.doesNotMatch(more.textContent, /Progresso, hábitos, dinheiro e notas/);
  assert.match(more.querySelector('.joey-action').textContent, /Organizar meu dia com o Joey/);
  assert.equal(app.text('#view').match(/R\$\s1\.000,00/g).length, 1, 'saldo aparece uma vez');
  assert.equal(view.querySelectorAll('.progress-ring').length, 0, 'progresso só na barra do topo');
  assert.match(app.text('.day-progress-label'), /0% do dia/);
});

test('Tarefas e Semana sem um segundo botão “Nova tarefa” no título', async (t) => {
  const app = await open(t);
  await app.go('#all');
  assert.equal(app.$('#view .page-heading [data-action="new-task"]'), null);
  await app.go('#week');
  assert.equal(app.$('#view .page-heading [data-action="new-task"]'), null);
});

test('números com vírgula decimal', async () => {
  const { decimal } = await import('../src/app/format.ts');
  assert.equal(decimal(0.7), '0,7');
  assert.equal(decimal(2), '2');
  assert.equal(decimal(10 / 3), '3,3');
});

test('Pedido 028: saudação, captura rápida discreta, rodapé recolhível e cores sem azul', async (t) => {
  const app = await open(t, {
    tasks: [{ id: 'a', title: 'Ligar para o contador', date: today }],
    finance: {
      accounts: [{ id: 'b', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 100000 }],
      categories: [{ id: 'home', label: 'Moradia', color: '#3f6ee8', kind: 'expense' }],
    },
  });
  await app.go('#today');
  const view = app.$('#view');
  assert.match(
    view.querySelector('.today-hero h1').textContent.trim(),
    /^Bo[am] (dia|tarde|noite)\.$/,
    'sem nome: só a saudação',
  );
  assert.equal(view.querySelector('.hero-sub').textContent.trim(), 'Pronto para começar?');
  const capture = view.querySelector('#quick-task-form');
  assert.ok(capture.classList.contains('capture-quiet'));
  assert.equal(capture.querySelector('#quick-task-title').placeholder, 'Captura rápida: digite e Enter');
  assert.equal(app.$('#quick-create').dataset.action, 'new-task', 'o topo é o caminho principal');
  const toggle = view.querySelector('[data-action="today-extra"]');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(view.querySelector('.today-extra #daily-note'), 'intenção dentro do que recolhe no celular');
  assert.equal(view.querySelector('.today-extra .habits-panel'), null, 'hábitos ficam abertos');
  toggle.click();
  assert.ok(app.$('#view .today-extra.open'));
  assert.match(app.$('#view [data-action="today-extra"]').textContent, /Mostrar menos/);
  const home = normalizeFinance({ categories: [{ id: 'home', label: 'Moradia', color: '#3F6EE8', kind: 'expense' }] });
  assert.equal(
    home.categories.find((c) => c.id === 'home').color,
    '#6cc800',
    'categoria salva azul aparece na paleta nova',
  );
  assert.doesNotMatch(CATEGORY_COLORS.join(), /#3f6ee8|#2b7fb8|#0e9aa7/i);
  assert.equal(COLOR_LABEL.blue, 'Lima');
});
