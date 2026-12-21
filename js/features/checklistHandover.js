import { getMyShiftHandovers, getMyOutgoingShiftHandovers, sendMyShiftHandover, acceptMyShiftHandover, sendPushNotifications } from '../db.js';

const messages = [
  ['HANDOVER_NO_CURRENT_SHIFT', 'Сейчас нет активной смены в вашем табеле.'],
  ['HANDOVER_NO_RECIPIENTS', 'В табеле не найдены подходящие сменщики. Проверьте следующий график, должность и филиал.'],
  ['HANDOVER_SHIFT_NOT_STARTED', 'Принять задания можно с начала своей смены.'],
  ['HANDOVER_NOT_AVAILABLE', 'Эта передача уже недоступна: смена закончилась или изменился график, отдел, должность или филиал.'],
  ['HANDOVER_OTHER_SHIFT_ACTIVE', 'Сначала завершите чек-лист другой смены.'],
  ['HANDOVER_CHECKLIST_FULL', 'В чек-листе не хватает места. Можно хранить до 40 пунктов. Задания ещё не приняты.'],
  ['HANDOVER_RATE_LIMIT', 'Слишком много передач. Попробуйте позже.'],
  ['INVALID_HANDOVER', 'Добавьте до 20 заданий по 160 символов и заметку до 4000 символов.'],
];
export function handoverError(error) {
  const text = String(error?.message ?? error ?? '');
  if (/PGRST202|function.*(get_my_shift_handovers|send_my_shift_handover|accept_my_shift_handover)/i.test(text)) {
    return 'Передача по смене ещё не подключена к базе. Требуется SQL-скрипт 089.';
  }
  return messages.find(([code]) => text.includes(code))?.[1] ?? 'Не удалось обновить передачу. Проверьте соединение и повторите.';
}
const node = (tag, cls, text) => {
  const el = document.createElement(tag); el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export function createChecklistHandover({ beforeAccept, applyState, refreshChecklist }) {
  const root = document.getElementById('handoverSection');
  const list = document.getElementById('handoverIncoming');
  const outgoingList = document.getElementById('handoverOutgoing');
  let outgoing = [], outgoingError = false;
  const status = document.getElementById('handoverStatus');
  const form = document.getElementById('handoverForm');
  const send = document.getElementById('handoverSend');
  const tasks = document.getElementById('handoverTasks');
  const note = document.getElementById('handoverNote');
  let state = null, timer = null, busy = false, sending = false, requestId = null, requestPayload = '';
  let generation = 0;
  const setStatus = (text, error = false) => { status.textContent = text; status.classList.toggle('is-error', error); };
  function render() {
    if (!state) return;
    const now = Date.now();
    list.replaceChildren();
    const incoming = (state.incoming ?? []).filter(row => Date.parse(row.ends_at) > now);
    for (const row of incoming) {
      const article = node('article', 'handover-row');
      article.append(node('h3', '', row.sender_name || 'Коллега'), node('p', 'handover-meta', `До ${date.format(new Date(row.ends_at))} МСК`));
      if (row.tasks?.length && !row.accepted_at) {
        const ul = node('ul', 'handover-tasks');
        for (const task of row.tasks) ul.append(node('li', '', task));
        article.append(ul);
      }
      if (row.note) article.append(node('p', 'handover-note', row.note));
      if (row.accepted_at) article.append(node('p', 'handover-meta', 'Принято'));
      else if (row.tasks?.length) {
        const ready = Date.parse(row.starts_at) <= now;
        const accept = node('button', 'primary-button', ready ? 'Принять задания' : `С ${date.format(new Date(row.starts_at))} МСК`);
        accept.type = 'button'; accept.disabled = !ready || busy;
        accept.addEventListener('click', async () => {
          if (busy) return;
          busy = true; render(); setStatus('Принимаю задания…');
          try {
            await beforeAccept();
            applyState(await acceptMyShiftHandover(row.id));
            await refresh(); setStatus('Задания добавлены в ваш чек-лист.');
          } catch (error) { setStatus(handoverError(error), true); }
          finally { busy = false; render(); }
        });
        article.append(accept);
      }
      list.append(article);
    }
    if (!incoming.length) list.append(node('p', 'section-copy', 'Переданных заданий и заметок пока нет.'));
    outgoingList?.replaceChildren();
    if (outgoingList && (outgoing.length || outgoingError)) {
      outgoingList.append(node('h3', '', 'Отправлено сменщикам'));
      if (outgoingError) outgoingList.append(node('p', 'handover-meta', 'Статус получателей пока недоступен.'));
      for (const message of outgoing) {
        const recipients = (message.recipients ?? []).filter(person => Date.parse(person.ends_at) > now);
        if (!recipients.length) continue;
        const article = node('article', 'handover-row');
        article.append(node('p', 'handover-meta', date.format(new Date(message.created_at)) + ' МСК'));
        for (const person of recipients) article.append(node('p', 'handover-meta', `${person.name || 'Коллега'} · ${person.accepted_at ? 'Принято' : 'Ожидает принятия'}`));
        outgoingList.append(article);
      }
    }
    const canSend = state.can_send && Date.parse(state.shift_ends_at) > now;
    send.disabled = !canSend || sending;
    document.getElementById('handoverUnavailable').hidden = Boolean(canSend);
    root.classList.remove('hidden');
    plan();
  }
  function plan() {
    clearTimeout(timer); timer = null;
    if (document.hidden) return;
    const boundaries = [state?.shift_ends_at, ...(state?.incoming ?? []).flatMap(row => [row.starts_at, row.ends_at]),
      ...outgoing.flatMap(message => (message.recipients ?? []).map(person => person.ends_at))]
      .map(value => Date.parse(value) - Date.now()).filter(value => value > 0);
    const delay = Math.min(60000, ...boundaries);
    timer = setTimeout(async () => {
      render(); // Expire free text locally even if the network is unavailable.
      try { await refreshChecklist(); await refresh(); } catch { /* Keep the last non-expired snapshot. */ }
    }, Math.max(50, delay));
  }
  async function refresh() {
    const expected = generation;
    const [received, sent] = await Promise.all([
      getMyShiftHandovers(),
      getMyOutgoingShiftHandovers().then(rows => ({ rows })).catch(() => ({ rows: [], error: true })),
    ]);
    if (expected !== generation) return;
    outgoing = sent.rows; outgoingError = Boolean(sent.error);
    state = received; render();
  }
  document.getElementById('handoverRefresh').addEventListener('click', async () => {
    try { await refreshChecklist(); await refresh(); setStatus('Обновлено.'); }
    catch (error) { setStatus(handoverError(error), true); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending || send.disabled) return;
    const values = tasks.value.split(/\r?\n/).map(text => text.trim()).filter(Boolean);
    const freeText = note.value.trim();
    if ((!values.length && !freeText) || values.length > 20 || values.some(text => text.length > 160) || freeText.length > 4000) {
      setStatus(messages.at(-1)[1], true); return;
    }
    const payload = JSON.stringify([values, freeText]);
    if (payload !== requestPayload || !requestId) { requestId = crypto.randomUUID(); requestPayload = payload; }
    sending = true; send.disabled = true; setStatus('Передаю сменщикам…');
    try {
      const result = await sendMyShiftHandover({ requestId, tasks: values, note: freeText });
      tasks.value = ''; note.value = ''; requestId = null; requestPayload = '';
      form.closest('details').open = false;
      setStatus(`Передано сотрудникам: ${result.recipients}.`);
      await refresh().catch(() => undefined);
      if (result.department_key) {
        try { await sendPushNotifications({ departmentKey: result.department_key, type: 'shift_handover_ready' }); }
        catch { /* Server cron retries the notification; never resend the task. */ }
      }
    } catch (error) { setStatus(handoverError(error), true); }
    finally { sending = false; render(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); timer = null; return; }
    render();
    void refreshChecklist().then(refresh).catch(() => undefined);
  });
  window.addEventListener('pagehide', () => { clearTimeout(timer); timer = null; list.replaceChildren(); });
  return { clear() {
    generation += 1; state = null; clearTimeout(timer); timer = null;
    list.replaceChildren(); outgoingList?.replaceChildren(); outgoing = []; outgoingError = false; tasks.value = ''; note.value = ''; status.textContent = ''; root.classList.add('hidden');
  }, async init() {
    try { await refresh(); }
    catch (error) { root.classList.remove('hidden'); send.disabled = true; setStatus(handoverError(error), true); }
  } };
}
