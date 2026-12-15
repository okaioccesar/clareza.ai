// Pedido 030, bloco 2 (itens 5, 6, 8 e 9) na interface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, tick } from './helpers/browser.js';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const doneAgo = (days, hour = 10) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

test('Painel: eixo com datas reais, sem "+800%" e áreas em lista com barras', async (t) => {
  const app = await open(t, {
    areas: [
      { id: 'a', title: 'Saúde', color: 'green' },
      { id: 'b', title: 'Casa', color: '#3366ff' },
    ],
    tasks: [
      { id: 'old', title: 'Antes', done: true, completedAt: doneAgo(9) },
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `n${i}`,
        title: `Nova ${i}`,
        done: true,
        completedAt: doneAgo(i % 3),
        areaId: i < 5 ? 'a' : 'b',
      })),
    ],
  });
  await app.go('#dashboard');
  assert.doesNotMatch(app.text('.kpis'), /%\s*vs/);
  assert.match(app.text('.kpis'), /\+8 tarefas vs\. semana anterior/);
  const today = new Date();
  const label = `${today.getDate()} ${MONTHS[today.getMonth()]}`;
  const axis = app.$$('.bar-chart text.axis').map((n) => n.textContent.trim());
  assert.ok(axis.includes(label), `eixo: ${axis.join(', ')}`);
  assert.ok(axis.filter((x) => /^\d+ [a-z]{3}$/.test(x)).length >= 5, 'só datas no eixo de dias');
  assert.equal(app.$('.donut'), null, 'sem rosca no Painel');
  const rows = app.$$('.area-bars li');
  assert.equal(rows.length, 3, 'Saúde, Casa e Sem área');
  assert.match(rows[0].textContent, /Saúde\s*5/);
  assert.ok(rows[1].classList.contains('area-purple'), 'azul antigo aparece como menta');
  app.$('[data-action="stats-range"][data-range="90"]').click();
  const wide = app.$$('.bar-chart text.axis').filter((n) => /^\d+ [a-z]{3}$/.test(n.textContent.trim()));
  assert.ok(wide.length >= 5 && wide.length <= 7, `90 dias: ${wide.length} rótulos`);
});

test('Projetos: cor antiga fora da paleta é exibida na paleta e não é apagada ao salvar', async (t) => {
  const app = await open(t, { projects: [{ id: 'p', title: 'Site', color: '#3366ff' }] });
  await app.go('#space');
  app.$('[data-tab="projects"]').click();
  const tile = app.$('.project-tile');
  assert.ok(tile, 'cartão do projeto');
  assert.ok(tile.classList.contains('purple'));
  assert.ok(!tile.classList.contains('#3366ff'));
  await app.go('#today');
  app.add('Outra coisa');
  await app.sync();
  assert.ok(app.data().tasks.some((task) => task.title === 'Outra coisa'));
  assert.equal(app.data().projects[0].color, '#3366ff');
  assert.equal(app.remote.data.projects[0].color, '#3366ff', 'salvo na conta como estava');
});

test('Nova tarefa: título e prazo primeiro; o resto fica em "Mais opções" recolhido', async (t) => {
  const app = await open(t, { areas: [{ id: 'a', title: 'Saúde', color: 'green' }] });
  app.$('#quick-create').click();
  const form = app.$('#entity-form');
  const more = form.querySelector('#task-more');
  assert.ok(more);
  assert.equal(more.open, false, 'recolhido na tarefa nova');
  for (const name of ['priority', 'status', 'projectId', 'areaId', 'notes', 'repeat', 'pinned'])
    assert.ok(more.querySelector(`[name="${name}"]`), `${name} dentro de Mais opções`);
  for (const name of ['title', 'date', 'time']) assert.equal(more.querySelector(`[name="${name}"]`), null, name);
  assert.match(more.querySelector('summary').textContent, /Mais opções/);
  form.querySelector('[name="title"]').value = 'Comprar pão';
  app.submit('#entity-form');
  await tick();
  assert.ok(app.data().tasks.some((task) => task.title === 'Comprar pão'));
});

test('Preferências: seções Conta/Aparência/Joey/Dados e zona de perigo no fim, com confirmação', async (t) => {
  const app = await open(t, { tasks: [{ id: '1', title: 'Fica?' }] });
  app.$('#account-open').click();
  app.$('#settings-open').click();
  const dialog = app.$('#settings-dialog');
  assert.equal(dialog.open, true);
  const headings = [...dialog.querySelectorAll('h3')].map((h) => h.textContent.trim());
  for (const name of ['Conta', 'Aparência', 'Joey e voz', 'Dados', 'Zona de perigo'])
    assert.ok(headings.includes(name), `${name} em ${headings.join(', ')}`);
  assert.equal(headings.at(-1), 'Zona de perigo');
  const sections = dialog.querySelectorAll('.settings-section');
  assert.equal(sections[sections.length - 1].id, 'danger-zone', 'zona de perigo é a última');
  assert.match(app.text('#settings-account-name') + app.text('#settings-account-status'), /owner@test\.invalid/);
  assert.equal(app.$('#danger-account').hidden, false, 'conta conectada: excluir conta aparece');
  assert.equal(app.$('#account-dialog [data-account-action="delete"]'), null, 'excluir saiu da janela da conta');

  app.$('#reset-open').click();
  assert.equal(app.$('#reset-dialog').open, true);
  assert.equal(app.$('#reset-submit').disabled, true);
  app.input('#reset-confirm', 'apag');
  assert.equal(app.$('#reset-submit').disabled, true);
  app.input('#reset-confirm', 'apagar');
  assert.equal(app.$('#reset-submit').disabled, false);
  app.submit('#reset-form');
  await tick();
  assert.equal(app.data().tasks.length, 0);
  assert.equal(app.$('#reset-dialog').open, false);
});

test('Preferências: excluir conta pela zona de perigo abre a confirmação EXCLUIR', async (t) => {
  const app = await open(t);
  app.$('#account-open').click();
  app.$('#settings-open').click();
  app.$('#danger-zone [data-account-action="delete"]').click();
  assert.equal(app.$('#delete-dialog').open, true);
  assert.equal(app.$('#delete-submit').disabled, true);
});
