import { PRIVACY_CONFIG, privacyReady } from './privacyConfig.js';

if (privacyReady()) {
  const config = PRIVACY_CONFIG;
  document.getElementById('privacyReadiness').textContent = `Оператор: ${config.operator.name}. Адрес: ${config.operator.address}. Для обращений: ${config.operator.email}.`;
  const documents = document.getElementById('privacyDocuments');
  documents.hidden = false;
  for (const [label, href] of [['Политика обработки данных', config.policyUrl], ['Отдельное согласие', config.consentUrl]]) {
    const p = document.createElement('p'), a = document.createElement('a');
    a.textContent = label; a.href = new URL('../' + href, location.href).href; p.append(a); documents.append(p);
  }
  void initializeRequests().catch(() => {
    document.getElementById('privacyRequestStatus').textContent = 'Не удалось загрузить обращения. Используйте опубликованный контакт оператора.';
  });
}

async function initializeRequests() {
  const [{ getSession }, { supabase }] = await Promise.all([import('./auth.js'), import('./supabaseClient.js')]);
  const session = await getSession();
  if (!session) return;
  const form = document.getElementById('privacyRequestForm'), status = document.getElementById('privacyRequestStatus');
  const history = document.getElementById('privacyRequestHistory');
  const refresh = async () => {
    const { data, error } = await supabase.from('privacy_requests').select('kind,status,created_at').order('created_at', { ascending:false }).limit(20);
    if (error) throw error;
    history.replaceChildren();
    const labels = { access:'Сведения об обработке', correction:'Исправление данных', withdrawal:'Отзыв согласия', erasure:'Удаление аккаунта и данных' };
    const states = { pending:'получено', processing:'в работе', completed:'завершено' };
    for (const item of data || []) {
      const p = document.createElement('p');
      p.textContent = `${labels[item.kind] || 'Обращение'} · ${new Date(item.created_at).toLocaleString('ru-RU')} · ${states[item.status] || item.status}`;
      history.append(p);
    }
  };
  await refresh();
  form.hidden = false;
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button'); button.disabled = true;
    try {
      const current = await getSession({ fresh: true });
      if (current?.user?.id !== session.user.id) throw new Error('ACCOUNT_CHANGED');
      const { error } = await supabase.rpc('submit_privacy_request', {
        p_kind:document.getElementById('privacyRequestType').value,
        p_details:document.getElementById('privacyRequestText').value.trim(),
      });
      if (error) throw error;
      status.textContent = 'Обращение сохранено. Оно требует обработки оператором; данные автоматически не удалялись.';
      form.reset(); await refresh();
    } catch { status.textContent = 'Не удалось подтвердить отправку. Проверьте историю или свяжитесь с оператором по опубликованному контакту.'; }
    finally { button.disabled = false; }
  };
}
