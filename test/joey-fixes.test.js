// Fixes from Kaio's phone test (Pedidos 016/017): week, "Você", sign-in and the service worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { addDays, dateKey } from '../src/core/dates.ts';
import { blankTask } from '../src/core/workspace.ts';
import { billsForToday, moneyLine, normalizeFinance } from '../src/core/finance.ts';
import { open } from './helpers/browser.js';

const today = dateKey();

test('Semana: “Sem data” mostra 5 tarefas e “Ver todas”; contagem do dia conta as concluídas', async (t) => {
  const undated = Array.from({ length: 12 }, (_, i) => blankTask({ title: `Solta ${i + 1}` }));
  const app = await open(t, {
    tasks: [
      ...undated,
      { ...blankTask({ title: 'Feita', date: today }), done: true },
      blankTask({ title: 'Aberta', date: today }),
    ],
  });
  await app.go('#week');
  assert.equal(app.w.document.querySelectorAll('.unscheduled .week-task').length, 5);
  assert.match(app.text('[data-action="week-undated-all"]'), /Ver todas \(12\)/);
  app.$('[data-action="week-undated-all"]').click();
  assert.equal(app.w.document.querySelectorAll('.unscheduled .week-task').length, 12);
  assert.equal(app.text('.day-column.today .day-heading .count').trim(), '1/2');
});

test('Você: cartão da conta com Ajustes (onde fica o tema) e entrar/sair no topo do Meu espaço', async (t) => {
  const app = await open(t);
  await app.go('#space');
  const card = app.$('.you-card');
  assert.ok(card);
  assert.equal(card.querySelector('[data-theme-choice]'), null, 'o tema mora nas preferências');
  assert.ok(card.querySelector('[data-action="open-settings"]'));
  assert.ok(card.querySelector('[data-account-action="logout"]'), 'conta conectada: Sair');
  card.querySelector('[data-action="open-settings"]').click();
  assert.equal(app.$('#settings-dialog').open, true);
});

test('entrada: título da aba “Joey”, “Boas-vindas”, mostrar senha e modo local escondido por padrão', async (t) => {
  const html = fs.readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="local-mode" hidden>/);
  assert.match(html, /Boas-vindas ao/);
  assert.doesNotMatch(html, /Bem-vindo/);
  const app = await open(t);
  const password = app.$('#account-password');
  app.$('#account-password-toggle').click();
  assert.equal(password.type, 'text');
  app.$('#account-password-toggle').click();
  assert.equal(password.type, 'password');
});

test('ícones e service worker: cache “joey4-*” versionado, ícones com ?v= e sem tocar nos dados', () => {
  const sw = fs.readFileSync(new URL('../dist/sw.js', import.meta.url), 'utf8');
  assert.match(sw, /const CACHE = `joey4-\$\{VERSION\}`/);
  assert.match(sw, /const ICONS = '\?v=joey4'/);
  assert.doesNotMatch(sw, /%VERSION%/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.doesNotMatch(sw, /localStorage\.|indexedDB/);
  const manifest = JSON.parse(fs.readFileSync(new URL('../dist/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.name, 'Joey');
  assert.equal(manifest.short_name, 'Joey');
  assert.ok(manifest.icons.every((icon) => icon.src.includes('?v=joey4')));
  assert.equal(manifest.theme_color, '#ffffff');
  const html = fs.readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
  assert.match(html, /rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png\?v=/);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest\?v=/);
  assert.match(html, /apple-mobile-web-app-title" content="Joey"/);
});

test('mesma fonte de verdade: conta atrasada no topo também está entre as urgentes do painel', () => {
  const finance = normalizeFinance({
    accounts: [{ id: 'a', name: 'Banco', kind: 'checking', color: 'blue', openingBalance: 1000 }],
    bills: [{ id: 'b', kind: 'bill', title: 'Aluguel', amount: 500, dueDate: addDays(today, -1), monthly: true }],
  });
  const line = moneyLine(finance, today);
  const { urgent } = billsForToday(finance, today);
  assert.equal(line.alert, true);
  assert.equal(urgent[0].title, line.next.title);
});
