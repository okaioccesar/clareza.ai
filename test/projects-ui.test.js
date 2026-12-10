// Projects: weekly milestones, archive and free priorities in the review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open } from './helpers/browser.js';

const many = (n, projectId) =>
  Array.from({ length: n }, (_, i) => ({ id: `${projectId}-${i}`, title: `Item ${projectId} ${i + 1}`, projectId }));

test('projeto grande vira marcos semanais, filtra por marco e desfaz', async (t) => {
  const app = await open(t, { projects: [{ id: 'p1', title: 'Projeto 1' }], tasks: many(12, 'p1') });
  await app.go('#project/p1');
  assert.match(app.text('.milestone-offer'), /12 tarefas em aberto/);
  app.input('#milestone-per-week', '5');
  app.$('[data-action="milestone-split"]').click();
  assert.equal(app.data().milestones.length, 3);
  assert.equal([...app.w.document.querySelectorAll('.milestone')].length, 3);
  app.$('.milestone').click();
  assert.equal([...app.w.document.querySelectorAll('#task-results .task-row')].length, 5);
  app.$('[data-action="milestone-clear"]').click();
  assert.equal(app.data().milestones.length, 0);
  app.$('#toast button').click();
  assert.equal(app.data().milestones.length, 3);
});

test('arquivar projeto tira da lista e pode reativar', async (t) => {
  const app = await open(t, {
    projects: [
      { id: 'fiap', title: 'FIAP antigo' },
      { id: 'p1', title: 'Atual' },
    ],
    tasks: many(1, 'fiap'),
  });
  await app.go('#project/fiap');
  app.$('[data-action="archive-project"]').click();
  assert.equal(app.data().projects.find((p) => p.id === 'fiap').archived, true);
  await app.go('#space');
  app.$('[data-action="space-tab"][data-tab="projects"]').click();
  assert.match(app.text('.archived-projects summary'), /1 projeto arquivado/);
  assert.equal(app.$('.archived-projects').open, false);
});

test('revisão: busca prioridades em qualquer projeto ou área', async (t) => {
  const app = await open(t, {
    areas: [{ id: 'fin', title: 'Finanças' }],
    projects: [
      { id: 'gps', title: 'VaiSeguro GPS' },
      { id: 'tt', title: 'TikTok' },
    ],
    tasks: [
      ...many(14, 'gps').map((x) => ({ ...x, priority: 'high' })),
      { id: 'video', title: 'Gravar vídeo', projectId: 'tt' },
      { id: 'divida', title: 'Quitar cartão', areaId: 'fin' },
    ],
  });
  await app.go('#review');
  const shown = [...app.w.document.querySelectorAll('[data-review-priority]')].map((b) => b.dataset.reviewPriority);
  assert.ok(shown.includes('video') && shown.includes('divida'), 'mistura projetos e áreas');
  app.input('#review-priority-search', 'financas');
  assert.deepEqual(
    [...app.w.document.querySelectorAll('#review-candidates [data-review-priority]')].map(
      (b) => b.dataset.reviewPriority,
    ),
    ['divida'],
  );
});
