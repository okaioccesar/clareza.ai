/**
 * Profile dialog: display name, bio and photo.
 *
 * A photo can be uploaded (stored privately in Supabase Storage under the account's own
 * folder and shown through short-lived signed links) or given as an HTTPS link.
 * The upload only happens when the profile is saved; replaced photos are removed.
 */
import { $ } from '../dom.ts';
import { LOCKED_EVENT, PROFILE_EVENT } from '../session.ts';
import { accountService, PHOTO_MAX_BYTES, PHOTO_TYPES } from './account.ts';

interface ProfileUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, string | undefined>;
}

/** Only plain HTTPS image links are accepted (no credentials, no other schemes). */
export function photoURL(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function initials(name: string) {
  return (
    name
      .trim()
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join('')
      .toUpperCase() || 'EU'
  );
}

export function setupProfile() {
  const dialog = $<HTMLDialogElement>('#profile-dialog');
  const form = $<HTMLFormElement>('#profile-form');
  const avatar = $('#profile-open');
  const preview = $('#profile-preview');
  const fileInput = $<HTMLInputElement>('#profile-file');
  const status = $('#profile-message');
  const saveButton = $<HTMLButtonElement>('#profile-save');
  const field = (id: string) => $<HTMLInputElement>(id);

  let owner: string | null = null;
  let version = 0;
  /** Bumped on every display() so a slow signed link never paints over a newer photo. */
  let paintVersion = 0;
  /** Storage path of the saved photo ('' = none). */
  let photoPath = '';
  /** File chosen but not saved yet. */
  let pending: File | null = null;
  let objectURL = '';

  function paint(target: HTMLElement, url: string, letters = 'EU') {
    target.replaceChildren(document.createTextNode(letters));
    if (!url) return;
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      img.remove();
      if (target === preview)
        status.textContent = 'Não foi possível abrir essa imagem. Escolha um arquivo ou outro link.';
    };
    img.src = url;
    target.append(img);
  }

  async function display(user: ProfileUser | null) {
    const current = ++paintVersion;
    const meta = user?.user_metadata || {};
    const letters = initials(meta.display_name || meta.full_name || user?.email || '');
    let url = photoURL(meta.profile_photo ?? meta.avatar_url ?? '');
    if (meta.profile_photo_path) {
      try {
        url = await accountService.photo(meta.profile_photo_path);
      } catch {
        url = '';
      }
    }
    if (current !== paintVersion) return;
    paint(avatar, url, letters);
    if (dialog.open && !pending) paint(preview, url, letters);
  }

  function clearFile() {
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = '';
    pending = null;
    fileInput.value = '';
  }

  document.addEventListener(PROFILE_EVENT, (event) => display((event as CustomEvent<ProfileUser | null>).detail));

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX_BYTES) {
      status.textContent = 'Escolha JPG, PNG ou WebP de até 2 MB.';
      fileInput.value = '';
      return;
    }
    clearFile();
    pending = file;
    objectURL = URL.createObjectURL(file);
    paint(preview, objectURL);
    status.textContent = 'Foto selecionada. Salve o perfil para confirmar.';
  });

  $('#profile-remove').addEventListener('click', () => {
    clearFile();
    photoPath = '';
    field('#profile-photo').value = '';
    paint(preview, '');
    status.textContent = 'Foto removida. Salve o perfil para confirmar.';
  });

  field('#profile-photo').addEventListener('input', () => {
    clearFile();
    photoPath = '';
    paint(preview, photoURL(field('#profile-photo').value));
  });

  avatar.addEventListener('click', async () => {
    const current = ++version;
    clearFile();
    form.reset();
    dialog.showModal();
    paint(preview, '');
    status.textContent = 'Carregando perfil…';
    saveButton.disabled = true;
    try {
      const user = await accountService.profile();
      if (current !== version) return;
      if (!user) throw new Error('Entre na sua conta para editar o perfil.');
      owner = user.id;
      const meta = user.user_metadata || {};
      photoPath = meta.profile_photo_path || '';
      field('#profile-display-name').value = meta.display_name || meta.full_name || '';
      field('#profile-bio').value = meta.bio || '';
      field('#profile-photo').value = photoPath ? '' : (meta.profile_photo ?? meta.avatar_url ?? '');
      display(user);
      status.textContent = '';
      saveButton.disabled = false;
      field('#profile-display-name').focus();
    } catch (error) {
      if (current === version) status.textContent = (error as Error).message;
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saveButton.disabled) return;
    const name = field('#profile-display-name').value.trim();
    const link = field('#profile-photo').value.trim();
    if (!name) return void (status.textContent = 'Preencha seu nome.');
    if (link && !photoURL(link)) return void (status.textContent = 'Use um link HTTPS válido para a foto.');
    const current = version;
    let uploaded = '';
    saveButton.disabled = true;
    status.textContent = pending ? 'Enviando foto…' : 'Salvando…';
    try {
      const user = await accountService.profile();
      if (current !== version || user?.id !== owner) return;
      const oldPath = user?.user_metadata?.profile_photo_path || '';
      if (pending) uploaded = await accountService.uploadPhoto(pending);
      if (current !== version) return;
      const path = uploaded || photoPath;
      const saved = await accountService.saveProfile({
        display_name: name,
        bio: field('#profile-bio').value.trim(),
        profile_photo: path ? '' : link,
        profile_photo_path: path,
      });
      uploaded = '';
      if (current !== version) return;
      photoPath = path;
      clearFile();
      display(saved);
      status.textContent = 'Perfil salvo na sua conta.';
      // The previous file is no longer referenced; removing it is best effort.
      if (oldPath && oldPath !== path) accountService.removePhoto(oldPath).catch(() => {});
    } catch (error) {
      // An upload that could not be attached to the profile is cleaned up.
      if (uploaded) accountService.removePhoto(uploaded).catch(() => {});
      if (current === version) status.textContent = (error as Error).message;
    } finally {
      if (current === version) saveButton.disabled = false;
    }
  });

  document.addEventListener(LOCKED_EVENT, () => {
    version++;
    owner = null;
    photoPath = '';
    clearFile();
    dialog.close();
    form.reset();
    display(null);
  });
}
