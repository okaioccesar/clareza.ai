/**
 * /api/calendar?token=…
 *
 * Private iCalendar feed for Google Agenda and other calendar apps: open tasks with a
 * deadline and bills to pay. The token is created in the app (Preferências → Google Agenda)
 * and checked by the database function calendar_feed, which returns only titles, dates,
 * times and amounts. Uses the publishable key; no service_role key is needed.
 */
import { createClient } from '@supabase/supabase-js';
import { brand } from '../src/brand.ts';
import { buildCalendar, type FeedBill, type FeedTask } from '../src/core/ical.ts';
import { configuration, type Request, type Response } from '../server/http.ts';

type Client = { rpc(name: string, args?: object): Promise<{ data: unknown; error: unknown }> };

function text(res: Response, status: number, body: string, type = 'text/plain; charset=utf-8') {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end(body);
}

export function makeHandler({
  env = process.env,
  clientFactory = createClient as never as (url: string, key: string, options: object) => Client,
  now = () => new Date(),
} = {}) {
  return async function handler(req: Request, res: Response) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return text(res, 405, 'Método não permitido.');
    }
    const token = new URL(req.url || '/', 'http://localhost').searchParams.get('token') || '';
    if (!/^[0-9a-f]{64}$/.test(token)) return text(res, 404, 'Agenda não encontrada.');
    const supabase = configuration(env);
    if (!supabase) return text(res, 503, 'As contas ainda não estão configuradas.');
    const client = clientFactory(supabase.url, supabase.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: {
        fetch: (url: string, options: RequestInit) => fetch(url, { ...options, signal: AbortSignal.timeout(15000) }),
      },
    });
    const result = await client.rpc('calendar_feed', { p_token: token });
    if (result.error) return text(res, 503, 'Não foi possível ler a agenda agora.');
    const feed = result.data as { tasks?: FeedTask[]; bills?: FeedBill[] } | null;
    if (!feed) return text(res, 404, `Agenda não encontrada. Gere um novo link no ${brand.name}.`);
    const body = buildCalendar({ tasks: feed.tasks ?? [], bills: feed.bills ?? [] }, now());
    res.setHeader('Content-Disposition', `inline; filename="${brand.slug}.ics"`);
    return text(res, 200, req.method === 'HEAD' ? '' : body, 'text/calendar; charset=utf-8');
  };
}

export default makeHandler();
