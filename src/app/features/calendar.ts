/**
 * Google Agenda: a private iCal link with deadlines and bills (Preferências), and a quick
 * "add this task" link in the task form.
 */
import type { Task } from '../../core/model.ts';
import { addDays } from '../../core/dates.ts';
import { $ } from '../dom.ts';
import { toast } from '../toast.ts';
import { accountService } from './account.ts';

const status = (message: string) => ($('#calendar-status').textContent = message);

function showLink(url: string) {
  $<HTMLInputElement>('#calendar-url').value = url;
  $('#calendar-link').hidden = !url;
  $('#calendar-steps').hidden = !url;
}

async function refresh() {
  showLink('');
  const signedIn = accountService.signedIn;
  $<HTMLButtonElement>('#calendar-create').disabled = !signedIn;
  $('#calendar-delete').hidden = true;
  if (!signedIn) return status('Entre na sua conta para criar o link da agenda.');
  try {
    const active = !!(await accountService.rpc('has_calendar_feed'));
    $('#calendar-delete').hidden = !active;
    $('#calendar-create').textContent = active ? 'Gerar novo link' : 'Gerar link da agenda';
    status(
      active
        ? 'Link ativo. Por segurança ele só aparece quando é gerado; gere um novo se precisar (o anterior para de funcionar).'
        : '',
    );
  } catch {
    status('A agenda ainda não está disponível. Falta aplicar a configuração no servidor.');
  }
}

async function create() {
  try {
    const token = String(await accountService.rpc('create_calendar_feed'));
    if (!/^[0-9a-f]{64}$/.test(token)) throw new Error();
    showLink(`${location.origin}/api/calendar?token=${token}`);
    $('#calendar-delete').hidden = false;
    $('#calendar-create').textContent = 'Gerar novo link';
    status('Pronto. Copie o link e adicione no Google Agenda.');
  } catch {
    status('Não foi possível gerar o link agora. Tente de novo em instantes.');
  }
}

async function remove() {
  try {
    await accountService.rpc('delete_calendar_feed');
    showLink('');
    $('#calendar-delete').hidden = true;
    $('#calendar-create').textContent = 'Gerar link da agenda';
    status('Link desativado. A agenda some do Google na próxima atualização.');
  } catch {
    status('Não foi possível desativar agora.');
  }
}

/** Link that opens Google Agenda with the task filled in. */
export function googleCalendarUrl(task: Pick<Task, 'title' | 'date' | 'time' | 'notes'>): string {
  if (!task.date) return '';
  const day = task.date.replace(/-/g, '');
  let dates = `${day}/${addDays(task.date, 1).replace(/-/g, '')}`;
  if (task.time) {
    const [h, m] = task.time.split(':').map(Number) as [number, number];
    const end = Math.min(h * 60 + m + 30, 23 * 60 + 59);
    const pad = (n: number) => String(n).padStart(2, '0');
    dates = `${day}T${pad(h)}${pad(m)}00/${day}T${pad(Math.floor(end / 60))}${pad(end % 60)}00`;
  }
  const params = new URLSearchParams({ action: 'TEMPLATE', text: task.title, dates });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (task.time && zone) params.set('ctz', zone);
  if (task.notes) params.set('details', task.notes.slice(0, 500));
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function setupCalendar() {
  $('#calendar-create').addEventListener('click', () => void create());
  $('#calendar-delete').addEventListener('click', () => void remove());
  $('#calendar-copy').addEventListener('click', async () => {
    const url = $<HTMLInputElement>('#calendar-url').value;
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copiado.');
    } catch {
      $<HTMLInputElement>('#calendar-url').select();
    }
  });
  // Refresh whenever Preferências opens.
  const dialog = $<HTMLDialogElement>('#settings-dialog');
  new MutationObserver(() => {
    if (dialog.open) void refresh();
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
