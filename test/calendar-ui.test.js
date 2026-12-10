// Google Agenda link in Preferências, the per-task link and the warning about secrets in notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSecret } from '../src/core/secrets.ts';
import { dateKey } from '../src/core/dates.ts';
import { open, tick } from './helpers/browser.js';

const TOKEN = 'c'.repeat(64);

test('detecta senhas e chaves, sem alarmar texto comum', () => {
  assert.equal(findSecret('senha: minhaSenha123'), 'uma senha ou chave');
  assert.equal(findSecret('OPENAI sk-proj-abcdefghijklmnopqrstuvwxyz123456'), 'uma chave de API');
  assert.equal(findSecret('ghp_' + 'a'.repeat(36)), 'um token do GitHub');
  assert.equal(findSecret('-----BEGIN PRIVATE KEY-----'), 'uma chave privada');
  assert.equal(findSecret('Lembrar de trocar a senha do banco amanhã'), '');
  assert.equal(findSecret('Ler capítulo 3 e fazer o resumo'), '');
});

test('gera, mostra e desativa o link da agenda', async (t) => {
  let active = false;
  const app = await open(
    t,
    {},
    {
      rpcResults: {
        has_calendar_feed: () => active,
        create_calendar_feed: () => ((active = true), TOKEN),
        delete_calendar_feed: () => ((active = false), null),
      },
    },
  );
  app.$('#settings-open').click();
  await tick();
  assert.equal(app.$('#calendar-link').hidden, true);
  app.$('#calendar-create').click();
  await tick();
  assert.match(app.$('#calendar-url').value, new RegExp(`/api/calendar\\?token=${TOKEN}$`));
  assert.equal(app.$('#calendar-steps').hidden, false);
  app.$('#calendar-delete').click();
  await tick();
  assert.equal(app.$('#calendar-link').hidden, true);
  assert.ok(app.rpcCalls.some(([name]) => name === 'delete_calendar_feed'));
});

test('tarefa com prazo tem link para o Google Agenda', async (t) => {
  const app = await open(t, { tasks: [{ id: 'x', title: 'Prova de cálculo', date: dateKey(), time: '14:00' }] });
  await app.go('#today');
  app.$('[data-action="edit-task"][data-id="x"]').click();
  const link = app.$('#entity-gcal');
  assert.equal(link.hidden, false);
  const url = new URL(link.href);
  assert.equal(url.hostname, 'calendar.google.com');
  assert.equal(url.searchParams.get('text'), 'Prova de cálculo');
  assert.match(url.searchParams.get('dates'), /T140000\/\d{8}T143000$/);
});

test('página com senha mostra aviso', async (t) => {
  const app = await open(t, {
    pages: [{ id: 'pg', title: 'Acessos', blocks: [{ id: 'b', type: 'text', text: 'token: abc123def456' }] }],
  });
  await app.go('#page/pg');
  assert.match(app.text('.secret-warning'), /parece ter uma senha ou chave/);
});
