/**
 * Reminders with the app closed (Web Push).
 *
 * When reminders are on and the person is signed in, this module:
 * 1. subscribes the browser to push (once per device) and saves the subscription;
 * 2. uploads the reminders of the next 7 days whenever they change.
 * The server (api/push.ts, called every minute by Supabase) delivers them.
 *
 * Where push is unavailable (server not configured, iPhone without the app installed,
 * local mode) the in-tab reminders of notifications.ts keep working as before.
 */
import { upcomingReminders } from '../../core/reminders.ts';
import { storage } from '../dom.ts';
import { store } from '../store.ts';
import { LOCKED_EVENT } from '../session.ts';
import { accountService } from './account.ts';
import { getSettings, renderSettings } from './notifications.ts';
import { serviceWorker } from './pwa.ts';

const SCHEDULE_KEY = 'clareza.push.schedule';
const ENDPOINT_KEY = 'clareza.push.endpoint';
const MAX_ITEMS = 300;

let config: Promise<{ configured: boolean; publicKey?: string }> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let active = false;

/** True when this device receives reminders with the app closed. */
export const pushActive = () => active;

function serverConfig() {
  config ??= fetch('/api/push')
    .then((response) => (response.ok ? response.json() : { configured: false }))
    .catch(() => ({ configured: false }));
  return config;
}

function keyBytes(base64url: string): Uint8Array {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

const scoped = (key: string) => `${key}.${accountService.id}`;

async function subscription(publicKey: string): Promise<PushSubscription | null> {
  const registration = await serviceWorker();
  if (!registration?.pushManager) return null;
  return (
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey) as BufferSource,
    }))
  );
}

async function turnOff() {
  active = false;
  const endpoint = storage.get(scoped(ENDPOINT_KEY));
  if (!endpoint) return;
  try {
    await accountService.rpc('replace_push_reminders', { items: [] });
    await accountService.rpc('delete_push_subscription', { p_endpoint: endpoint });
    const registration = await serviceWorker();
    await (await registration?.pushManager?.getSubscription())?.unsubscribe();
  } catch {
    /* Will be retried on the next change. */
  }
  localStorage.removeItem(scoped(ENDPOINT_KEY));
  localStorage.removeItem(scoped(SCHEDULE_KEY));
}

async function sync() {
  const settings = getSettings();
  const allowed = typeof Notification === 'function' && Notification.permission !== 'denied';
  if (!accountService.signedIn) return;
  if (!settings.enabled || !allowed) return turnOff();

  const server = await serverConfig();
  if (!server.configured || !server.publicKey) return;
  const sub = await subscription(server.publicKey).catch(() => null);
  if (!sub) return;

  const keys = sub.toJSON().keys ?? {};
  if (storage.get(scoped(ENDPOINT_KEY)) !== sub.endpoint) {
    await accountService.rpc('save_push_subscription', {
      p_endpoint: sub.endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
    });
    storage.set(scoped(ENDPOINT_KEY), sub.endpoint);
  }

  const items = upcomingReminders(store.data, settings)
    .slice(0, MAX_ITEMS)
    .map((r) => ({
      tag: r.tag,
      send_at: r.at.toISOString(),
      title: r.title.slice(0, 200),
      body: r.body.slice(0, 500),
      task_id: r.taskId ?? '',
    }));
  const serialized = JSON.stringify(items);
  if (storage.get(scoped(SCHEDULE_KEY)) !== serialized) {
    await accountService.rpc('replace_push_reminders', { items });
    storage.set(scoped(SCHEDULE_KEY), serialized);
  }
  if (!active) {
    active = true;
    renderSettings();
  }
}

/** Runs a sync soon; repeated calls (typing, quick edits) are merged into one. */
export function schedulePushSync(delay = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    running = (running ?? Promise.resolve())
      .then(sync)
      .catch(() => {
        /* Offline or server unavailable: the next change tries again. */
      })
      .finally(() => (running = null));
  }, delay);
}

export function setupPush() {
  // Data changes re-render the view; settings changes call schedulePushSync directly.
  document.addEventListener('clareza:rendered', () => schedulePushSync());
  document.addEventListener(LOCKED_EVENT, () => {
    active = false;
    clearTimeout(timer);
  });
  // The schedule covers 7 days; refresh it daily for people who keep the app open.
  setInterval(() => schedulePushSync(0), 6 * 60 * 60 * 1000);
}
