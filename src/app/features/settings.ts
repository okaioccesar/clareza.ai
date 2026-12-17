/**
 * Preferences dialog in clear groups (Pedido 030, item 8): Conta, Aparência, Joey e voz,
 * Aplicativo, Notificações, Dados and, isolated at the end, the danger zone (reset the space,
 * delete the account), each behind a typed confirmation.
 */
import { dateKey } from '../../core/dates.ts';
import { emptyWorkspace, merge, normalize } from '../../core/workspace.ts';
import { $, downloadJSON } from '../dom.ts';
import { profile } from '../session.ts';
import { store } from '../store.ts';
import { toast } from '../toast.ts';
import { commit } from '../render.ts';
import { brand } from '../../brand.ts';
import { renderSettings } from './notifications.ts';
import { renderLabelManager } from './labels.ts';

/** The "Conta" group mirrors who is signed in; deleting the account only exists with one. */
function renderAccount() {
  $('#settings-account-name').textContent = profile.name || profile.email || 'Espaço pessoal';
  $('#settings-account-status').textContent =
    (profile.signedIn && profile.email && profile.email !== profile.name ? `${profile.email} · ` : '') +
    (profile.status || 'Salvo neste navegador');
  $('#settings-account-open').textContent = profile.signedIn ? 'Conta' : 'Entrar';
  $('#danger-account').hidden = !profile.signedIn;
}

function exportSpace() {
  downloadJSON(`${brand.slug}-espaco-${dateKey()}.json`, { ...store.data, exportedAt: new Date().toISOString() });
  toast('Cópia do espaço exportada.');
}

/** Resetting needs "APAGAR" typed (any case); it can still be undone from the toast. */
const RESET_WORD = 'APAGAR';

export function openSettings() {
  const account = $<HTMLDialogElement>('#account-dialog');
  if (account.open) account.close();
  renderSettings();
  renderAccount();
  renderLabelManager();
  $<HTMLDialogElement>('#settings-dialog').showModal();
}

export function setupSettings() {
  $('#settings-open').addEventListener('click', openSettings);

  const settings = () => $<HTMLDialogElement>('#settings-dialog');
  $('#export').addEventListener('click', exportSpace);
  $('#reset-export').addEventListener('click', exportSpace);

  $('#settings-account-open').addEventListener('click', () => {
    settings().close();
    $('#account-open').click();
  });
  $('#settings-profile').addEventListener('click', () => {
    settings().close();
    $('#profile-open').click();
  });

  const resetDialog = $<HTMLDialogElement>('#reset-dialog');
  const confirm = $<HTMLInputElement>('#reset-confirm');
  const submit = $<HTMLButtonElement>('#reset-submit');
  $('#reset-open').addEventListener('click', () => {
    confirm.value = '';
    submit.disabled = true;
    resetDialog.showModal();
    confirm.focus();
  });
  confirm.addEventListener('input', () => {
    submit.disabled = confirm.value.trim().toUpperCase() !== RESET_WORD;
  });
  $<HTMLFormElement>('#reset-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (confirm.value.trim().toUpperCase() !== RESET_WORD) return;
    const previous = structuredClone(store.data);
    store.replace(emptyWorkspace());
    store.loadError = '';
    resetDialog.close();
    settings().close();
    commit('Espaço apagado.', () => {
      store.replace(previous);
      commit('Espaço restaurado.');
    });
  });

  $('#import').addEventListener('click', () => $('#import-file').click());
  $<HTMLInputElement>('#import-file').addEventListener('change', async (event) => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('A cópia precisa ter menos de 10 MB.');
      const incoming = normalize(JSON.parse(await file.text()));
      const previous = structuredClone(store.data);
      store.replace(merge(store.data, incoming));
      store.loadError = '';
      $<HTMLDialogElement>('#settings-dialog').close();
      commit('Cópia importada. Os registros existentes foram preservados.', () => {
        store.replace(previous);
        commit('Importação desfeita.');
      });
    } catch (error) {
      toast((error as Error).message || 'Não foi possível importar.');
    }
    input.value = '';
  });
}
