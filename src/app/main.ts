/** Application entry point: wires every module once the DOM is ready. */
import { hydrateIcons } from './icons.ts';
import { flushAutosave, loadGuest, onSaveError, save, store } from './store.ts';
import { setupToast, toast } from './toast.ts';
import { readRoute, showLoadError } from './render.ts';
import { setupActions } from './features/actions.ts';
import { setupEntityForm } from './features/entity-form.ts';
import { setupCommand } from './features/command.ts';
import { setupShell } from './features/shell.ts';
import { setupPickers } from './features/pickers.ts';
import { setupReview } from './features/review.ts';
import { setupAssistant } from './features/assistant.ts';
import { setupProfile } from './features/profile.ts';
import { setupSettings } from './features/settings.ts';
import { setupLabels } from './features/labels.ts';
import { setupNotifications } from './features/notifications.ts';
import { setupAccount } from './features/account.ts';
import { setupPWA } from './features/pwa.ts';
import { setupOnboarding } from './features/onboarding.ts';
import { setupPush } from './features/push.ts';
import { setupFinance } from './features/finance.ts';
import { setupHabits } from './features/habits.ts';
import { setupCalendar } from './features/calendar.ts';
import { setupVoice } from './features/voice.ts';
import { setupJoey } from './features/joey.ts';
import { setupTriage } from './features/triage.ts';
import { setupStreet } from './features/street.ts';
import { setupNight } from './features/night.ts';

function start() {
  loadGuest();
  hydrateIcons();
  setupToast();
  onSaveError((message) => toast(message));
  setupShell();
  setupActions();
  setupEntityForm();
  setupCommand();
  setupReview();
  setupAssistant();
  setupProfile();
  setupSettings();
  setupLabels();
  setupPWA();
  setupOnboarding();
  setupNotifications();
  setupPush();
  setupPickers();
  setupAccount();
  setupFinance();
  setupHabits();
  setupCalendar();
  setupJoey();
  setupTriage();
  setupVoice();
  setupStreet();
  setupNight();

  window.addEventListener('hashchange', readRoute);
  window.addEventListener('beforeunload', () => {
    flushAutosave();
    save();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushAutosave();
  });

  readRoute();
  showLoadError();

  // Read-only snapshot of the workspace on screen, used by automated tests and handy in the console.
  Object.defineProperty(window, 'clareza', { value: Object.freeze({ snapshot: () => structuredClone(store.data) }) });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
