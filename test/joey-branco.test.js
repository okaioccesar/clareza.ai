// Pedido 044 (definir/recuperar senha para quem entra com Google) e Pedido 045 (tema Branco Puro).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boot, open, tick, SESSION } from './helpers/browser.js';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ——— Pedido 045: Branco Puro ———

test('sem dourado, terracota nem lima nos estilos, páginas, ícones e scripts', () => {
  const files = [
    ...['tokens', 'base', 'components', 'layout', 'views', 'landing', 'main'].map((name) => `src/styles/${name}.css`),
    'src/index.html',
    'src/privacidade.html',
    'src/termos.html',
    'src/theme.ts',
    'src/core/finance.ts',
    'src/app/views/finance.ts',
    'src/app/views/today.ts',
    'src/app/views/dashboard.ts',
    'public/favicon.svg',
    'public/mark.svg',
    'public/manifest.webmanifest',
    'scripts/brand-assets.cjs',
    'scripts/og-image.cjs',
  ];
  const gold = ['b08a3e', 'c9a55a', '8a6a2a', 'd4b06a', 'bc9750', '765a22', '9c7a36', 'e2c887', '1f1f1d', '161616'];
  const terra = ['b0532f', 'c0603a', 'd98a66', 'b85a35', 'a04b2b'];
  const lime = ['b4ff00', 'c6ff3d', '6cc800', '7cb518', '4f8a00', 'c6f24e'];
  for (const file of files)
    for (const hex of [...gold, ...terra, ...lime])
      assert.doesNotMatch(read(file), new RegExp(hex, 'i'), `${hex} em ${file}`);
  // The palette keeps old tones only in the lists that map saved old colors.
  const palette = read('src/core/palette.ts');
  const current = palette.slice(0, palette.indexOf('const OLD_PALETTES'));
  for (const hex of [...gold, ...terra, ...lime])
    assert.doesNotMatch(current, new RegExp(hex, 'i'), `${hex} na paleta`);
  assert.match(read('scripts/brand-assets.cjs'), /BLACK = '#0A0A0A'/);
  assert.match(read('public/favicon.svg'), /fill="#0A0A0A".*fill="#FFFFFF"/);
  assert.match(read('scripts/og-image.cjs'), /fill="#0A0A0A"/);
});

test('cache e ícones joey5, theme-color branco no claro e preto no escuro', async (t) => {
  for (const file of ['src/index.html', 'src/privacidade.html', 'src/termos.html', 'public/manifest.webmanifest'])
    assert.doesNotMatch(read(file), /joey4/, file);
  assert.match(read('public/sw.js'), /joey5-/);
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.theme_color, '#ffffff');
  assert.equal(manifest.background_color, '#ffffff');
  const app = await open(t);
  const meta = () => app.$('meta[name="theme-color"]').getAttribute('content');
  assert.equal(app.w.document.documentElement.dataset.theme, 'light', 'claro continua padrão');
  assert.equal(meta(), '#ffffff');
  app.$('#settings-dialog [data-theme-choice="dark"]').click();
  assert.equal(meta(), '#000000');
  assert.equal(app.$('meta[name="apple-mobile-web-app-status-bar-style"]').getAttribute('content'), 'default');
});

test('tarefa atrasada continua identificável sem cor: ícone, texto para leitor de tela e sublinhado', async (t) => {
  const app = await open(t, {
    tasks: [{ id: 'a', title: 'Pagar IPVA', date: '2020-01-01', createdAt: '2020-01-01T00:00:00Z' }],
  });
  await app.go('#all');
  const due = app.$('.due.late');
  assert.ok(due, 'marcada como atrasada');
  assert.equal(due.getAttribute('title'), 'Atrasada');
  assert.match(due.querySelector('.sr-only').textContent, /Atrasada/);
  assert.ok(due.querySelector('svg, [data-icon], .icon'), 'tem ícone de alerta');
  const css = read('src/styles/components.css');
  const rule = css.slice(css.indexOf('.due.late {')).split('}')[0];
  assert.match(rule, /font-weight: 7\d\d/);
  assert.match(rule, /text-decoration: underline/);
});

test('áreas: tons de cinza distintos e marcador diferente (anel) para dois deles', () => {
  const css = read('src/styles/components.css');
  assert.match(css, /\.dot\.green,\s*\.dot\.purple \{[^}]*background: transparent[^}]*box-shadow: inset 0 0 0 2px/);
  const views = read('src/styles/views.css');
  assert.match(
    views,
    /:root\[data-theme='dark'\] \[data-cat\] \{[^}]*calc\(255 - r\)/,
    'categorias invertidas no escuro',
  );
});

// ——— Pedido 044: definir e recuperar senha ———

test('Você: “Definir senha” abre a conta com senha + confirmação, mínimo 8, mostrar/ocultar', async (t) => {
  const app = await open(t);
  await app.go('#space');
  assert.match(app.text('.you-card'), /Entrou com Google\? Defina uma senha para entrar também pelo app do iPhone\./);
  app.$('.you-card [data-account-action="password"]').click();
  await tick();
  assert.equal(app.$('#account-dialog').open, true);
  assert.equal(app.$('#account-password-section').hidden, false);
  assert.equal(app.w.document.activeElement.id, 'new-password');
  assert.equal(app.$('#new-password').minLength, 8);
  assert.equal(app.$('#new-password').autocomplete, 'new-password');
  assert.equal(app.$('#password-username').value, SESSION.user.email, 'gerenciador de senhas sabe a conta');

  app.$('#new-password').value = 'curta';
  app.$('#new-password-confirm').value = 'curta';
  app.submit('#password-form');
  await tick();
  assert.match(app.text('#password-message'), /pelo menos 8/);
  assert.deepEqual(app.passwordUpdates, []);

  app.$('#new-password').value = 'senha-boa-1';
  app.$('#new-password-confirm').value = 'senha-boa-2';
  app.submit('#password-form');
  await tick();
  assert.match(app.text('#password-message'), /não são iguais/);
  assert.deepEqual(app.passwordUpdates, []);

  const toggle = app.$('[data-password-toggle]');
  toggle.click();
  assert.equal(app.$('#new-password').type, 'text');
  assert.equal(app.$('#new-password-confirm').type, 'text');
  assert.equal(toggle.textContent.trim(), 'Ocultar');
  toggle.click();
  assert.equal(app.$('#new-password').type, 'password');

  app.$('#new-password-confirm').value = 'senha-boa-1';
  app.submit('#password-form');
  await tick();
  assert.deepEqual(app.passwordUpdates, ['senha-boa-1'], 'updateUser({ password })');
  assert.match(app.text('#password-message'), /Senha salva/);
  assert.equal(app.$('#new-password').value, '', 'campos limpos');
});

test('entrada: “Esqueci minha senha” envia a recuperação para a própria origem', async (t) => {
  const app = await boot(t, { url: 'https://clareza-preview.vercel.app/#today' });
  assert.match(app.text('#account-password-hint'), /Entrou só com Google\?/);
  app.$('#account-forgot').click();
  assert.equal(app.text('#account-submit'), 'Enviar recuperação');
  assert.equal(app.$('#account-password-hint').hidden, true);
  app.$('#account-email-input').value = 'pessoa@test.invalid';
  app.submit('#account-form');
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(app.resetCalls)), [
    ['pessoa@test.invalid', { redirectTo: 'https://clareza-preview.vercel.app/' }],
  ]);
  assert.match(app.text('#account-message'), /receberá as instruções/);
});

test('retorno do e-mail (PASSWORD_RECOVERY): tela para escolher a nova senha com confirmação', async (t) => {
  const app = await boot(t);
  app.auth('PASSWORD_RECOVERY', structuredClone(SESSION));
  await tick(20);
  assert.equal(app.$('#account-dialog').open, true);
  assert.equal(app.text('#account-title'), 'Escolha sua nova senha');
  assert.equal(app.text('#account-submit'), 'Salvar nova senha');
  assert.equal(app.$('#account-password-confirm-label').hidden, false);
  assert.equal(app.$('#account-signed-in').hidden, true, 'sem o resto da conta por cima');
  assert.equal(app.$('#app-shell').hidden, true, 'o espaço só abre depois de salvar');
  assert.equal(app.$('#account-password').minLength, 8);

  app.$('#account-password').value = 'nova-senha-1';
  app.$('#account-password-confirm').value = 'outra-senha';
  app.submit('#account-form');
  await tick();
  assert.match(app.text('#account-message'), /não são iguais/);
  assert.deepEqual(app.passwordUpdates, []);

  app.$('#account-password-confirm').value = 'nova-senha-1';
  app.submit('#account-form');
  await tick(20);
  assert.deepEqual(app.passwordUpdates, ['nova-senha-1']);
  assert.match(app.text('#account-message'), /Senha atualizada/);
  assert.equal(app.$('#account-password-confirm-label').hidden, true);
  assert.equal(app.$('#app-shell').hidden, false, 'depois de salvar, o espaço abre');
});

test('abrir direto em “Você” já logado mostra a conta (Sair, Definir senha), não o modo local', async (t) => {
  const app = await open(t, {}, { url: 'https://clareza.example/#space' });
  await tick(30);
  assert.ok(app.$('.you-card [data-account-action="logout"]'), 'botão Sair');
  assert.ok(app.$('.you-card [data-account-action="password"]'), 'botão Definir senha');
  assert.match(app.text('.you-card'), /Sincronizado/);
});
