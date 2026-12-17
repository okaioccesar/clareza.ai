/**
 * Accounts and sync (Supabase auth + /api/workspace).
 *
 * - The workspace is only shown after a session is restored (the landing is shown otherwise).
 * - Each account has its own offline copy; guest data is never uploaded without an explicit import.
 * - Writes carry the last known revision; the server rejects stale writes and the user picks a version.
 */
import type { Workspace } from '../../core/model.ts';
import { dateKey } from '../../core/dates.ts';
import { merge, newId, normalize } from '../../core/workspace.ts';
import { empty, equal, hasContent, parseCache, reconcile, type CacheRecord } from '../../core/sync.ts';
import { $, downloadJSON, maybe, plural, storage } from '../dom.ts';
import { GUEST_KEY, readGuest, saveGuest, setStatus, store, useSaver } from '../store.ts';
import { toast } from '../toast.ts';
import { pageTitle, render } from '../render.ts';
import { ui } from '../ui.ts';
import { LOCKED_EVENT, PROFILE_EVENT, profile } from '../session.ts';
import { brand } from '../../brand.ts';

type Phase = 'local' | 'connecting' | 'clean' | 'pending' | 'offline' | 'conflict' | 'expired' | 'error';
type AuthMode = 'signin' | 'signup' | 'reset' | 'recovery';

interface User {
  id: string;
  email?: string;
  is_anonymous?: boolean;
  user_metadata?: Record<string, string | undefined>;
}
interface Session {
  access_token: string;
  user: User;
}
interface AuthResult<T> {
  data: T;
  error?: { code?: string; message?: string } | null;
}
/** The subset of the Supabase client used here (also implemented by test doubles). */
interface AuthClient {
  auth: {
    onAuthStateChange(listener: (event: string, session: Session | null) => void): unknown;
    getSession(): Promise<AuthResult<{ session: Session | null }>>;
    getUser(): Promise<AuthResult<{ user: User }>>;
    signInWithOAuth(options: unknown): Promise<AuthResult<unknown>>;
    signInWithPassword(credentials: {
      email: string;
      password: string;
    }): Promise<AuthResult<{ session: Session | null }>>;
    signUp(input: unknown): Promise<AuthResult<unknown>>;
    resetPasswordForEmail(email: string, options: unknown): Promise<AuthResult<unknown>>;
    updateUser(input: unknown): Promise<AuthResult<{ user: User }>>;
    signOut(options: unknown): Promise<AuthResult<unknown> | { error?: unknown }>;
  };
  rpc(name: string, args?: object): Promise<{ data: unknown; error?: unknown }>;
  storage: {
    from(bucket: string): {
      upload(path: string, file: Blob, options: unknown): Promise<{ error?: unknown }>;
      createSignedUrl(path: string, seconds: number): Promise<{ data?: { signedUrl: string } | null; error?: unknown }>;
      remove(paths: string[]): Promise<{ error?: unknown }>;
      list(folder: string, options?: unknown): Promise<{ data?: { name: string }[] | null; error?: unknown }>;
    };
  };
}

/** Private bucket created by supabase/migrations/*_private_profile_photos.sql. */
const PHOTO_BUCKET = 'profile-photos';
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
declare global {
  interface Window {
    ClarezaAuth?: { createClient(url: string, key: string, options: unknown): AuthClient };
    ClarezaAccount?: typeof accountApi;
  }
}

interface RemoteResult {
  user: { id: string; email?: string };
  revision: number;
  data?: unknown;
  conflict: boolean;
}

const MESSAGES: Record<Phase, string> = {
  local: 'Salvo neste navegador',
  connecting: 'Conectando sua conta…',
  clean: 'Sincronizado',
  pending: 'Salvo neste navegador · sincronizando…',
  offline: 'Salvo neste navegador · sem conexão',
  conflict: 'Duas versões · escolha como continuar',
  expired: 'Entre novamente para sincronizar',
  error: 'Não foi possível sincronizar',
};

const cacheKey = (id: string) => `${GUEST_KEY}.account.${id}`;
const httpError = (message: string, status?: number) => Object.assign(new Error(message), { status });

// ——— State ———
let client: AuthClient | null = null;
let session: Session | null = null;
let account: { id: string; email?: string } | null = null;
let initializing = true;
let available = false;
let connecting = false;
let generation = 0;
let revision = 0;
let dirty = false;
let writeId = newId();
let phase: Phase = 'local';
let conflict: RemoteResult | null = null;
let flight: { generation: number; id: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let lastData = '';
let lastCacheRaw = '';
let authMode: AuthMode = 'signin';
let busy = false;
let reconnecting = false;
let latestBackup = '';
let publicConfig: { url: string; publishableKey: string } | null = null;
let googleEnabled: boolean | null = null;
let checkingGoogle = false;
let localMode = false;
let retrying = false;
let guestError = '';
/** The profile the "Você" card was last rendered with. */
let shownProfile = '';

const dialog = () => $<HTMLDialogElement>('#account-dialog');
const returnUrl = new URL(location.href);
const returnHash = new URLSearchParams(returnUrl.hash.slice(1));
const returnError = returnUrl.searchParams.get('error') || returnHash.get('error');
const returnCode = returnUrl.searchParams.has('code');

/**
 * Where Supabase sends the person back after Google / e-mail links (Pedido 043): always this same
 * origin (clareza-lake.vercel.app, a preview or localhost), never an old domain. On the iPhone the
 * Home Screen app keeps its own storage, separate from Safari, so the return has to land here.
 */
export const authRedirectUrl = () => new URL('/', location.origin).href;

/** iPhone/iPad app opened from the Home Screen icon (its storage is not Safari's). */
const isIosStandalone = () =>
  (navigator as { standalone?: boolean }).standalone === true ||
  (/iphone|ipad|ipod/i.test(navigator.userAgent) && window.matchMedia?.('(display-mode: standalone)').matches);

/**
 * Supabase session options: kept in this app's localStorage (persistSession), renewed by itself
 * (autoRefreshToken) and, with PKCE, the Google return (?code=) is exchanged here by
 * detectSessionInUrl — the code verifier stays in the same storage that started the login.
 */
export function authOptions() {
  let local: Storage | undefined;
  try {
    local = window.localStorage;
  } catch {
    local = undefined; // Blocked storage: Supabase keeps the session in memory for this visit.
  }
  return {
    auth: {
      flowType: 'pkce' as const,
      storageKey: 'clareza.auth',
      ...(local ? { storage: local } : {}),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  };
}

/** Minimum password length for new passwords (sign up, recovery and "Definir senha"). */
export const PASSWORD_MIN = 8;

/** Why a new password can't be saved yet, or '' when it is fine. */
export function passwordProblem(password: string, confirm: string): string {
  if (password.length < PASSWORD_MIN) return `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`;
  if (password !== confirm) return 'As duas senhas não são iguais.';
  return '';
}

function message(text: string, error = false) {
  const element = $('#account-message');
  element.textContent = text;
  element.classList.toggle('error', error);
}

function guestData(): Workspace {
  return readGuest();
}

function persist() {
  if (!account) return;
  const key = cacheKey(account.id);
  const existing = localStorage.getItem(key);
  if (existing && existing !== lastCacheRaw) {
    // Another tab wrote pending changes; keep them as a backup before overwriting.
    const other = parseCache(existing);
    if (other?.dirty && !equal(other.data, store.data))
      backup(other.data, 'Alterações de outra aba antes desta gravação');
  }
  const raw = JSON.stringify({ format: 1, revision, data: store.data, dirty, writeId } satisfies CacheRecord);
  localStorage.setItem(key, raw);
  lastCacheRaw = raw;
}

function backup(data: Workspace, label: string) {
  const key = `${cacheKey(account!.id)}.backup.${Date.now()}.${newId()}`;
  localStorage.setItem(key, JSON.stringify({ label, data, createdAt: new Date().toISOString() }));
  latestBackup = key;
}

// ——— Landing / workspace gate ———
const dialogHome = document.createComment('account-dialog-home');

function updateAccess() {
  const shell = $('#app-shell');
  const landing = $('#login-landing');
  const slot = $('#login-auth-slot');
  const unlocked =
    localMode || (!!account && !!session && !connecting && phase !== 'expired' && authMode !== 'recovery');
  const wasUnlocked = !shell.hidden;
  const loading = !localMode && (initializing || connecting);
  $('#session-loading').hidden = !loading;
  shell.hidden = !unlocked || loading;
  shell.toggleAttribute('inert', shell.hidden);
  landing.hidden = unlocked || loading;
  document.title = pageTitle();
  if (wasUnlocked && !unlocked) document.dispatchEvent(new Event(LOCKED_EVENT));
  if (loading) {
    if (dialog().open) dialog().close();
    return;
  }
  if (unlocked) {
    if (dialog().parentNode === slot) {
      dialog().close();
      dialogHome.after(dialog());
      $('#view').focus();
    }
  } else {
    document
      .querySelectorAll<HTMLDialogElement>('dialog[open]')
      .forEach((modal) => modal !== dialog() && modal.close());
    if (dialog().parentNode !== slot) {
      if (dialog().open) dialog().close();
      slot.append(dialog());
    }
    dialog().open = true;
  }
}

function displayName(): string {
  const meta = session?.user?.user_metadata;
  return meta?.display_name || meta?.full_name || account?.email || '';
}

function update() {
  updateAccess();
  const signedIn = !!account;
  setStatus(
    signedIn || connecting ? MESSAGES[phase] : localMode ? 'Modo local' : MESSAGES.local,
    signedIn && ['offline', 'conflict', 'expired', 'error'].includes(phase),
  );
  profile.name = displayName();
  profile.email = account?.email || '';
  profile.signedIn = signedIn;
  profile.status = signedIn ? MESSAGES[phase] : localMode ? 'Modo local' : MESSAGES.local;
  // "Você" shows the account card: keep it current (only that view, only when it shows something
  // older — also when the change happened while the space was still hidden, e.g. opening on #space).
  const shown = `${profile.name}|${profile.email}|${profile.signedIn}|${profile.status}`;
  if (shown !== shownProfile && !$('#app-shell').hidden && ui.route.view === 'space') {
    shownProfile = shown;
    render();
  }
  $('#profile-name').textContent = profile.name || 'Espaço pessoal';
  document.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: signedIn ? session?.user : null }));
  $('#profile-status').textContent = signedIn ? MESSAGES[phase] : localMode ? 'Modo local' : MESSAGES.local;
  $('#account-button-label').textContent = signedIn ? 'Minha conta' : 'Entrar ou criar conta';
  $('#account-open').title = signedIn ? 'Conta e preferências' : 'Entrar ou criar conta';
  $('#account-signed-in').hidden = !signedIn || authMode === 'recovery';
  $('#account-auth').hidden = signedIn && !reconnecting && phase !== 'expired';
  $('#account-title').textContent =
    authMode === 'recovery' ? 'Escolha sua nova senha' : signedIn ? 'Sua conta' : 'Entre no seu espaço.';
  maybe('.account-intro')?.toggleAttribute('hidden', signedIn);
  $('#account-email').textContent = account?.email || '';
  $<HTMLInputElement>('#password-username').value = account?.email || '';
  $<HTMLButtonElement>('#password-submit').disabled = busy || connecting;
  $('#account-sync-description').textContent = MESSAGES[phase];
  $('#account-conflict').hidden = !conflict;
  $('#account-backup').hidden = !latestBackup;
  $('#account-import').hidden = true;
  if (signedIn) {
    try {
      const guest = guestData();
      if (hasContent(guest)) {
        $('#account-import').hidden = false;
        $('#account-import-description').textContent =
          `Este navegador tem ${plural(guest.tasks.length, 'tarefa', 'tarefas')}, ${plural(guest.projects.length, 'projeto', 'projetos')} e ${plural(guest.pages.length, 'página', 'páginas')} no modo local.`;
      }
    } catch {
      /* Unreadable guest data is simply not offered for import. */
    }
  }
  const banner = signedIn && ['offline', 'conflict', 'expired', 'error'].includes(phase);
  $('#sync-banner').hidden = !banner;
  $('#sync-banner-text').textContent =
    phase === 'conflict'
      ? 'Outro dispositivo alterou o espaço. Suas alterações foram preservadas; escolha como continuar.'
      : MESSAGES[phase];

  const offline = navigator.onLine === false;
  // Stays enabled when the accounts are unavailable: the error only appears if the person tries to enter.
  $<HTMLButtonElement>('#account-submit').disabled = busy || connecting;
  $('#account-google-section').hidden = authMode === 'reset' || authMode === 'recovery';
  $<HTMLButtonElement>('#account-google').disabled =
    !available || busy || connecting || googleEnabled !== true || offline;
  // While the accounts and the Google check load (a few seconds on a phone), say so instead of a dim button.
  $('#account-google-label').textContent =
    !offline && (initializing || checkingGoogle) ? 'Carregando…' : 'Continuar com Google';
  $('#account-google-status').textContent = offline
    ? 'Conecte-se à internet para entrar com Google.'
    : !available
      ? ''
      : checkingGoogle
        ? 'Verificando acesso com Google…'
        : googleEnabled === false
          ? 'O acesso com Google estará disponível em breve.'
          : googleEnabled === null
            ? 'Google indisponível no momento. Você pode entrar por e-mail.'
            : '';
  document
    .querySelectorAll<HTMLButtonElement>('[data-auth-mode], #account-forgot, [data-account-action]')
    .forEach((b) => (b.disabled = busy || connecting));
}

async function checkGoogle() {
  if (!publicConfig || checkingGoogle) return;
  checkingGoogle = true;
  update();
  try {
    const response = await fetch(publicConfig.url.replace(/\/$/, '') + '/auth/v1/settings', {
      headers: { apikey: publicConfig.publishableKey },
      signal: AbortSignal.timeout?.(8000),
    });
    if (!response.ok) throw new Error('Provider unavailable');
    const settings = await response.json();
    googleEnabled = settings.external?.google === true;
  } catch {
    googleEnabled = null;
  } finally {
    checkingGoogle = false;
    update();
  }
}

function cleanAuthReturn() {
  const url = new URL(location.href);
  for (const name of ['error', 'error_code', 'error_description', 'code']) url.searchParams.delete(name);
  const hash = new URLSearchParams(url.hash.slice(1));
  if (hash.has('error')) {
    for (const name of ['error', 'error_code', 'error_description']) hash.delete(name);
    url.hash = hash.toString();
  }
  history.replaceState(null, '', url.href);
}

function showReturnError() {
  cleanAuthReturn();
  message(
    returnError === 'access_denied'
      ? 'Entrada cancelada. Você pode tentar novamente.'
      : isIosStandalone()
        ? 'O Google terminou fora do app. Entre aqui com e-mail e senha para o Joey lembrar de você.'
        : 'Não foi possível concluir o acesso. O link pode ter expirado; tente entrar novamente.',
    true,
  );
  openAccount();
}

function setPhase(value: Phase) {
  phase = value;
  update();
}

// ——— Server ———
async function callApi(method: 'GET' | 'PUT', body?: unknown, active = session): Promise<RemoteResult> {
  if (!active?.access_token) throw httpError('Entre novamente para sincronizar.', 401);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch('/api/workspace', {
      method,
      headers: {
        Authorization: 'Bearer ' + active.access_token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok && response.status !== 409)
      throw httpError(result.error || 'Não foi possível sincronizar.', response.status);
    if (!result.user?.id || !Number.isSafeInteger(result.revision))
      throw new Error('A conta retornou dados inválidos.');
    if (result.user.id !== active.user.id) throw httpError('A sessão não corresponde à conta. Entre novamente.', 401);
    return { ...result, conflict: response.status === 409 };
  } finally {
    clearTimeout(timeout);
  }
}

async function freshSession(owner = account?.id): Promise<Session> {
  const result = await client!.auth.getSession();
  const active = result.data?.session;
  if (result.error || !active || active.user.id !== owner)
    throw httpError('Sua sessão mudou. Entre novamente para sincronizar.', 401);
  return active;
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(flush, 700);
}

/** Saver used while signed in: local cache first, then a debounced upload. */
function saveAccount(): boolean {
  const serialized = JSON.stringify(store.data);
  const previous = { dirty, writeId, lastData };
  if (serialized !== lastData) {
    dirty = true;
    writeId = newId();
    lastData = serialized;
  }
  try {
    persist();
  } catch {
    ({ dirty, writeId, lastData } = previous);
    setPhase('error');
    toast('Não foi possível salvar nesta conta. Exporte uma cópia para preservar as alterações.');
    return false;
  }
  if (dirty && !conflict) {
    setPhase(navigator.onLine === false ? 'offline' : 'pending');
    schedule();
  } else update();
  return true;
}

async function flush() {
  if (!account || !dirty || conflict || flight || connecting) return;
  if (navigator.onLine === false) return setPhase('offline');
  const operation = { generation, id: account.id };
  const payload = JSON.parse(JSON.stringify(store.data));
  const sent = JSON.stringify(payload);
  const sentId = writeId;
  const expected = revision;
  flight = operation;
  setPhase('pending');
  try {
    const active = await freshSession(operation.id);
    if (operation.generation !== generation) return;
    const result = await callApi('PUT', { data: payload, revision: expected, writeId: sentId }, active);
    if (operation.generation !== generation || operation.id !== account?.id) return;
    if (result.conflict) {
      conflict = result;
      return setPhase('conflict');
    }
    revision = result.revision;
    dirty = JSON.stringify(store.data) !== sent;
    persist();
    setPhase(dirty ? 'pending' : 'clean');
  } catch (error) {
    if (operation.generation === generation) {
      setPhase((error as { status?: number }).status === 401 ? 'expired' : 'offline');
      message((error as Error).message, true);
    }
  } finally {
    if (flight === operation) {
      flight = null;
      if (dirty && phase === 'pending') schedule();
    }
  }
}

function restoreGuest() {
  clearTimeout(timer);
  generation++;
  flight = null;
  account = null;
  revision = 0;
  dirty = false;
  conflict = null;
  latestBackup = '';
  lastCacheRaw = '';
  reconnecting = false;
  useSaver(null);
  try {
    store.replace(guestData());
    store.loadError = guestError;
  } catch {
    store.replace(empty());
    store.loadError = 'Os dados locais não puderam ser lidos. A cópia original foi preservada.';
  }
  phase = 'local';
  render();
  update();
}

function openAccountState(
  remote: RemoteResult | null,
  cached: CacheRecord | null,
  user: { id: string; email?: string },
) {
  // Save guest edits made while the account was connecting, before switching data.
  saveGuest();
  account = user;
  profile.name = displayName();
  if (remote) {
    const resolved = reconcile(remote, cached);
    store.replace(resolved.data);
    revision = resolved.revision;
    dirty = resolved.dirty;
    conflict = resolved.conflict ? remote : null;
    writeId = cached?.writeId || newId();
  } else {
    store.replace(cached!.data);
    revision = cached!.revision;
    dirty = cached!.dirty;
    writeId = cached!.writeId;
  }
  lastData = JSON.stringify(store.data);
  store.loadError = '';
  useSaver(saveAccount);
}

async function acceptSession(next: Session | null) {
  if (next && account && next.user.id === account.id) {
    session = next;
    if (phase === 'expired') phase = dirty ? 'pending' : 'clean';
    update();
    if (dirty && !conflict) schedule();
    return;
  }
  if (connecting && next?.user?.id === session?.user?.id) return;
  if (!next) {
    session = null;
    connecting = false;
    generation++;
    if (account) restoreGuest();
    else {
      phase = 'local';
      update();
    }
    return;
  }
  if (account) restoreGuest();
  session = next;
  const current = ++generation;
  connecting = true;
  setPhase('connecting');
  try {
    const remote = await callApi('GET', undefined, next);
    if (current !== generation) return;
    lastCacheRaw = localStorage.getItem(cacheKey(remote.user.id)) || '';
    openAccountState(remote, parseCache(lastCacheRaw), remote.user);
    latestBackup =
      Object.keys(localStorage)
        .filter((key) => key.startsWith(cacheKey(remote.user.id) + '.backup.'))
        .sort()
        .at(-1) || '';
    persist();
    phase = conflict ? 'conflict' : dirty ? 'pending' : 'clean';
    reconnecting = authMode === 'recovery';
    render();
    message('');
  } catch (error) {
    if (current !== generation) return;
    // Offline: open the account's own offline copy. It never replaces the guest storage.
    try {
      lastCacheRaw = localStorage.getItem(cacheKey(next.user.id)) || '';
      const cached = parseCache(lastCacheRaw);
      if (cached && (error as { status?: number }).status !== 401) {
        openAccountState(null, cached, { id: next.user.id, email: next.user.email });
        phase = 'offline';
        render();
      } else phase = 'error';
    } catch {
      phase = 'error';
    }
    message((error as Error).message, true);
  } finally {
    if (current === generation) {
      connecting = false;
      update();
      if (dirty && !conflict && phase === 'pending') schedule();
    }
  }
}

const isEditing = () =>
  !!maybe('dialog[open]') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '');

async function refresh() {
  if (!account || connecting || flight || conflict) return;
  if (dirty) return flush();
  if (isEditing() || navigator.onLine === false) return;
  const current = generation;
  const readRevision = revision;
  const readData = lastData;
  try {
    const active = await freshSession();
    const remote = await callApi('GET', undefined, active);
    if (current !== generation || dirty || isEditing() || flight || revision !== readRevision || lastData !== readData)
      return;
    if (remote.revision !== revision) {
      store.replace(remote.data ? normalize(remote.data) : empty());
      revision = remote.revision;
      lastData = JSON.stringify(store.data);
      writeId = newId();
      persist();
      render();
    }
    setPhase('clean');
  } catch (error) {
    if (current === generation) setPhase((error as { status?: number }).status === 401 ? 'expired' : 'offline');
  }
}

// ——— Sign-in form ———
function setAuthMode(mode: AuthMode) {
  authMode = mode;
  message('');
  const recovery = mode === 'recovery';
  const reset = mode === 'reset';
  const password = $<HTMLInputElement>('#account-password');
  $('#account-email-label').hidden = recovery;
  $<HTMLInputElement>('#account-email-input').disabled = recovery;
  $('#account-password-label').hidden = reset;
  password.disabled = reset;
  password.minLength = mode === 'signup' || recovery ? PASSWORD_MIN : 1;
  const confirm = $<HTMLInputElement>('#account-password-confirm');
  $('#account-password-confirm-label').hidden = !recovery;
  confirm.disabled = !recovery;
  confirm.required = recovery;
  confirm.value = '';
  $('#account-password-hint').hidden = mode !== 'signin';
  const hint = $('#account-mode-hint');
  hint.textContent = reset
    ? 'Vamos mandar um link para o seu e-mail. Ao abrir o link, você escolhe a nova senha aqui. Vale também para quem só entrou com Google.'
    : recovery
      ? `Escolha sua nova senha (pelo menos ${PASSWORD_MIN} caracteres). Depois, entre com e-mail e senha, inclusive no app do iPhone.`
      : '';
  hint.hidden = !hint.textContent;
  password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
  $('#account-password-label span').textContent = recovery ? 'Nova senha' : 'Senha';
  $('#account-submit').textContent =
    mode === 'signup' ? 'Criar conta' : reset ? 'Enviar recuperação' : recovery ? 'Salvar nova senha' : 'Entrar';
  $('#account-forgot').textContent = mode === 'signin' ? 'Esqueci minha senha' : 'Voltar para entrar';
  $('#account-tabs').hidden = recovery || reset;
  document
    .querySelectorAll<HTMLElement>('[data-auth-mode]')
    .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.authMode === mode)));
  update();
}

export function openAccount() {
  update();
  if (!dialog().open) dialog().showModal();
  if (authMode === 'recovery') $('#account-password').focus();
  else if (!account) $('#account-email-input').focus();
  if (!account || reconnecting) checkGoogle();
}

const AUTH_ERRORS: Record<string, string> = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail antes de entrar.',
  over_email_send_rate_limit: 'Aguarde alguns minutos antes de solicitar outro e-mail.',
  weak_password: 'Escolha uma senha mais forte, com pelo menos 8 caracteres, misturando letras e números.',
  same_password: 'A nova senha precisa ser diferente da atual.',
  reauthentication_needed: 'Por segurança, entre novamente (Entrar novamente) e tente de novo.',
  user_already_exists: 'Já existe uma conta com este e-mail. Tente entrar.',
};

const UNAVAILABLE = 'Não consegui conectar agora. Tente de novo em instantes.';

async function submitAuth(event: Event) {
  event.preventDefault();
  if (busy) return;
  if (!client) {
    message(UNAVAILABLE, true);
    // Try again quietly, so the next attempt can work without reloading the page.
    if (!initializing && !retrying) {
      retrying = true;
      initialize().finally(() => {
        retrying = false;
        if (client) message('Conexão pronta. Pode tentar de novo.');
      });
    }
    return;
  }
  if (authMode === 'recovery') {
    const problem = passwordProblem(
      $<HTMLInputElement>('#account-password').value,
      $<HTMLInputElement>('#account-password-confirm').value,
    );
    if (problem) return message(problem, true);
  }
  busy = true;
  update();
  message('Aguarde…');
  try {
    const email = $<HTMLInputElement>('#account-email-input').value.trim();
    const password = $<HTMLInputElement>('#account-password').value;
    const redirect = authRedirectUrl();
    const auth = client.auth;
    const result =
      authMode === 'signup'
        ? await auth.signUp({ email, password, options: { emailRedirectTo: redirect } })
        : authMode === 'reset'
          ? await auth.resetPasswordForEmail(email, { redirectTo: redirect })
          : authMode === 'recovery'
            ? await auth.updateUser({ password })
            : await auth.signInWithPassword({ email, password });
    if (result.error)
      throw new Error(
        AUTH_ERRORS[result.error.code || ''] || 'Não foi possível concluir. Verifique os dados e tente novamente.',
      );
    $<HTMLInputElement>('#account-password').value = '';
    if (authMode === 'signup') message('Confira seu e-mail para confirmar a conta. Depois, volte para entrar.');
    else if (authMode === 'reset')
      message('Se houver uma conta para esse e-mail, você receberá as instruções de recuperação.');
    else if (authMode === 'recovery') {
      setAuthMode('signin');
      reconnecting = false;
      message('Senha atualizada. Use seu e-mail e esta senha para entrar, inclusive no app do iPhone.');
    } else {
      await acceptSession((result.data as { session: Session | null }).session);
      message(account ? 'Conta conectada.' : 'Não foi possível abrir o espaço da conta.', !account);
    }
  } catch (error) {
    message((error as Error).message, true);
  } finally {
    busy = false;
    update();
  }
}

async function signInWithGoogle() {
  if (!client || busy || connecting || googleEnabled !== true) return;
  if (!saveGuest())
    return message('Não foi possível salvar seus dados neste navegador. Exporte uma cópia antes de entrar.', true);
  busy = true;
  update();
  message('Abrindo o Google…');
  $<HTMLInputElement>('#account-password').value = '';
  try {
    const result = await client.auth.signInWithOAuth({
      provider: 'google',
      // Same window (no popup / window.open): on the iPhone Home Screen app the Google page opens
      // inside the app and the return to this origin lands back in it, where the session is saved.
      options: {
        redirectTo: authRedirectUrl(),
        skipBrowserRedirect: false,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (result.error) throw new Error();
  } catch {
    message('Não foi possível abrir o Google. Tente novamente em instantes.', true);
  } finally {
    busy = false;
    update();
  }
}

/** "Definir ou alterar senha" for a signed-in person (e.g. who only used Google so far). */
async function savePassword(event: Event) {
  event.preventDefault();
  const field = $<HTMLInputElement>('#new-password');
  const confirm = $<HTMLInputElement>('#new-password-confirm');
  const note = $('#password-message');
  const say = (text: string, error = false) => {
    note.textContent = text;
    note.classList.toggle('error', error);
  };
  if (!client || !account || busy) return say(UNAVAILABLE, true);
  const problem = passwordProblem(field.value, confirm.value);
  if (problem) return say(problem, true);
  busy = true;
  update();
  say('Aguarde…');
  try {
    const result = await client.auth.updateUser({ password: field.value });
    if (result.error)
      throw new Error(AUTH_ERRORS[result.error.code || ''] || 'Não foi possível salvar a senha. Tente novamente.');
    field.value = '';
    confirm.value = '';
    say('Senha salva. Agora você também pode entrar com seu e-mail e esta senha, inclusive no app do iPhone.');
  } catch (error) {
    say((error as Error).message, true);
  } finally {
    busy = false;
    update();
  }
}

// ——— Signed-in actions ———
async function accountAction(action: string) {
  if (!account) return;
  if (action === 'password') {
    openAccount();
    $('#account-password-section').scrollIntoView?.({ block: 'center' });
    $('#new-password').focus();
    return;
  }
  if (action === 'export') return downloadJSON(`${brand.slug}-conta-${dateKey()}.json`, store.data);
  if (action === 'backup') {
    try {
      downloadJSON(
        `${brand.slug}-copia-anterior-${dateKey()}.json`,
        JSON.parse(localStorage.getItem(latestBackup)!).data,
      );
    } catch {
      message('Não foi possível abrir a cópia anterior.', true);
    }
    return;
  }
  if (action === 'reconnect') {
    reconnecting = true;
    setAuthMode('signin');
    $<HTMLInputElement>('#account-email-input').value = account.email || '';
    return update();
  }
  if (action === 'sync') {
    if (dirty) await flush();
    else {
      dialog().close();
      await refresh();
    }
    return;
  }
  if (action === 'import') {
    if (conflict) return message('Resolva as duas versões antes de importar.', true);
    try {
      const before = store.data;
      store.replace(merge(store.data, guestData()));
      if (!saveAccount()) return store.replace(before);
      render();
      message('Dados locais adicionados à conta. A cópia local foi mantida.');
    } catch {
      message('Não foi possível ler os dados locais. A cópia foi preservada.', true);
    }
    return;
  }
  if (action === 'use-remote' || action === 'use-local') {
    if (!conflict) return;
    try {
      if (action === 'use-remote') {
        backup(store.data, 'Minha versão antes de carregar a conta');
        store.replace(conflict.data ? normalize(conflict.data) : empty());
        revision = conflict.revision;
        dirty = false;
        writeId = newId();
        lastData = JSON.stringify(store.data);
        conflict = null;
        persist();
        render();
        setPhase('clean');
      } else {
        backup(conflict.data ? normalize(conflict.data) : empty(), 'Versão da conta antes de substituir');
        revision = conflict.revision;
        conflict = null;
        dirty = true;
        writeId = newId();
        persist();
        setPhase('pending');
        schedule();
      }
      message('Escolha aplicada. A cópia anterior está disponível para baixar.');
    } catch {
      message('Não há espaço para guardar a cópia anterior. Exporte o espaço antes de continuar.', true);
    }
    return;
  }
  if (action === 'delete') {
    $('#delete-message').textContent = '';
    $<HTMLInputElement>('#delete-confirm').value = '';
    $<HTMLButtonElement>('#delete-submit').disabled = true;
    $<HTMLDialogElement>('#delete-dialog').showModal();
    $('#delete-confirm').focus();
    return;
  }
  if (action === 'logout') {
    if (!saveAccount()) return;
    busy = true;
    update();
    try {
      const result = await client!.auth.signOut({ scope: 'local' });
      if ((result as { error?: unknown }).error)
        throw new Error('Não foi possível sair. Verifique sua conexão e tente novamente.');
      session = null;
      connecting = false;
      restoreGuest();
      message('Você saiu. A cópia da conta permanece separada dos dados locais.');
    } catch (error) {
      message((error as Error).message, true);
    } finally {
      busy = false;
      update();
    }
  }
}

/**
 * Permanently deletes the account: profile photos, the synced workspace (cascade) and the
 * login itself. The browser's offline copy of this account is cleared as well; the guest
 * (local mode) data of this browser is left untouched.
 */
async function deleteAccount() {
  if (!account || !client) return;
  const owner = account.id;
  busy = true;
  update();
  message('Excluindo sua conta…');
  try {
    const active = await freshSession(owner);
    // Photos live in Storage, outside the database cascade. Best effort: a missing bucket is fine.
    try {
      const listed = await client.storage.from(PHOTO_BUCKET).list(owner, { limit: 100 });
      const paths = (listed.data ?? []).map((file) => `${owner}/${file.name}`);
      if (paths.length) await client.storage.from(PHOTO_BUCKET).remove(paths);
    } catch {
      /* Continue: the account deletion matters more than leftover files. */
    }
    const response = await fetch('/api/account', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + active.access_token },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Não foi possível excluir a conta agora. Tente novamente.');

    for (const key of Object.keys(localStorage)) if (key.startsWith(cacheKey(owner))) localStorage.removeItem(key);
    lastCacheRaw = '';
    $<HTMLDialogElement>('#delete-dialog').close();
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    session = null;
    connecting = false;
    restoreGuest();
    message('Sua conta e os dados dela foram excluídos.');
  } catch (error) {
    $('#delete-message').textContent = (error as Error).message;
    message('');
  } finally {
    busy = false;
    update();
  }
}

/** Used by the profile and assistant modules. */
const accountApi = {
  /** Temporary link (1 hour) to a photo in the account's own folder. */
  async photo(path: string): Promise<string> {
    await freshSession();
    if (!path.startsWith(account!.id + '/')) throw new Error('Foto inválida.');
    const result = await client!.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (result.error || !result.data?.signedUrl) throw new Error('Não foi possível carregar a foto.');
    return result.data.signedUrl;
  },
  /** Uploads a new photo and returns its storage path (files are never overwritten). */
  async uploadPhoto(file: File): Promise<string> {
    await freshSession();
    if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES)
      throw new Error('Escolha uma foto JPG, PNG ou WebP de até 2 MB.');
    const path = `${account!.id}/${newId()}`;
    const result = await client!.storage
      .from(PHOTO_BUCKET)
      .upload(path, file, { contentType: file.type, upsert: false });
    if (result.error) throw new Error('Não foi possível enviar a foto. Tente novamente.');
    return path;
  },
  async removePhoto(path: string): Promise<void> {
    await freshSession();
    if (path.startsWith(account!.id + '/')) await client!.storage.from(PHOTO_BUCKET).remove([path]);
  },
  async profile(): Promise<User | null> {
    if (!account) return null;
    const result = await client!.auth.getUser();
    if (result.error) throw new Error('Não foi possível carregar o perfil.');
    return result.data.user;
  },
  async saveProfile(data: Record<string, string>): Promise<User> {
    await freshSession();
    const owner = account!.id;
    const result = await client!.auth.updateUser({ data });
    if (result.error) throw new Error('Não foi possível salvar o perfil. Tente novamente.');
    if (account?.id !== owner) throw new Error('A sessão mudou.');
    session!.user = result.data.user;
    update();
    render(); // The greeting on "Hoje" uses the display name.
    return result.data.user;
  },
  accessToken: async (): Promise<string | null> => (account ? (await freshSession()).access_token : null),
  /** Calls a database function as the signed-in person (row-level security applies). */
  async rpc(name: string, args?: object): Promise<unknown> {
    await freshSession();
    const result = await client!.rpc(name, args);
    if (result.error) throw new Error('Não foi possível falar com o servidor.');
    return result.data;
  },
  get id(): string {
    return account?.id ?? '';
  },
  get signedIn() {
    return !!account;
  },
};
export const accountService = accountApi;

// ——— Startup ———
interface PublicConfig {
  configured?: boolean;
  url?: string;
  publishableKey?: string;
}

async function loadConfig(): Promise<PublicConfig | null> {
  try {
    const response = await fetch('/api/config', { signal: AbortSignal.timeout?.(10_000) });
    const config = (await response.json()) as PublicConfig;
    if (!response.ok) throw new Error('Configuração indisponível');
    if (config.configured)
      storage.set(
        'clareza.public-config',
        JSON.stringify({ configured: true, url: config.url, publishableKey: config.publishableKey }),
      );
    return config;
  } catch {
    try {
      return JSON.parse(storage.get('clareza.public-config') || 'null');
    } catch {
      return null;
    }
  }
}

const isLocalHost = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

async function initialize() {
  try {
    const config = await loadConfig();
    if (
      !config?.configured ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.url || '') ||
      !String(config.publishableKey).startsWith('sb_publishable_')
    ) {
      // No message on the first screen: the error is shown only if the person tries to enter.
      // During development without Supabase, allow using the app with browser storage only.
      $('#local-mode').hidden = !isLocalHost();
      return;
    }
    if (!window.ClarezaAuth) throw new Error('Auth client missing');
    client = window.ClarezaAuth.createClient(config.url!, config.publishableKey!, authOptions());
    publicConfig = { url: config.url!, publishableKey: config.publishableKey! };
    available = true;
    checkGoogle();
    client.auth.onAuthStateChange((event, next) => {
      // Supabase recommends not awaiting inside this callback.
      setTimeout(() => {
        if (event === 'PASSWORD_RECOVERY') {
          reconnecting = true;
          setAuthMode('recovery');
          openAccount();
        }
        acceptSession(next);
      }, 0);
    });
    const result = await client.auth.getSession();
    if (result.error) throw result.error;
    await acceptSession(result.data.session);
    setInterval(refresh, 30_000);
    if (returnError || (returnCode && new URL(location.href).searchParams.has('code'))) showReturnError();
  } catch {
    if (returnError || returnCode) showReturnError();
    else if (!initializing) message(UNAVAILABLE, true);
  } finally {
    initializing = false;
    update();
  }
}

function setupDeleteDialog() {
  const input = $<HTMLInputElement>('#delete-confirm');
  const submit = $<HTMLButtonElement>('#delete-submit');
  input.addEventListener('input', () => {
    submit.disabled = input.value.trim().toUpperCase() !== 'EXCLUIR';
  });
  $('#delete-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!submit.disabled && !busy) deleteAccount();
  });
}

export function setupAccount() {
  setupDeleteDialog();
  // iPhone Home Screen app: if Google opens outside the app, e-mail and password always work here.
  maybe('#account-ios-hint')?.toggleAttribute('hidden', !isIosStandalone());
  guestError = store.loadError;
  dialog().before(dialogHome);
  window.ClarezaAccount = accountApi;

  $('#account-open').addEventListener('click', openAccount);
  $('#sync-banner-action').addEventListener('click', openAccount);
  $('#account-google').addEventListener('click', signInWithGoogle);
  $('#account-forgot').addEventListener('click', () => setAuthMode(authMode === 'signin' ? 'reset' : 'signin'));
  document
    .querySelectorAll<HTMLElement>('[data-auth-mode]')
    .forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.authMode as AuthMode)));
  $('#account-form').addEventListener('submit', submitAuth);
  $('#password-form').addEventListener('submit', savePassword);
  document.querySelectorAll<HTMLElement>('[data-password-toggle]').forEach((toggle) =>
    toggle.addEventListener('click', (event) => {
      event.preventDefault();
      const fields = toggle.dataset.passwordToggle!.split(' ').map((id) => $<HTMLInputElement>('#' + id));
      const show = fields[0]!.type === 'password';
      fields.forEach((field) => (field.type = show ? 'text' : 'password'));
      toggle.textContent = show ? 'Ocultar' : 'Mostrar';
      toggle.setAttribute('aria-pressed', String(show));
      toggle.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    }),
  );
  $('#account-password-toggle').addEventListener('click', (event) => {
    event.preventDefault();
    const field = $<HTMLInputElement>('#account-password');
    const show = field.type === 'password';
    field.type = show ? 'text' : 'password';
    $<HTMLInputElement>('#account-password-confirm').type = field.type;
    const toggle = event.currentTarget as HTMLElement;
    toggle.textContent = show ? 'Ocultar' : 'Mostrar';
    toggle.setAttribute('aria-pressed', String(show));
    toggle.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
  });
  document.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-account-action]');
    if (button && !busy) accountAction(button.dataset.accountAction!);
  });
  $('#local-mode-start').addEventListener('click', () => {
    localMode = true;
    message('');
    update();
    render();
  });

  window.addEventListener('online', () => {
    if (dirty) flush();
    else refresh();
    if (dialog().open) checkGoogle();
  });
  window.addEventListener('offline', update);
  window.addEventListener('storage', (event) => {
    if (!account || event.key !== cacheKey(account.id) || !event.newValue || dirty || isEditing()) return;
    try {
      const other = parseCache(event.newValue);
      if (other && !other.dirty && other.revision >= revision) {
        store.replace(other.data);
        revision = other.revision;
        lastData = JSON.stringify(store.data);
        lastCacheRaw = event.newValue;
        writeId = other.writeId;
        render();
        setPhase('clean');
      }
    } catch {
      /* A corrupt cache from another tab is ignored. */
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });

  // While signed out, the landing is the only interactive surface.
  dialog().addEventListener('cancel', (event) => {
    if (!$('#login-landing').hidden) event.preventDefault();
  });
  document.addEventListener(
    'keydown',
    (event) => {
      if (
        !$('#login-landing').hidden &&
        (!$('#login-auth-slot').contains(event.target as Node) ||
          event.ctrlKey ||
          event.metaKey ||
          event.key === 'Escape')
      )
        event.stopImmediatePropagation();
    },
    true,
  );

  update();
  initialize();
}
