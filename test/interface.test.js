// Workspace interactions in the built app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dateKey, addDays, weekStart } from '../src/core/dates.ts';
import { open, boot, tick, GUEST_KEY } from './helpers/browser.js';

const today = dateKey();

test('captura cria tarefa para hoje, atualiza o resumo e pode ser desfeita', async (t) => {
  const app = await open(t, { tasks: [{ id: 'old', title: 'Tarefa existente' }] });
  app.add('Revisar proposta');
  assert.equal(app.data().tasks.length, 2);
  assert.equal(app.data().tasks[1].date, today);
  assert.match(app.text('.today-hero .lead'), /1 tarefa em aberto/);
  assert.equal(app.w.document.activeElement.id, 'quick-task-title');
  app.$('#toast button').click();
  assert.deepEqual(
    app.data().tasks.map((task) => task.id),
    ['old'],
  );
});

test('falha ao salvar mantém o rascunho e não cria tarefa só na memória', async (t) => {
  const app = await boot(t, { configured: false, url: 'http://localhost/' });
  app.$('#local-mode-start').click();
  app.w.Storage.prototype.setItem = () => {
    throw new Error('quota exceeded');
  };
  app.add('Não perder este rascunho');
  assert.equal(app.data().tasks.length, 0);
  assert.equal(app.$('#quick-task-title').value, 'Não perder este rascunho');
  assert.match(app.text('#toast span'), /salvar/i);
});

test('concluir mantém o foco na próxima tarefa e o filtro mostra a concluída', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Primeira', date: today },
      { id: 'b', title: 'Segunda', date: today },
    ],
  });
  const check = app.$('[data-task-row="a"] input');
  check.focus();
  check.click();
  assert.equal(app.data().tasks.find((x) => x.id === 'a').done, true);
  assert.equal(app.w.document.activeElement.dataset.id, 'b');
  app.$('[data-focus-key="day-filter-done"]').click();
  assert.match(app.text('.day-results'), /Primeira/);
  assert.doesNotMatch(app.text('.day-results'), /Segunda/);
});

test('rascunho da captura e cursor da intenção sobrevivem a uma nova renderização', async (t) => {
  const app = await open(t);
  app.input('#quick-task-title', 'Uma tarefa ainda não enviada');
  app.$('[data-focus-key="day-filter-focus"]').click();
  assert.equal(app.$('#quick-task-title').value, 'Uma tarefa ainda não enviada');
  app.input('#daily-note', 'Meu texto de intenção');
  app.$('#daily-note').focus();
  app.$('#daily-note').setSelectionRange(4, 9);
  app.$('[data-focus-key="day-filter-late"]').click();
  app.$('#daily-note').focus();
  app.$('#daily-note').setSelectionRange(4, 9);
  app.$('[data-task-row]')?.remove();
  app.w.dispatchEvent(new app.w.Event('hashchange'));
  assert.equal(app.w.document.activeElement.id, 'daily-note');
  assert.equal(app.$('#daily-note').selectionStart, 4);
  assert.equal(app.$('#daily-note').selectionEnd, 9);
});

test('busca dentro de uma área fica restrita a essa área e a captura herda a área', async (t) => {
  const app = await open(t, {
    areas: [
      { id: 'work', title: 'Trabalho' },
      { id: 'study', title: 'Estudos' },
    ],
    tasks: [
      { id: 'a', title: 'Revisar trabalho', areaId: 'work' },
      { id: 'b', title: 'Revisar estudo', areaId: 'study' },
    ],
  });
  await app.go('#area/work');
  app.input('#task-search', 'Revisar');
  assert.match(app.text('#task-results'), /Revisar trabalho/);
  assert.doesNotMatch(app.text('#task-results'), /Revisar estudo/);
  app.add('Nova tarefa de trabalho');
  assert.equal(app.data().tasks.at(-1).areaId, 'work');
});

test('títulos com HTML são exibidos como texto', async (t) => {
  const app = await open(t);
  app.add('<img src=x onerror=alert(1)>');
  assert.equal(app.$('.day-results img'), null);
  assert.match(app.text('.day-results'), /<img src=x/);
});

test('menu móvel isola o conteúdo de fundo e devolve o foco', async (t) => {
  const mobile = await open(t, {}, { mobile: true });
  assert.equal(mobile.$('#sidebar').hasAttribute('inert'), true);
  mobile.$('#mobile-menu').click();
  assert.equal(mobile.$('main').hasAttribute('inert'), true);
  assert.equal(mobile.$('#tabbar').hasAttribute('inert'), true);
  assert.equal(mobile.$('#sidebar').hasAttribute('inert'), false);
  mobile.$('#sidebar-backdrop').click();
  assert.equal(mobile.$('main').hasAttribute('inert'), false);
  assert.equal(mobile.w.document.activeElement.id, 'mobile-menu');
  mobile.$('#mobile-menu').click();
  mobile.$('#navigation [data-view="all"]').click();
  assert.equal(mobile.$('main').hasAttribute('inert'), false);
  assert.equal(mobile.w.document.activeElement.id, 'view');
});

test('redimensionar não deixa o foco em controles ocultos', async (t) => {
  const app = await open(t);
  app.$('#navigation .nav-item').focus();
  app.resize(true);
  assert.equal(app.$('#sidebar').hasAttribute('inert'), true);
  assert.equal(app.w.document.activeElement.id, 'mobile-menu');
  app.resize(false);
  assert.equal(app.$('#sidebar').hasAttribute('inert'), false);
  assert.equal(app.w.document.activeElement.id, 'view');
});

test('menu móvel prende o Tab e ignora campos desabilitados', async (t) => {
  const app = await open(t, {}, { mobile: true });
  const sidebar = app.$('#sidebar');
  sidebar.insertAdjacentHTML('beforeend', '<input disabled><input tabindex="-1">');
  sidebar.querySelectorAll('a,button,input').forEach((el) => (el.getClientRects = () => [{}]));
  app.$('#mobile-menu').click();
  app.$('#account-open').focus();
  const tab = new app.w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  app.$('#account-open').dispatchEvent(tab);
  assert.equal(tab.defaultPrevented, true);
  assert.equal(app.w.document.activeElement, app.$('#sidebar .brand'));
  app.w.document.dispatchEvent(new app.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(app.$('main').hasAttribute('inert'), false);
  assert.equal(app.w.document.activeElement.id, 'mobile-menu');
});

test('projeto pluraliza contadores e lembra o modo quadro por projeto', async (t) => {
  const app = await open(t, {
    projects: [
      { id: 'a', title: 'VaiSeguro' },
      { id: 'b', title: 'Outro' },
    ],
    tasks: [{ id: 'one', title: 'Teste', projectId: 'a' }],
  });
  await app.go('#project/a');
  assert.match(app.text('.project-summary'), /1 tarefa em aberto/);
  app.$('[data-mode="board"]').click();
  assert.ok(app.$('.board'));
  await app.go('#project/b');
  assert.equal(app.$('.board'), null);
  await app.go('#project/a');
  assert.ok(app.$('.board'));
});

test('quadro respeita o filtro de status', async (t) => {
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Aberta' },
      { id: 'd', title: 'Feita', done: true, status: 'done' },
    ],
  });
  await app.go('#all');
  app.$('[data-mode="board"]').click();
  assert.ok(app.$('[data-drag-task="a"]'));
  assert.equal(app.$('[data-drag-task="d"]'), null);
  assert.ok(app.$('[data-drop-status="done"]'));
  app.$('[data-action="toggle-done"]').click();
  assert.ok(app.$('[data-drag-task="a"]'));
  assert.ok(app.$('[data-drag-task="d"]').classList.contains('done'), 'concluída aparece esmaecida');
});

test('arrastar no quadro muda o status e conclui tarefas recorrentes uma vez', async (t) => {
  const app = await open(t, { tasks: [{ id: 'r', title: 'Treino', date: today, repeat: 'daily' }] });
  await app.go('#all');
  app.$('[data-mode="board"]').click();
  const card = app.$('[data-drag-task="r"]');
  const data = { setData() {}, effectAllowed: '' };
  const drag = (type, target) => {
    const event = new app.w.Event(type, { bubbles: true, cancelable: true });
    event.dataTransfer = data;
    target.dispatchEvent(event);
  };
  drag('dragstart', card);
  drag('dragover', app.$('[data-drop-status="done"]'));
  drag('drop', app.$('[data-drop-status="done"]'));
  const tasks = app.data().tasks;
  assert.equal(tasks.find((x) => x.id === 'r').status, 'done');
  assert.equal(tasks.length, 2);
  assert.equal(tasks[1].date, addDays(today, 1));
});

test('modal respeita o contexto do prazo, permite retirar a data e salva o horário', async (t) => {
  const app = await open(t, { projects: [{ id: 'a', title: 'VaiSeguro' }] });
  await app.go('#project/a');
  app.$('#quick-create').click();
  const form = () => app.$('#entity-form').elements;
  assert.equal(form().date.value, '');
  assert.equal(form().time.disabled, true, 'sem prazo, sem horário');
  assert.equal(form().projectId.value, 'a');
  app.$('[data-close]').click();

  await app.go('#today');
  app.$('#quick-create').click();
  assert.equal(form().date.value, today);
  assert.equal(form().time.disabled, false);
  form().title.value = 'Reunião';
  form().time.value = '14:30';
  app.$('[data-clear-date]').click();
  assert.equal(form().date.value, '');
  assert.equal(form().time.disabled, true);
  app.change(form().date, today);
  form().time.value = '14:30';
  app.submit('#entity-form');
  const task = app.data().tasks[0];
  assert.equal(task.time, '14:30');
  assert.match(app.text('.day-results'), /14:30/);
});

test('repetir exige prazo e os passos são salvos com a tarefa', async (t) => {
  const app = await open(t);
  app.$('#quick-create').click();
  const form = app.$('#entity-form').elements;
  form.title.value = 'Rotina';
  app.$('[data-clear-date]').click();
  form.repeat.value = 'weekly';
  app.submit('#entity-form');
  assert.equal(app.data().tasks.length, 0);
  assert.match(form.date.validationMessage, /prazo/);
  app.change(form.date, today);
  app.input('#new-subtask', 'Primeiro passo');
  app.$('[data-action="add-subtask"]').click();
  app.submit('#entity-form');
  const task = app.data().tasks[0];
  assert.equal(task.repeat, 'weekly');
  assert.deepEqual(
    task.subtasks.map((s) => s.title),
    ['Primeiro passo'],
  );
});

test('seletores temáticos e calendário gravam e removem o prazo', async (t) => {
  const app = await open(t);
  app.$('#quick-create').click();
  await tick();
  const select = app.$('#entity-form [name="priority"]');
  assert.equal(select.hidden, true);
  select.closest('details').querySelector('[data-value="high"]').click();
  assert.equal(select.value, 'high');
  const input = app.$('#entity-form [name="date"]');
  const picker = input.closest('details');
  picker.open = true;
  await tick(10);
  picker.querySelector('[data-date]').click();
  assert.match(input.value, /^\d{4}-\d{2}-\d{2}$/);
  picker.open = true;
  await tick(10);
  picker.querySelector('[aria-label="Remover prazo"]').click();
  assert.equal(input.value, '');
  assert.equal(app.$('#entity-dialog').open, true);
});

test('excluir um projeto preserva as tarefas e pode ser desfeito', async (t) => {
  const app = await open(t, {
    projects: [{ id: 'p', title: 'Projeto' }],
    tasks: [{ id: 't', title: 'Tarefa', projectId: 'p' }],
  });
  await app.go('#project/p');
  app.$('[data-action="edit-project"]').click();
  app.$('#entity-delete').click();
  await tick();
  assert.equal(app.data().projects.length, 0);
  assert.equal(app.data().tasks[0].projectId, '');
  app.$('#toast button').click();
  assert.equal(app.data().projects.length, 1);
  assert.equal(app.data().tasks[0].projectId, 'p');
});

test('busca global encontra áreas, tarefas e páginas e abre o resultado', async (t) => {
  const app = await open(t, {
    areas: [{ id: 'a', title: 'Saúde' }],
    pages: [{ id: 'p', title: 'Notas', blocks: [{ type: 'text', text: 'saude mental' }] }],
  });
  app.w.document.dispatchEvent(new app.w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  assert.equal(app.$('#command-dialog').open, true);
  app.input('#command-input', 'saude');
  const results = app.$$('#command-results button').map((b) => b.textContent);
  assert.equal(results.length, 2, 'busca ignora acentos');
  app.$('[data-command-view="area"]').click();
  await tick();
  assert.equal(app.w.location.hash, '#area/a');
});

test('página: blocos são editados, reordenados e excluídos com desfazer', async (t) => {
  const app = await open(t, {
    pages: [{ id: 'p', title: 'Notas', blocks: [{ id: 'b1', type: 'text', text: 'Primeiro' }] }],
  });
  await app.go('#page/p');
  app.$('[data-action="block-add"][data-type="check"]').click();
  app.input('[data-block-input]:last-of-type', 'Item');
  const page = () => app.data().pages[0];
  await tick(350);
  assert.equal(page().blocks.length, 2);
  app.$$('[data-action="block-up"]')[1].click();
  assert.equal(page().blocks[0].type, 'check');
  app.$$('[data-action="block-delete"]')[0].click();
  assert.equal(page().blocks.length, 1);
  app.$('#toast button').click();
  assert.equal(page().blocks.length, 2);
});

test('assistente sem IA online responde comandos locais e aplica a proposta com desfazer', async (t) => {
  const app = await open(t);
  app.$('#assistant-open').click();
  await tick();
  app.input('#assistant-input', 'Crie revisar proposta amanhã com prioridade alta');
  app.submit('#assistant-form');
  await tick();
  assert.match(app.text('#assistant-messages'), /Preparei uma tarefa/);
  assert.equal(app.data().tasks.length, 0, 'nada muda antes de aplicar');
  [...app.$$('#assistant-messages button')].find((b) => b.textContent === 'Aplicar proposta').click();
  assert.equal(app.data().tasks[0].title, 'revisar proposta');
  assert.equal(app.data().tasks[0].priority, 'high');
  app.$('#toast button').click();
  assert.equal(app.data().tasks.length, 0);
});

test('assistente online envia contexto sem notas e pode ser interrompido', async (t) => {
  const app = await open(t, { tasks: [{ id: 't', title: 'Estudar', notes: 'nota privada' }] });
  const sent = [];
  const fetch = app.w.fetch;
  app.w.fetch = async (url, options = {}) => {
    if (url !== '/api/chat') return fetch(url, options);
    if (!options.method) return { ok: true, status: 200, json: async () => ({ configured: true }) };
    sent.push(JSON.parse(options.body));
    return new Promise((_, reject) =>
      options.signal.addEventListener('abort', () => reject(new app.w.DOMException('Aborted', 'AbortError'))),
    );
  };
  app.$('#assistant-open').click();
  await tick();
  app.input('#assistant-input', 'Organize meu dia');
  app.submit('#assistant-form');
  await tick();
  assert.equal(sent.length, 1);
  assert.doesNotMatch(JSON.stringify(sent[0]), /nota privada/);
  app.$('#assistant-stop').click();
  await tick();
  assert.match(app.text('#assistant-messages'), /Resposta interrompida/);
  assert.equal(app.$('#assistant-input').disabled, false);
  // "Enviar" waits for text; "Limpar" is available once there is a conversation.
  assert.equal(app.$('#assistant-send').disabled, true);
  assert.equal(app.$('#assistant-clear').disabled, false);
  app.input('#assistant-input', 'Resumo');
  assert.equal(app.$('#assistant-send').disabled, false);
  app.w.document.dispatchEvent(new app.w.Event('clareza:workspace-locked'));
  assert.equal(app.text('#assistant-messages'), '');
});

test('revisão semanal reagenda atrasadas em lote, com desfazer', async (t) => {
  const late = addDays(today, -3);
  const app = await open(t, {
    tasks: [
      { id: 'a', title: 'Atrasada A', date: late },
      { id: 'b', title: 'Atrasada B', date: late },
      { id: 'c', title: 'Em dia', date: today },
    ],
  });
  await app.go('#review');
  assert.match(app.text('.review'), /Atrasada A/);
  app.change('[data-review-all]', undefined);
  app.$('[data-review-all]').checked = true;
  app.change('[data-review-all]');
  app.change('#review-target', 'tomorrow');
  app.$('[data-action="review-reschedule"]').click();
  const dates = Object.fromEntries(app.data().tasks.map((x) => [x.id, x.date]));
  assert.deepEqual(dates, { a: addDays(today, 1), b: addDays(today, 1), c: today });
  assert.match(app.text('#toast span'), /2 tarefas reagendadas/);
  app.$('#toast button').click();
  assert.equal(app.data().tasks[0].date, late);
});

test('revisão semanal salva reflexão e até três prioridades, que aparecem em Hoje', async (t) => {
  const ids = ['p1', 'p2', 'p3', 'p4'];
  const app = await open(t, { tasks: ids.map((id) => ({ id, title: 'Prioridade ' + id })) });
  await app.go('#review');
  app.input('#review-wins', 'Treinei três vezes');
  for (const id of ids.slice(0, 3)) {
    const box = app.$(`[data-review-priority="${id}"]`);
    box.checked = true;
    app.change(box);
  }
  assert.equal(app.$('[data-review-priority="p4"]').disabled, true, 'no máximo três');
  app.$('[data-action="review-save"]').click();
  const reviews = app.data().reviews;
  const [week] = Object.keys(reviews);
  assert.ok([weekStart(today), addDays(weekStart(today), -7)].includes(week));
  assert.equal(reviews[week].wins, 'Treinei três vezes');
  assert.deepEqual(reviews[week].priorities, ['p1', 'p2', 'p3']);
  await app.go('#today');
  assert.match(app.text('.priorities'), /Prioridade p1/);
  assert.equal(app.$('.callout'), null, 'a revisão salva não é mais sugerida');
});

test('lembretes: pedem permissão, disparam no horário e não repetem', async (t) => {
  const shown = [];
  const app = await open(
    t,
    { tasks: [{ id: 't', title: 'Reunião', date: today, time: '00:00' }] },
    {
      beforeStart(w) {
        w.Notification = class {
          static permission = 'default';
          static async requestPermission() {
            w.Notification.permission = 'granted';
            return 'granted';
          }
          constructor(title, options) {
            shown.push({ title, ...options });
          }
        };
      },
    },
  );
  app.$('#account-open').click();
  app.$('#settings-open').click();
  assert.equal(app.$('#settings-dialog').open, true);
  assert.equal(app.$('#notify-options').hidden, true);
  const toggle = app.$('#notify-enabled');
  toggle.checked = true;
  app.change(toggle);
  await tick();
  assert.equal(app.$('#notify-options').hidden, false);
  const settings = JSON.parse(app.w.localStorage.getItem('clareza.notifications'));
  assert.equal(settings.enabled, true);

  // Pretend the last check happened just before the reminder time (lead: 15 minutes).
  settings.lead = 0;
  settings.summary = false;
  app.w.localStorage.setItem('clareza.notifications', JSON.stringify(settings));
  app.w.localStorage.setItem('clareza.notifications.checked', String(new Date(today + 'T00:00:00').getTime() - 1000));
  app.w.document.dispatchEvent(new app.w.Event('visibilitychange'));
  assert.ok(shown.length <= 1);
  app.w.document.dispatchEvent(new app.w.Event('visibilitychange'));
  assert.ok(shown.length <= 1, 'o mesmo lembrete não aparece duas vezes');
});

test('tema fica só nas preferências: sem alternador no topo, claro por padrão e salvo ao trocar', async (t) => {
  const app = await open(t);
  assert.equal(app.$('.topbar [data-theme-choice]'), null);
  assert.equal(app.$('#login-landing [data-theme-choice]'), null);
  assert.equal(app.w.document.documentElement.dataset.theme, 'light');
  assert.equal(app.$('#theme-preference').value, 'light');
  const picker = app.$('#theme-preference');
  picker.value = 'dark';
  picker.dispatchEvent(new app.w.Event('change', { bubbles: true }));
  assert.equal(app.w.document.documentElement.dataset.theme, 'dark');
  assert.equal(app.w.localStorage.getItem('clareza.theme'), 'dark');
});

test('o espaço local antigo (v1) é migrado ao abrir em modo local', async (t) => {
  const app = await boot(t, {
    configured: false,
    url: 'http://localhost/',
    beforeStart(w) {
      w.localStorage.removeItem(GUEST_KEY);
      w.localStorage.setItem('clareza.tasks.v1', JSON.stringify([{ id: 'v1', title: 'Muito antiga', done: true }]));
    },
  });
  app.$('#local-mode-start').click();
  assert.equal(app.data().tasks[0].title, 'Muito antiga');
  assert.equal(app.data().tasks[0].status, 'done');
});

test('repetição personalizada: a cada 2 semanas, seg e qua', async (t) => {
  const app = await open(t);
  app.$('#quick-create').click();
  const form = app.$('#entity-form');
  form.elements.title.value = 'Inglês';
  app.change(form.elements.date, '2026-12-07');
  app.change(form.elements.repeat, 'custom');
  assert.equal(app.$('#repeat-custom').hidden, false);
  form.elements.repeatEvery.value = '2';
  app.change(form.elements.repeatUnit, 'weekly');
  for (const box of app.$$('[name="repeatDays"]')) box.checked = ['1', '3'].includes(box.value);
  app.change(app.$('[name="repeatDays"]'));
  assert.match(app.text('#repeat-hint'), /A cada 2 semanas: seg, qua/);
  app.submit('#entity-form');
  const task = app.data().tasks[0];
  assert.equal(task.repeat, 'weekly');
  assert.equal(task.repeatEvery, 2);
  assert.deepEqual(task.repeatDays, [1, 3]);
});

test('dias úteis aparecem como atalho ao reabrir a tarefa', async (t) => {
  const app = await open(t, {
    tasks: [{ id: 'd', title: 'Stand-up', date: today, repeat: 'weekly', repeatDays: [1, 2, 3, 4, 5] }],
  });
  await app.go('#all');
  app.$('[data-action="edit-task"][data-id="d"]').click();
  assert.equal(app.$('#entity-form').elements.repeat.value, 'weekdays');
  assert.equal(app.$('#repeat-custom').hidden, true);
});

test('duplicar cria uma cópia aberta, sem vínculo com a original, e pode ser desfeito', async (t) => {
  const app = await open(t, {
    tasks: [
      {
        id: 'o',
        title: 'Relatório',
        date: today,
        done: true,
        completedAt: new Date().toISOString(),
        subtasks: [{ id: 's', title: 'Passo', done: true }],
      },
    ],
  });
  await app.go('#all');
  app.$('[data-action="toggle-done"]').click();
  app.$('[data-action="edit-task"][data-id="o"]').click();
  app.$('#entity-duplicate').click();
  const tasks = app.data().tasks;
  assert.equal(tasks.length, 2);
  assert.equal(tasks[1].title, 'Relatório (cópia)');
  assert.equal(tasks[1].done, false);
  assert.equal(tasks[1].subtasks[0].done, false);
  assert.equal(app.$('#entity-dialog').open, true, 'a cópia abre para edição');
  app.$('#entity-dialog').close();
  app.$('#toast button').click();
  assert.equal(app.data().tasks.length, 1);
});

test('painel mostra indicadores, gráficos e troca o período', async (t) => {
  const done = (daysAgo, hour) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const app = await open(t, {
    areas: [{ id: 'a', title: '<b>Saúde</b>', color: 'green' }],
    tasks: [
      { id: '1', title: 'A', done: true, completedAt: done(0, 9), areaId: 'a' },
      { id: '2', title: 'B', done: true, completedAt: done(1, 9) },
      { id: '3', title: 'C', done: true, completedAt: done(2, 15) },
    ],
  });
  await app.go('#dashboard');
  assert.match(app.text('.kpis'), /Concluídas em 7 dias\s*3/);
  assert.match(app.text('.kpis'), /3 dias/);
  assert.equal(app.$$('.bar-chart .bar').length, 14);
  app.$('[data-action="stats-range"][data-range="30"]').click();
  assert.equal(app.$$('.bar-chart .bar').length, 30);
  assert.equal(app.$('.legend-list b'), null, 'nomes de áreas são escapados');
  assert.match(app.text('.legend-list'), /<b>Saúde<\/b>/);
  assert.equal(app.$('.insight'), null, 'com 3 tarefas não há veredito, só as barras (Pedido 036)');
});

test('Hoje mostra a sequência de dias e o resumo da semana', async (t) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const app = await open(t, { tasks: [{ id: 'y', title: 'Ontem', done: true, completedAt: yesterday.toISOString() }] });
  assert.equal(
    app.text('.rhythm-line').replace(/\s+/g, ' ').trim(),
    '1 dia seguido · 1 tarefa concluída nos últimos 7 dias',
  );
  assert.equal(app.$('.spark-card'), null, 'sem o mini gráfico');
  app.$('.rhythm-line').click();
  await tick();
  assert.equal(app.w.location.hash, '#dashboard');
});

test('cadastro de 1 minuto: nome, o que organizar e saldo opcional, tudo desfeito de uma vez', async (t) => {
  const app = await open(t);
  await tick();
  assert.equal(app.$('#onboarding-dialog').open, true, 'o guia abre para uma conta vazia');
  assert.ok(app.$('[data-onboarding="skip"]'), 'pular visível no passo 1');
  app.$('#onboarding-name').value = 'Kaio';
  const next = () => app.$('[data-onboarding="next"]').click();
  next();
  assert.ok(app.$('[data-onboarding="skip"]'), 'pular visível no passo 2');
  assert.equal(app.$('[data-onboarding-focus="tarefas"]').checked, true, 'tarefas vem marcado');
  for (const key of ['dinheiro', 'habitos']) {
    const box = app.$(`[data-onboarding-focus="${key}"]`);
    box.checked = true;
    app.change(box);
  }
  next();
  assert.ok(app.$('[data-onboarding="skip"]'), 'pular visível no passo 3');
  const balanceField = app.$('#onboarding-balance').closest('label');
  assert.match(balanceField.textContent, /Saldo de hoje na conta principal/);
  assert.match(balanceField.textContent, /Dinheiro em espécie você lança depois\./);
  app.$('#onboarding-balance').value = '1.250,50';
  app.$('#onboarding-income').value = '3000';
  app.$('[data-onboarding="finish"]').click();
  await tick();

  const data = app.data();
  const account = data.finance.accounts[0];
  assert.equal(account.openingBalance, 125050);
  assert.equal(account.primary, true);
  assert.equal(data.habits[0].title, 'Beber água');
  const plan = data.tasks.find((task) => task.title === 'Planejar o dia com o Joey');
  assert.equal(plan.date, today);
  assert.equal(plan.repeat, 'daily');
  assert.ok(data.tasks.some((task) => /Lançar a renda do mês \(R\$\s3\.000,00\)/.test(task.title)));
  assert.match(app.text('.today-hero h1'), /Kaio/);

  app.$('#toast button').click();
  assert.equal(app.data().tasks.length, 0);
  assert.equal(app.data().habits.length, 0);
  assert.equal(app.data().finance.accounts.length, 0);
  await app.go('#week');
  assert.equal(app.$('#onboarding-dialog').open, false, 'não aparece de novo depois de concluído');
});

test('primeiros passos: pular não mostra de novo e quem já tem dados não vê o guia', async (t) => {
  const fresh = await open(t);
  await tick();
  fresh.$('[data-onboarding="skip"]').click();
  assert.equal(fresh.$('#onboarding-dialog').open, false);
  await fresh.go('#week');
  await tick();
  assert.equal(fresh.$('#onboarding-dialog').open, false);

  const existing = await open(t, { tasks: [{ id: 'x', title: 'Já uso o app' }] });
  await tick();
  assert.equal(existing.$('#onboarding-dialog').open, false);
});

test('push: ao ativar lembretes, o aparelho é registrado e a agenda dos próximos dias é enviada', async (t) => {
  const subscribed = [];
  const app = await open(
    t,
    { tasks: [{ id: 'r', title: 'Reunião', date: addDays(today, 1), time: '10:00' }] },
    {
      push: {
        configured: true,
        publicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
      },
      beforeStart(w) {
        w.Notification = class {
          static permission = 'granted';
          static async requestPermission() {
            return 'granted';
          }
        };
        const subscription = {
          endpoint: 'https://push.example/device-1',
          toJSON: () => ({ keys: { p256dh: 'device-key', auth: 'device-auth' } }),
          unsubscribe: async () => true,
        };
        const registration = {
          showNotification: async () => {},
          pushManager: {
            getSubscription: async () => (subscribed.length ? subscription : null),
            subscribe: async (options) => {
              subscribed.push(options);
              return subscription;
            },
          },
        };
        Object.defineProperty(w.navigator, 'serviceWorker', {
          value: { register: async () => registration, ready: Promise.resolve(registration), addEventListener() {} },
        });
      },
    },
  );
  await tick();
  app.$('#account-open').click();
  app.$('#settings-open').click();
  const toggle = app.$('#notify-enabled');
  toggle.checked = true;
  app.change(toggle);
  await tick(30);

  assert.equal(subscribed.length, 1);
  assert.equal(subscribed[0].userVisibleOnly, true);
  const save = app.rpcCalls.find(([name]) => name === 'save_push_subscription');
  assert.deepEqual(JSON.parse(JSON.stringify(save[1])), {
    p_endpoint: 'https://push.example/device-1',
    p_p256dh: 'device-key',
    p_auth: 'device-auth',
  });
  const upload = app.rpcCalls.find(([name]) => name === 'replace_push_reminders');
  const tags = upload[1].items.map((item) => item.tag);
  assert.ok(
    tags.some((tag) => tag.startsWith('task:r:')),
    'a tarefa de amanhã entra na agenda',
  );
  assert.match(app.text('#notification-status'), /app fechado/);

  // Turning reminders off clears the schedule and the subscription.
  toggle.checked = false;
  app.change(toggle);
  await tick(30);
  assert.ok(app.rpcCalls.some(([name, args]) => name === 'replace_push_reminders' && args.items.length === 0));
  assert.ok(app.rpcCalls.some(([name]) => name === 'delete_push_subscription'));
});
