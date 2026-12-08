/**
 * DELETE /api/account — permanently deletes the signed-in account.
 * The user's own token is validated on the server; the database function only ever
 * deletes `auth.uid()`, so a request can never remove someone else's account.
 */
import { createClient } from '@supabase/supabase-js';
import { configuration, json, sameOrigin, type Request, type Response } from '../server/http.ts';

export function makeHandler({ env = process.env, clientFactory = createClient } = {}) {
  return async function handler(req: Request, res: Response) {
    if (req.method !== 'DELETE') {
      res.setHeader('Allow', 'DELETE');
      return json(res, 405, { error: 'Método não permitido.' });
    }
    if (!sameOrigin(req)) return json(res, 403, { error: 'Use o próprio aplicativo para excluir a conta.' });
    const config = configuration(env);
    if (!config) return json(res, 503, { error: 'As contas ainda não estão configuradas.' });
    const authorization = req.headers.authorization || '';
    if (!/^Bearer \S+$/i.test(authorization) || authorization.length > 16000)
      return json(res, 401, { error: 'Entre na sua conta para excluí-la.' });
    const token = authorization.slice(7);
    try {
      const client = clientFactory(config.url, config.key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: {
          headers: { Authorization: `Bearer ${token}` },
          fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(15000) }),
        },
      });
      const { data: auth, error: authError } = await client.auth.getUser(token);
      if (authError || !auth.user || auth.user.is_anonymous)
        return json(res, 401, { error: 'Sua sessão expirou. Entre novamente para excluir a conta.' });
      const { error } = await client.rpc('delete_own_account');
      if (error) return json(res, 503, { error: 'Não foi possível excluir a conta agora. Tente novamente.' });
      return json(res, 200, { deleted: true });
    } catch {
      return json(res, 503, { error: 'Sem conexão com a conta. Tente novamente.' });
    }
  };
}

export default makeHandler();
