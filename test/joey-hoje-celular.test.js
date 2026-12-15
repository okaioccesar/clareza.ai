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

test('celular: filtros escondidos na Hoje, constância fora do topo e tarefas com respiro', () => {
  assert.match(phone, /\.today-tasks \.tabs \{\s*display: none;/);
  assert.match(phone, /\.today-hero \.rhythm-top \{\s*display: none;/);
  assert.match(phone, /\.today-tasks \.task-row \{\s*padding-block: 16px;/);
  assert.match(phone, /\.today-grid \{\s*gap: 28px;/, 'blocos com 28px entre eles');
  // Outside the phone block the new pieces are hidden, so the desktop does not change.
  const outside = views.slice(0, views.lastIndexOf('@media (max-width: 760px)'));
  assert.match(outside, /\.section-toggle,\s*\.today-block-title,\s*\.rhythm-more \{\s*display: none;/);
});

test('Hoje: intenção, rascunho e projetos recolhem cada um pelo seu cabeçalho', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Ligar para o contador', date: today, done: true, completedAt: new Date().toISOString() },
    ],
    projects: [{ id: 'p', title: 'Site novo' }],
  });
  await app.go('#today');
  const view = app.$('#view');
  assert.ok(view.querySelector('.today-tasks .tabs'), 'filtros continuam no HTML (desktop)');
  assert.ok(view.querySelector('.week-block .rhythm-more'), 'constância discreta em “Sua semana”');
  assert.ok(view.querySelector('.today-hero .rhythm-top'), 'e no topo do desktop');
  const toggles = [...view.querySelectorAll('.section-toggle')];
  assert.deepEqual(
    toggles.map((b) => b.textContent.trim()),
    ['Intenção do dia', 'Rascunho', 'Projetos'],
  );
  assert.ok(toggles.every((b) => b.getAttribute('aria-expanded') === 'false'));
  app.$('#view [data-section="scratch"]').click();
  assert.equal(app.$('#view [data-section="scratch"]').getAttribute('aria-expanded'), 'true');
  assert.equal(app.$('#view [data-section="note"]').getAttribute('aria-expanded'), 'false');
  assert.ok(app.$('#view #today-section-scratch').closest('.collapsible.open'));
  assert.ok(app.$('#view #daily-note'), 'o campo da intenção continua na página');
});
