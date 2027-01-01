import { getSession } from '../auth.js';
import { staffAwardsContext } from '../db.js';
import { supabase } from '../supabaseClient.js';
import { confirmDialog } from '../modal.js';
import { reminderDay, isAwardReminderDay, pendingAwardVotes, awardReminderCopy } from './awardReminderModel.js';

const skipPage = () => /\/(?:awards(?:-lab)?|login|offline|screen-saver|year-review)\.html$/.test(location.pathname);
const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden' && getComputedStyle(element).display !== 'none' && Number(getComputedStyle(element).opacity) > .05;
function pageBusy() {
  if (document.hidden) return true;
  const active = document.activeElement;
  if (active?.matches('input,textarea,select,[contenteditable="true"]')) return true;
  return [...document.querySelectorAll('#alvisaPageLoader,[role="dialog"],[aria-modal="true"],.app-mobile-menu.is-open')].some(visible);
}
function wait(ms, signal) {
  return new Promise(resolve => {
    const finish = () => { clearTimeout(timer); signal.removeEventListener('abort', finish); resolve(); };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}
function seen(key, day) {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { if (window[name].getItem(key) === day) return true; } catch {}
  }
  return false;
}
function mark(key, day) {
  for (const name of ['localStorage', 'sessionStorage']) {
    try { window[name].setItem(key, day); } catch {}
  }
}

export function startAwardReminder(profile, { delayMs = 1800 } = {}) {
  if (!profile?.user_id || skipPage()) return () => {};
  const userId = profile.user_id, key = `alvisa.awards.reminder.v1:${userId}`;
  const due = () => isAwardReminderDay() && !seen(key, reminderDay());
  if (!due()) return () => {};
  const controller = new AbortController(), { signal } = controller;
  const stop = () => controller.abort();
  const subscription = supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.id !== userId) stop();
  }).data.subscription;
  window.addEventListener('pagehide', stop, { once: true });
  async function run() {
    if (!due() || signal.aborted) return;
    await wait(delayMs, signal);
    for (let attempt = 0; attempt < 30 && pageBusy() && !signal.aborted; attempt++) await wait(2000, signal);
    if (signal.aborted || pageBusy() || !due()) return;
    if ((await getSession())?.user?.id !== userId || signal.aborted) return;
    const context = await staffAwardsContext();
    if (signal.aborted || (await getSession())?.user?.id !== userId) return;
    const now = Date.parse(context?.server_now) || Date.now();
    if (!isAwardReminderDay(now)) return;
    const pending = pendingAwardVotes(context), day = reminderDay(now);
    if (!pending.length) { mark(key, day); return; }
    // Never stack a reminder over a dialog or steal focus from an in-progress edit.
    if (pageBusy() || !due() || seen(key, day)) return;
    const copy = awardReminderCopy(pending);
    mark(key, day);
    const confirmed = await confirmDialog({ ...copy, confirmText: 'Проголосовать', cancelText: 'В следующую пятницу', signal });
    if (confirmed && !signal.aborted && (await getSession())?.user?.id === userId) location.assign(copy.href);
  }
  void (async () => {
    try {
      if (navigator.locks?.request) await navigator.locks.request(key, { ifAvailable: true }, lock => lock ? run() : undefined);
      else await run();
    } catch { /* Optional reminder must not block pages when the database is unavailable. */ }
    finally { subscription.unsubscribe(); window.removeEventListener('pagehide', stop); }
  })();
  return stop;
}
