import { getSession } from '../auth.js';
import { staffAwardsProposalContext, staffAwardsPropose, ownerStaffAwardProposals, ownerReviewStaffAwardProposal } from '../db.js';
import { awardError } from './awardsModel.js';

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const normalize = value => String(value ?? '').trim().replace(/\s+/gu, ' ');
const labels = { pending: 'На проверке', approved: 'Добавлен', rejected: 'Отклонён' };
function field(form, text, input) {
  const wrap = el('div', 'awards-proposal-field'), label = el('label', '', text);
  input.id = `award-proposal-${crypto.randomUUID()}`; label.htmlFor = input.id;
  wrap.append(label, input); form.append(wrap); return input;
}
function select(options, empty) {
  const n = el('select', 'awards-search'); n.append(new Option(empty, ''));
  for (const [value, text] of options) n.append(new Option(text, value)); return n;
}

export async function openAwardProposals({ owner = false, userId, onApproved = () => {} } = {}) {
  const dialog = el('dialog', 'awards-proposals-dialog'); dialog.setAttribute('aria-labelledby', 'awardProposalTitle');
  const header = el('div', 'awards-proposals-head'), title = el('h2', '', owner ? 'Предложения кандидатов' : 'Предложить кандидата'); title.id = 'awardProposalTitle';
  const close = el('button', 'awards-button', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Закрыть'); close.title = 'Закрыть';
  header.append(title, close); const body = el('div', 'awards-proposals-body'), status = el('p', 'awards-status', 'Загружаю…'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const content = el('div'); body.append(status, content); dialog.append(header, body); document.body.append(dialog);
  let busy = false, data = null, requestId = '', form = null;
  const active = () => dialog.isConnected;
  async function checkSession() { if ((await getSession())?.user?.id !== userId) throw new Error('NO_SESSION'); }
  const setBusy = value => { busy = value; dialog.querySelectorAll('button,input,select,textarea').forEach(n => n.disabled = value); };
  const fail = e => { const raw = String(e?.message ?? e); status.textContent = /AWARD_|OWNER_REQUIRED|NO_SESSION|NOMINEE_NOT_FOUND|PGRST202/.test(raw) ? awardError(e) : 'Не удалось обработать предложение. Проверьте соединение и повторите. Введённые данные сохранены.'; status.className = 'awards-error'; };
  function finish() { if (!busy) dialog.close(); }
  close.addEventListener('click', finish);
  dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  function history() {
    const list = el('div', 'awards-proposal-history');
    if (!data.proposals?.length) return list;
    list.append(el('h3', '', 'Мои предложения'));
    for (const row of data.proposals) {
      const item = el('article', 'awards-proposal-row');
      item.append(el('strong', '', row.display_name), el('p', 'awards-status', `${row.department_name} · ${labels[row.status] ?? row.status}`));
      if (row.approved_name) item.append(el('p', 'awards-status', `В списке: ${row.approved_name}${row.approved_department_name ? ' · ' + row.approved_department_name : ''}`));
      if (row.review_note) item.append(el('p', '', row.review_note)); list.append(item);
    }
    return list;
  }
  function userForm() {
    content.replaceChildren(); form = el('form', 'awards-proposal-form'); form.noValidate = true;
    const name = el('input', 'awards-search'); name.maxLength = 200; name.autocomplete = 'off'; name.name = 'candidateName';
    field(form, 'ФИО сотрудника', name);
    const department = field(form, 'Отдел', select(data.departments.map(d => [d.key, d.name]), 'Выберите отдел')); department.name = 'candidateDepartment';
    form.append(el('p', 'awards-status', 'После проверки овнером кандидат появится в общем списке. Предложение не считается голосом и не расходует возможность его изменить.'));
    const send = el('button', 'awards-button awards-primary', 'Отправить на проверку'); send.type = 'submit'; form.append(send); content.append(form, history());
    form.addEventListener('input', () => requestId = '');
    form.addEventListener('submit', async e => {
      e.preventDefault(); if (busy) return;
      const value = normalize(name.value);
      if ([...value].length < 5 || [...value].length > 200 || value.split(' ').length < 2) { fail(new Error('AWARD_PROPOSAL_NAME_REQUIRED')); name.focus(); return; }
      if (!department.value) { fail(new Error('AWARD_DEPARTMENT_REQUIRED')); department.focus(); return; }
      setBusy(true); status.className = 'awards-status'; status.textContent = 'Отправляю…';
      try {
        await checkSession(); requestId ||= crypto.randomUUID();
        await staffAwardsPropose(value, department.value, requestId);
        if (!active()) return;
        status.textContent = 'Предложение отправлено на проверку. Ваш голос и возможность его изменить сохранены.';
        requestId = ''; form.reset();
        try { const next = await staffAwardsProposalContext(); if (active()) { data = next; userForm(); } } catch { /* Submission succeeded; a failed history refresh must not resend it. */ }
      } catch (error) { if (active()) fail(error); }
      finally { if (active()) setBusy(false); }
    });
  }
  async function ownerList() {
    await checkSession(); const rows = await ownerStaffAwardProposals(); if (!active()) return;
    content.replaceChildren(); status.className = 'awards-status'; status.textContent = rows.length ? `На проверке: ${rows.length}` : 'Новых предложений нет.';
    for (const row of rows) {
      const item = el('form', 'awards-proposal-row'); item.noValidate = true;
      item.append(el('h3', '', row.display_name), el('p', 'awards-status', `${row.department_name} · Предложил: ${row.proposed_by_name || 'Сотрудник'}`));
      const name = el('input', 'awards-search'); name.value = row.display_name; name.maxLength = 200; field(item, 'ФИО в списке кандидатов', name);
      const dept = field(item, 'Отдел', select(data.departments.map(d => [d.key, d.name]), 'Выберите отдел')); dept.value = row.department_key;
      const existing = field(item, 'Уже есть в списке', select((data.candidates || []).map(p => [p.user_id, `${p.display_name} · ${p.department_name}`]), 'Создать отдельного кандидата'));
      existing.addEventListener('change', () => { name.disabled = dept.disabled = Boolean(existing.value); });
      const note = el('textarea', 'awards-search'); note.rows = 2; note.maxLength = 1000; field(item, 'Комментарий сотруднику', note);
      const actions = el('div', 'awards-proposal-actions'), approve = el('button', 'awards-button awards-primary', 'Добавить кандидата'), reject = el('button', 'awards-button', 'Отклонить');
      approve.type = 'submit'; reject.type = 'button'; actions.append(approve, reject); item.append(actions); content.append(item);
      async function review(decision) {
        if (busy) return; setBusy(true); status.className = 'awards-status'; status.textContent = 'Сохраняю решение…';
        let saved = false;
        try {
          await checkSession();
          await ownerReviewStaffAwardProposal({ id: row.id, decision, name: normalize(name.value), departmentKey: dept.value, nomineeId: existing.value || null, note: note.value.trim() });
          saved = true;
          if (!active()) return;
          // Remove the processed row before optional refreshes; never present a saved decision as unsent.
          item.remove(); status.textContent = decision === 'approved' ? 'Кандидат добавлен. Голоса пользователей не изменены.' : 'Предложение отклонено.';
          if (decision === 'approved') {
            await onApproved(); data = await staffAwardsProposalContext(); await checkSession();
            for (const f of content.querySelectorAll('form')) {
              const s = f.querySelectorAll('select')[1], value = s.value;
              s.replaceChildren(new Option('Создать отдельного кандидата', ''), ...(data.candidates || []).map(p => new Option(`${p.display_name} · ${p.department_name}`, p.user_id))); s.value = value;
            }
          }
        } catch (error) { if (active()) { if (saved) status.textContent = 'Решение сохранено. Для обновления списка закройте и откройте окно заново.'; else fail(error); } }
        finally { if (active()) { setBusy(false); content.querySelectorAll('form').forEach(f => { const s = f.querySelectorAll('select'); if (s[1]?.value) { f.querySelector('input').disabled = true; s[0].disabled = true; } }); } }
      }
      item.addEventListener('submit', e => { e.preventDefault(); void review('approved'); }); reject.addEventListener('click', () => void review('rejected'));
    }
  }
  try {
    await checkSession(); data = await staffAwardsProposalContext(); await checkSession(); if (!active()) return;
    if (owner) await ownerList(); else { status.textContent = ''; userForm(); }
  } catch (error) { if (active()) fail(error); }
  return dialog;
}
