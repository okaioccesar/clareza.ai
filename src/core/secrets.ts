/**
 * Detects text that looks like a password, API key or token, so the app can warn before
 * it sits in a note. Secrets belong in a password manager or in environment variables.
 */
const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'uma chave privada'],
  [/\b(sk|rk)-(ant-|proj-|live_|test_)?[A-Za-z0-9_-]{20,}/, 'uma chave de API'],
  [/\bsb_secret_[A-Za-z0-9_-]{10,}/, 'uma chave secreta do Supabase'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'um token do GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'uma chave da AWS'],
  [/\bxox[abpr]-[A-Za-z0-9-]{10,}/, 'um token do Slack'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'uma chave do Google'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'um token de acesso'],
  [/\b(senha|password|passwd|pwd|token|api[ _-]?key|secret|segredo|chave)\b\s*[:=]\s*\S{6,}/i, 'uma senha ou chave'],
];

/** What the text seems to contain (e.g. "uma chave de API"), or '' when nothing was found. */
export function findSecret(text: string): string {
  if (!text || text.length < 8) return '';
  for (const [pattern, label] of PATTERNS) if (pattern.test(text)) return label;
  return '';
}
