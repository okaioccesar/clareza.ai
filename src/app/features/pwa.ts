/**
 * Installable app (PWA): registers the service worker and offers "Instalar aplicativo".
 *
 * Chrome/Edge/Android fire `beforeinstallprompt`, which we keep and replay from our button.
 * iPhone/iPad have no such event: installing is done from the Share menu, so we explain it.
 */
import { brand } from '../../brand.ts';
import { $, all, maybe } from '../dom.ts';
import { flushAutosave } from '../store.ts';
import { toast } from '../toast.ts';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let registration: Promise<ServiceWorkerRegistration | null> = Promise.resolve(null);

export type InstallState = 'installed' | 'available' | 'ios' | 'android' | 'desktop' | 'unsupported';

export type Platform = 'ios' | 'android' | 'desktop' | 'other';

/** Which install instructions fit this browser (Pedido 036, item 3). Pure, so it can be tested. */
export function detectPlatform(userAgent: string, touchMac = false): Platform {
  if (/iphone|ipad|ipod/i.test(userAgent) || touchMac) return 'ios';
  if (/android/i.test(userAgent)) return 'android';
  if (/edg\/|chrome\/|chromium\//i.test(userAgent)) return 'desktop';
  return 'other';
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;
const platform = () =>
  detectPlatform(navigator.userAgent, navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function installState(): InstallState {
  if (isStandalone()) return 'installed';
  const where = platform();
  if (where === 'ios') return 'ios';
  if (deferred) return 'available';
  return where === 'other' ? 'unsupported' : where;
}

/** The active service worker registration, once ready (null where unsupported). */
export function serviceWorker(): Promise<ServiceWorkerRegistration | null> {
  return registration;
}

export async function install(): Promise<boolean> {
  if (!deferred) return false;
  const prompt = deferred;
  deferred = null;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  renderInstall();
  if (outcome === 'accepted') toast(`${brand.name} instalado. Abra pelo ícone na tela inicial.`);
  return outcome === 'accepted';
}

const MESSAGES: Record<InstallState, string> = {
  installed: `O ${brand.name} já está instalado neste aparelho. Abra pelo ícone na tela inicial.`,
  available:
    platform() === 'android'
      ? 'Toque em Instalar para abrir pelo ícone, em tela cheia, e usar sem internet.'
      : 'Clique em Instalar para abrir pelo ícone, em janela própria, e usar sem internet.',
  ios: 'No iPhone (Safari): toque em Compartilhar (□↑) e depois em “Adicionar à Tela de Início”.',
  android: 'No Android (Chrome): toque no menu ⋮ e depois em “Instalar app” ou “Adicionar à tela inicial”.',
  desktop: 'No computador (Chrome ou Edge): clique no ícone de instalar no fim da barra de endereço, ou no menu do navegador em “Instalar”.',
  unsupported: 'Abra no Chrome (Android ou computador) ou no Safari (iPhone) e procure “Instalar app” ou “Adicionar à tela inicial”.',
};

/** Updates every install area on the page ([data-install] containers). */
export function renderInstall() {
  const state = installState();
  for (const area of all('[data-install]')) {
    const text = maybe('[data-install-text]', area);
    const button = maybe<HTMLButtonElement>('[data-install-button]', area);
    if (text) text.textContent = MESSAGES[state];
    if (button) button.hidden = state !== 'available';
    area.dataset.state = state;
  }
}

const openedAt = Date.now();

function reload() {
  flushAutosave();
  location.reload();
}

/**
 * A new deploy installed a new service worker and it took over this page. Right after opening the
 * app we reload at once (nothing typed yet), so the person sees the new version instead of the old
 * one; later we ask first, so nothing being typed is lost.
 */
function onNewVersion() {
  const typing = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
  if (Date.now() - openedAt < 15_000 && !typing) reload();
  else toast(`Nova versão do ${brand.name} pronta.`, reload, 'Atualizar');
}

export function setupPWA() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // The first install has no previous controller: that is not an update.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      onNewVersion();
    });
    registration = navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        // An installed app can stay open for days: look for a new version whenever it comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
        return navigator.serviceWorker.ready;
      })
      .catch(() => null);
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    renderInstall();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    renderInstall();
  });
  document.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-install-button]')) install();
  });
  renderInstall();
  // Settings may be opened later; keep its install area current.
  maybe('#settings-dialog') && $('#settings-dialog').addEventListener('toggle', renderInstall);
}
