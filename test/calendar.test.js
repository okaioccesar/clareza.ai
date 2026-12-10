// /api/calendar and the iCalendar builder used by Google Agenda.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../api/calendar.ts';
import { buildCalendar } from '../src/core/ical.ts';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' };
const TOKEN = 'a'.repeat(64);
const now = new Date('2026-12-10T12:00:00Z');

async function call(handler, url) {
  let body = '';
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(text) {
      body = text;
    },
  };
  await handler({ method: 'GET', url, headers: {} }, res);
  return { status: res.statusCode, headers: res.headers, body };
}

test('gera eventos de dia inteiro, com horário e contas a pagar', () => {
  const ics = buildCalendar(
    {
      tasks: [
        { id: 't1', title: 'Prova; capítulo 2, 3', date: '2026-12-12', time: '' },
        { id: 't2', title: 'Reunião', date: '2026-12-11', time: '15:30' },
        { id: 'old', title: 'Muito antiga', date: '2025-01-01', time: '' },
      ],
      bills: [{ id: 'b1', title: 'Internet', dueDate: '2026-12-15', amount: 9990 }],
    },
    now,
  );
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.ok(
    ics.includes('SUMMARY:Prova\\; capítulo 2\\, 3\r\nDTSTART;VALUE=DATE:20261212\r\nDTEND;VALUE=DATE:20261213'),
  );
  assert.match(ics, /DTSTART:20261211T153000\r\nDTEND:20261211T160000/);
  assert.match(ics, /SUMMARY:Vence: Internet/);
  assert.match(ics, /DESCRIPTION:R\$\s99\\,90/);
  assert.doesNotMatch(ics, /Muito antiga/);
  assert.ok(
    ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75),
    'linhas dobradas',
  );
});

test('feed: token válido devolve a agenda; token errado ou ausente, 404', async () => {
  const calls = [];
  const handler = makeHandler({
    env,
    now: () => now,
    clientFactory: () => ({
      rpc: async (name, args) => {
        calls.push([name, args]);
        return args.p_token === TOKEN
          ? { data: { tasks: [{ id: 't', title: 'Entrega', date: '2026-12-11', time: '' }], bills: [] }, error: null }
          : { data: null, error: null };
      },
    }),
  });
  const ok = await call(handler, '/api/calendar?token=' + TOKEN);
  assert.equal(ok.status, 200);
  assert.match(ok.headers['Content-Type'], /text\/calendar/);
  assert.match(ok.body, /SUMMARY:Entrega/);
  assert.deepEqual(calls[0], ['calendar_feed', { p_token: TOKEN }]);

  assert.equal((await call(handler, '/api/calendar?token=' + 'b'.repeat(64))).status, 404);
  assert.equal((await call(handler, '/api/calendar')).status, 404);
  assert.equal((await call(handler, '/api/calendar?token=../../etc')).status, 404);
  assert.equal(calls.length, 2, 'formato inválido nem chega ao banco');
});
