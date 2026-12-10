/** Warns, once per field, when a note seems to hold a password, token or API key. */
import { findSecret } from '../core/secrets.ts';
import { toast } from './toast.ts';

const warned = new Set<string>();

export function warnSecret(field: string, text: string) {
  const found = findSecret(text);
  if (!found || warned.has(field)) return;
  warned.add(field);
  toast(
    `Isso parece ${found}. Não guarde senhas e tokens em notas: use um gerenciador de senhas ou variáveis de ambiente.`,
  );
}
