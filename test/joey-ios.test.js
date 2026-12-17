// Pedido 043: tema escuro fácil no iPhone e sessão que fica no app da tela de início.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boot, open, tick } from './helpers/browser.js';

const meta = (app) => app.$('meta[name="theme-color"]').getAttribute('content');
const pressed = (app, choice) => app.$(`#settings-dialog [data-theme-choice="${choice}"]`).getAttribute('aria-pressed');

test('Preferências: Claro/Escuro/Sistema em botões grandes, troca na hora, salva e pinta a barra do iPhone', async (t) => {
  const app = await open(t);
  assert.equal(app.$('#theme-preference'), null, 'sem select nativo pequeno');
  assert.equal(app.$('meta[name="apple-mobile-web-app-status-bar-style"]').getAttribute('content'), 'default');
  assert.equal(pressed(app, 'light'), 'true');
  assert.equal(meta(app), '#ffffff');
  app.$('#settings-dialog [data-theme-choice="dark"]').click();
  assert.equal(app.w.document.documentElement.dataset.theme, 'dark');
  assert.equal(app.w.localStorage.getItem('clareza.theme'), 'dark');
  assert.equal(meta(app), '#000000', 'theme-color acompanha o tema');
  assert.equal(pressed(app, 'dark'), 'true');
  assert.equal(pressed(app, 'light'), 'false');
  app.$('#settings-dialog [data-theme-choice="system"]').click();
  assert.equal(app.w.localStorage.getItem('clareza.theme'), 'system');
  assert.equal(pressed(app, 'system'), 'true');
});

test('tema escolhido volta ao reabrir o app', async (t) => {
  const app = await boot(t, {
    signedIn: true,
    beforeStart: (w) => w.localStorage.setItem('clareza.theme', 'dark'),
  });
  assert.equal(app.w.document.documentElement.dataset.theme, 'dark');
  assert.equal(meta(app), '#000000');
});

test('atalho no “Você”: um toque alterna claro/escuro e fica salvo', async (t) => {
  const app = await open(t);
  await app.go('#space');
  const toggle = app.$('.you-card [data-theme-toggle]');
  assert.ok(toggle, 'atalho de tema no cartão Você');
  toggle.click();
  assert.equal(app.w.document.documentElement.dataset.theme, 'dark');
  assert.equal(app.w.localStorage.getItem('clareza.theme'), 'dark');
  assert.equal(meta(app), '#000000');
  app.$('.you-card [data-theme-toggle]').click();
  assert.equal(app.w.document.documentElement.dataset.theme, 'light');
  assert.equal(meta(app), '#ffffff');
});

test('auth: sessão salva no localStorage do app, renovada sozinha, PKCE e retorno à origem atual', async (t) => {
  const app = await boot(t, { url: 'https://clareza-lake.vercel.app/#today' });
  const auth = app.clientOptions.auth;
  assert.equal(auth.persistSession, true);
  assert.equal(auth.autoRefreshToken, true);
  assert.equal(auth.flowType, 'pkce');
  assert.equal(auth.detectSessionInUrl, true);
  assert.equal(auth.storage, app.w.localStorage);
  app.$('#account-open').click();
  app.$('#account-google').click();
  await tick();
  const options = app.oauthCalls[0].options;
  assert.equal(options.redirectTo, 'https://clareza-lake.vercel.app/');
  assert.equal(options.skipBrowserRedirect, false, 'mesma janela, sem popup');
});

test('manifest: start_url e scope na raiz, id estável, standalone', () => {
  const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.id, '/');
  assert.equal(manifest.display, 'standalone');
  assert.doesNotMatch(JSON.stringify(manifest), /https?:\/\//, 'sem domínio fixo');
});

test('dica de e-mail e senha aparece só no app da tela de início do iPhone', async (t) => {
  const web = await boot(t);
  assert.equal(web.$('#account-ios-hint').hidden, true);
  const ios = await boot(t, {
    beforeStart: (w) => Object.defineProperty(w.navigator, 'standalone', { value: true }),
  });
  assert.equal(ios.$('#account-ios-hint').hidden, false);
});
