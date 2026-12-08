/**
 * /api/push
 *
 * GET  → whether push is configured and the public VAPID key the browser subscribes with.
 * POST → called every minute by Supabase pg_cron with `Authorization: Bearer PUSH_SECRET`.
 *        Claims the reminders that are due and delivers them with Web Push.
 *
 * Environment: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: URL),
 * PUSH_SECRET (same value as 'push_secret' in private.app_settings), SUPABASE_URL and
 * SUPABASE_PUBLISHABLE_KEY. No service_role key is used.
 */
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { configuration, json, type Request, type Response } from '../server/http.ts';

interface Due {
  sub_endpoint: string;
  sub_p256dh: string;
  sub_auth: string;
  title: string;
  body: string;
  tag: string;
  task_id: string;
}

type Sender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options: object,
) => Promise<unknown>;

const MAX_PER_RUN = 500;

export function pushConfig(env: NodeJS.ProcessEnv = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY || '';
  const privateKey = env.VAPID_PRIVATE_KEY || '';
  const secret = env.PUSH_SECRET || '';
  if (!publicKey || !privateKey || secret.length < 32) return null;
  return { publicKey, privateKey, secret, subject: env.VAPID_SUBJECT || 'https://clareza-lake.vercel.app' };
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function makeHandler({
  env = process.env,
  clientFactory = createClient as never as (
    url: string,
    key: string,
    options: object,
  ) => {
    rpc(name: string, args?: object): Promise<{ data: unknown; error: unknown }>;
  },
  send = webpush.sendNotification as Sender,
} = {}) {
  return async function handler(req: Request, res: Response) {
    const push = pushConfig(env);
    if (req.method === 'GET')
      return json(res, 200, push ? { configured: true, publicKey: push.publicKey } : { configured: false });
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return json(res, 405, { error: 'Método não permitido.' });
    }
    if (!push) return json(res, 503, { error: 'Notificações push não configuradas.' });
    const authorization = String(req.headers.authorization || '');
    if (!authorization.startsWith('Bearer ') || !sameSecret(authorization.slice(7), push.secret))
      return json(res, 401, { error: 'Não autorizado.' });
    const supabase = configuration(env);
    if (!supabase) return json(res, 503, { error: 'As contas ainda não estão configuradas.' });

    const client = clientFactory(supabase.url, supabase.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (url: string, options: RequestInit) => fetch(url, { ...options, signal: AbortSignal.timeout(15000) }),
      },
    });
    const claimed = await client.rpc('claim_due_push', { secret: push.secret });
    if (claimed.error) return json(res, 503, { error: 'Não foi possível ler os lembretes.' });
    const due = ((claimed.data as Due[] | null) ?? []).slice(0, MAX_PER_RUN);

    const options = {
      vapidDetails: { subject: push.subject, publicKey: push.publicKey, privateKey: push.privateKey },
      TTL: 60 * 60,
      urgency: 'high',
    };
    let sent = 0;
    let removed = 0;
    let failed = 0;
    await Promise.all(
      due.map(async (item) => {
        const payload = JSON.stringify({ title: item.title, body: item.body, tag: item.tag, taskId: item.task_id });
        try {
          await send(
            { endpoint: item.sub_endpoint, keys: { p256dh: item.sub_p256dh, auth: item.sub_auth } },
            payload,
            options,
          );
          sent++;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          // The browser unsubscribed or the subscription expired: forget it.
          if (status === 404 || status === 410) {
            await client.rpc('remove_push_endpoint', { secret: push.secret, p_endpoint: item.sub_endpoint });
            removed++;
          } else failed++;
        }
      }),
    );
    return json(res, 200, { due: due.length, sent, removed, failed });
  };
}

export default makeHandler();
