// Pedido 031: "Hoje" on a phone is calmer. Desktop stays as it was (only the 760px block changes).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dateKey } from '../src/core/dates.ts';
import { open } from './helpers/browser.js';

const today = dateKey();
const views = fs.readFileSync(new URL('../src/styles/views.css', import.meta.url), 'utf8');
/** The rules of the Pedido 031 phone block (the last "max-width: 760px" media query). */
const phone = views.slice(views.lastIndexOf('@media (max-width: 760px)'));

test('celular: filtros escondidos na Hoje, topo enxuto (Pedido 038) e tarefas com respiro', () => {
  assert.match(phone, /\.today-tasks \.tabs \{\s*display: none;/);
  assert.match(
    phone,
    /\.today-hero \.rhythm-top,\s*\.today-hero \.progress-top,\s*\.today-hero \.hero-sub \{\s*display: none;/,
  );
  assert.match(
    phone,
    /\.today-tasks \.progress-foot \{\s*display: flex;/,
    'progresso no rodapé de “O que importa hoje”',
  );
  assert.match(phone, /\.today-tasks \.task-row \{\s*padding-block: 16px;/);
  assert.match(phone, /\.today-grid \{\s*gap: 28px;/, 'blocos com 28px entre eles');
  // Outside the phone block the new pieces are hidden, so the desktop does not change.
  const outside = views.slice(0, views.lastIndexOf('@media (max-width: 760px)'));
  assert.match(outside, /\.today-block-title,\s*\.rhythm-more,\s*\.progress-foot \{\s*display: none;/);
  // Pedido 038: nothing in "Mais do seu dia" collapses, on the phone or the tablet.
  assert.doesNotMatch(views, /section-toggle|today-extra-toggle|\.collapsible/);
});

test('Pedido 038: “Mais do seu dia” aberto, sem recolhíveis; topo com saudação, uma linha e dinheiro calmo', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Ligar para o contador', date: today, done: true, completedAt: new Date().toISOString() },
      { id: 'b', title: 'Pagar o aluguel', date: today },
    ],
    projects: [{ id: 'p', title: 'Site novo' }],
  });
  await app.go('#today');
  const view = app.$('#view');
  assert.ok(view.querySelector('.today-tasks .tabs'), 'filtros continuam no HTML (desktop)');
  assert.ok(view.querySelector('.week-block .rhythm-more'), 'constância discreta em “Sua semana”');
  assert.ok(view.querySelector('.today-hero .rhythm-top'), 'e no topo do desktop');
  assert.ok(view.querySelector('.today-hero .progress-top'), 'progresso no topo do desktop');
  assert.ok(
    view.querySelector('.today-tasks .progress-foot [role="progressbar"]'),
    'e no rodapé das tarefas no celular',
  );
  assert.equal(
    view.querySelectorAll('.section-toggle, .today-extra-toggle, .collapsible').length,
    0,
    'nada recolhível',
  );
  assert.equal(view.querySelectorAll('[aria-expanded="false"]').length, 0);
  for (const id of ['daily-note', 'scratch']) assert.ok(view.querySelector(`#${id}`), `${id} visível`);
  assert.match(view.querySelector('#today-section-projects').textContent, /Site novo/);
  assert.match(view.querySelector('#today-section-note h2').textContent, /Intenção do dia/);
});
