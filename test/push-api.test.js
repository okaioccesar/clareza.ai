// /api/push: configuration, the cron secret and delivery of due reminders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../api/push.ts';

const SECRET = 'a-very-long-push-secret-with-more-than-32-chars';
const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  VAPID_PUBLIC_KEY: 'public-key',
  VAPID_PRIVATE_KEY: 'private-key',
  VAPID_SUBJECT: 'mailto:suporte@example.com',
  PUSH_SECRET: SECRET,
};

async function call(handler, { method = 'POST', authorization = 'Bearer ' + SECRET } = {}) {
  let body;
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(text) {
      body = JSON.parse(text);
    },
  };
  await handler({ method, headers: { host: 'clareza.example', authorization } }, res);
  return { status: res.statusCode, body };
}

function fakeDatabase(due) {
  const calls = [];
  return {
    calls,
    clientFactory: () => ({
      rpc: async (name, args) => {
        calls.push([name, args]);
        return name === 'claim_due_push' ? { data: due, error: null } : { data: null, error: null };
      },
    }),
  };
}

const row = (endpoint, title) => ({
  sub_endpoint: endpoint,
  sub_p256dh: 'p',
  sub_auth: 'a',
  title,
  body: 'Agora',
  tag: 't:' + title,
  task_id: '1',
});

test('GET informa se o push está configurado e só expõe a chave pública', async () => {
  const configured = await call(makeHandler({ env }), { method: 'GET' });
  assert.deepEqual(configured.body, { configured: true, publicKey: 'public-key' });
  const missing = await call(makeHandler({ env: { ...env, VAPID_PRIVATE_KEY: '' } }), { method: 'GET' });
  assert.deepEqual(missing.body, { configured: false });
  assert.doesNotMatch(JSON.stringify(configured), /private-key|very-long-push-secret/);
});

test('POST exige o segredo do agendador e não consulta o banco sem ele', async () => {
  const db = fakeDatabase([]);
  const handler = makeHandler({
    env,
    clientFactory: db.clientFactory,
    send: async () => assert.fail('não deve enviar'),
  });
  assert.equal((await call(handler, { authorization: '' })).status, 401);
  assert.equal((await call(handler, { authorization: 'Bearer ' + SECRET.replace('a', 'b') })).status, 401);
  assert.equal((await call(handler, { method: 'PUT' })).status, 405);
  assert.equal(db.calls.length, 0);
});

test('entrega os lembretes vencidos e esquece assinaturas expiradas', async () => {
  const db = fakeDatabase([
    row('https://push.example/ok', 'Reunião'),
    row('https://push.example/gone', 'Treino'),
    row('https://push.example/err', 'Ler'),
  ]);
  const sent = [];
  const send = async (subscription, payload, options) => {
    if (subscription.endpoint.endsWith('gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    if (subscription.endpoint.endsWith('err')) throw Object.assign(new Error('Busy'), { statusCode: 503 });
    sent.push({ subscription, payload: JSON.parse(payload), options });
  };
  const result = await call(makeHandler({ env, clientFactory: db.clientFactory, send }));
  assert.deepEqual(result.body, { due: 3, sent: 1, removed: 1, failed: 1 });
  assert.deepEqual(db.calls[0], ['claim_due_push', { secret: SECRET }]);
  assert.deepEqual(db.calls[1], ['remove_push_endpoint', { secret: SECRET, p_endpoint: 'https://push.example/gone' }]);
  assert.deepEqual(sent[0].payload, { title: 'Reunião', body: 'Agora', tag: 't:Reunião', taskId: '1' });
  assert.equal(sent[0].options.vapidDetails.privateKey, 'private-key');
});

test('sem configuração, POST responde 503 sem tocar no banco', async () => {
  const db = fakeDatabase([]);
  const result = await call(makeHandler({ env: { ...env, PUSH_SECRET: 'curto' }, clientFactory: db.clientFactory }));
  assert.equal(result.status, 503);
  assert.equal(db.calls.length, 0);
});
