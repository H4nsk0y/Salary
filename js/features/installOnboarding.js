import { getSession } from '../auth.js';
import { getPwaState, requestPwaInstall } from '../pwa.js';
import { supabase } from '../supabaseClient.js';
import { installOnboardingKey, installOnboardingCopy } from './installOnboardingModel.js';

const shown = new Set();
let styles = null, active = false;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
function seen(key) {
  if (shown.has(key)) return true;
  for (const storage of ['localStorage', 'sessionStorage']) try { if (window[storage].getItem(key) === '1') return true; } catch {}
  return false;
}
function mark(key) {
  shown.add(key);
  for (const storage of ['localStorage', 'sessionStorage']) try { window[storage].setItem(key, '1'); } catch {}
}
function loadStyles() {
  if (!styles) styles = new Promise((resolve, reject) => {
    const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL('../../styles/install-onboarding.css', import.meta.url).href;
    link.onload = resolve; link.onerror = () => { link.remove(); styles = null; reject(new Error('Install dialog stylesheet unavailable')); }; document.head.append(link);
  });
  return styles;
}

export async function offerInstallAfterProfile(profile) {
  const userId = profile?.user_id, state = getPwaState();
  if (!userId || active || state.installed || state.native || !state.supported || seen(installOnboardingKey(userId))) return 'skipped';
  if ((await getSession())?.user?.id !== userId) return 'aborted';
  active = true;
  try {
    await loadStyles();
    if ((await getSession())?.user?.id !== userId) return 'aborted';
    const next = getPwaState();
    const anotherDialog = [...document.querySelectorAll('dialog[open],[aria-modal="true"]')]
      .some(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
    if (next.installed || next.native || anotherDialog) return 'skipped';
    return await new Promise(resolve => {
      const previousFocus = document.activeElement, dialog = el('dialog', 'install-onboarding');
      dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'installOnboardingTitle');
      const content = el('div', 'install-onboarding-content'), icon = el('img', 'install-onboarding-icon');
      icon.src = new URL('../../images/app-icon-192.png', import.meta.url).href; icon.alt = ''; icon.width = icon.height = 64;
      const copy = installOnboardingCopy(next), title = el('h2', '', copy.title); title.id = 'installOnboardingTitle';
      const message = el('p', '', copy.message), help = el('ol', 'install-onboarding-help'); help.hidden = true;
      const status = el('p', 'install-onboarding-status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      const actions = el('div', 'install-onboarding-actions'), later = el('button', 'install-onboarding-secondary', 'Не сейчас'), install = el('button', 'install-onboarding-primary', copy.action);
      later.type = install.type = 'button'; install.autofocus = true;
      actions.append(later, install); content.append(icon, title, message, help, status, actions); dialog.append(content); document.body.append(dialog);
      let done = false, busy = false, showingHelp = false, outcome = 'dismissed', subscription;
      const finish = value => {
        if (done) return; done = true; outcome = value;
        subscription?.unsubscribe(); window.removeEventListener('alvisa:pwa-state', update); window.removeEventListener('pagehide', leave);
        if (dialog.open) dialog.close(); dialog.remove();
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true }); resolve(outcome);
      };
      const leave = () => finish('aborted');
      const update = () => {
        const s = getPwaState(); if (s.installed || s.native) { finish('installed'); return; }
        if (!busy && !showingHelp) install.textContent = installOnboardingCopy(s).action;
      };
      later.addEventListener('click', () => finish('dismissed'));
      dialog.addEventListener('cancel', e => { e.preventDefault(); finish('dismissed'); });
      dialog.addEventListener('close', () => finish(outcome));
      install.addEventListener('click', async () => {
        if (done || busy) return;
        if (showingHelp) { finish('help'); return; }
        busy = true; install.disabled = true;
        try {
          // Keep the native prompt in the user's click: awaiting auth first loses activation.
          const result = await requestPwaInstall();
          if (done) return;
          if (result.outcome === 'accepted' || result.outcome === 'installed') { finish(result.outcome); return; }
          if (result.outcome === 'ios-help' || result.outcome === 'browser-help') {
            showingHelp = true; help.replaceChildren(...installOnboardingCopy(result.state).steps.map(text => el('li', '', text))); help.hidden = false;
            install.textContent = 'Понятно'; later.hidden = true;
          } else status.textContent = result.outcome === 'dismissed' ? 'Установку можно повторить позже в настройках.' : result.state?.reason || 'Установка недоступна в этом браузере.';
        } catch { if (!done) status.textContent = 'Не удалось открыть установку. Её можно повторить в настройках.'; }
        finally { busy = false; if (!done) { install.disabled = false; update(); } }
      });
      subscription = supabase.auth.onAuthStateChange((_event, session) => { if (session?.user?.id !== userId) finish('aborted'); }).data.subscription;
      if (done) { subscription.unsubscribe(); return; }
      window.addEventListener('alvisa:pwa-state', update); window.addEventListener('pagehide', leave, { once: true });
      try { dialog.showModal(); mark(installOnboardingKey(userId)); } catch { finish('skipped'); }
    });
  } finally { active = false; }
}
