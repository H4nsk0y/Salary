import { PRIVACY_CONFIG, privacyReady } from './privacyConfig.js';

export function configureRegistrationConsent(wrap, checkbox, mode, config = PRIVACY_CONFIG) {
  if (!wrap || !checkbox) return;
  const visible = mode === 'signup' && privacyReady(config);
  wrap.hidden = !visible;
  checkbox.disabled = !visible;
  checkbox.required = visible;
  if (!visible) checkbox.checked = false;
  if (visible) wrap.querySelector('a').href = config.consentUrl;
}

export async function showPrivacyConsentPrompt(session, config = PRIVACY_CONFIG) {
  if (!session?.user?.id || !privacyReady(config) || document.querySelector('#privacyConsentDialog')) return;
  const { supabase } = await import('./supabaseClient.js');
  const { getSession } = await import('./auth.js');
  const { data, error } = await supabase.rpc('my_privacy_consent', { p_version: config.version });
  if (error || data?.accepted === true) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'privacyConsentDialog';
  dialog.setAttribute('aria-labelledby', 'privacyConsentTitle');
  dialog.style.cssText = 'box-sizing:border-box;width:min(520px,calc(100% - 32px));max-height:calc(100dvh - 32px);overflow:auto;padding:24px;border:1px solid #49433a;border-radius:8px;background:#15191c;color:#f1eee8;font:15px/1.6 system-ui';
  dialog.innerHTML = '<h2 id="privacyConsentTitle">Обработка персональных данных</h2><p>Для обработки данных на основании согласия нужно отдельное решение. Оно действует с момента подтверждения, а не с даты регистрации.</p><p><a id="privacyPolicyLink">Политика обработки данных</a></p><label><input id="privacyAcceptCheck" type="checkbox"> Даю <a id="privacyConsentLink">согласие на обработку обычных персональных данных</a></label><p>Это не согласие на обработку сведений о здоровье или публикацию данных для всех.</p><p id="privacyConsentStatus" role="status"></p><button id="privacyAcceptBtn" type="button">Подтвердить</button> <button id="privacyLaterBtn" type="button">Закрыть</button>';
  dialog.querySelector('#privacyPolicyLink').href = config.policyUrl;
  dialog.querySelector('#privacyConsentLink').href = config.consentUrl;
  for (const link of dialog.querySelectorAll('a')) link.style.color = '#e0bd79';
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.querySelector('#privacyLaterBtn').onclick = close;
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.querySelector('#privacyAcceptBtn').onclick = async event => {
    const status = dialog.querySelector('#privacyConsentStatus');
    if (!dialog.querySelector('#privacyAcceptCheck').checked) {
      status.textContent = 'Поставьте отметку, только если согласны с отдельным документом.';
      return;
    }
    event.target.disabled = true;
    try {
      const current = await getSession({ fresh: true });
      if (current?.user?.id !== session.user.id) { close(); return; }
      const result = await supabase.rpc('record_privacy_consent', { p_version: config.version });
      if (result.error) throw result.error;
      close();
    } catch { status.textContent = 'Не удалось сохранить решение. Согласие не подтверждено. Попробуйте позже.'; }
    finally { event.target.disabled = false; }
  };
  document.body.append(dialog);
  dialog.showModal();
}
