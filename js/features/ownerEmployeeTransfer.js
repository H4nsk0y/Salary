import { ownerEmployeeTransferOptions, ownerListEmployeeTransfers, ownerScheduleEmployeeTransfer, ownerCancelEmployeeTransfer } from '../db.js';
import { BRANCH_OPTIONS } from './employeeProfileOptions.js';
import { confirmDialog } from '../modal.js';

const rub = value => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 }).format(value);
const date = value => String(value).split('-').reverse().join('.');
function errorText(error) {
  const raw = String(error?.message ?? error);
  if (/PGRST202|function.*employee_transfer/.test(raw)) return 'Для перевода с даты требуется SQL-скрипт 090.';
  const errors = { ACCESS_DENIED: 'Переводы доступны только владельцу.', INVALID_TRANSFER_DATE: 'Выберите будущую дату в пределах года.',
    TRANSFER_ALREADY_SCHEDULED: 'У сотрудника уже есть запланированный перевод.', INVALID_TRANSFER_POSITION: 'Выберите обычную должность выбранного отдела. Руководитель назначается отдельно.',
    INVALID_OKLAD: 'Укажите положительный месячный оклад.', OLD_OKLAD_REQUIRED: 'Сначала укажите точный прежний оклад в профиле.', TRANSFER_ALREADY_EFFECTIVE: 'Перевод уже вступил в силу и не может быть отменён.' };
  return Object.entries(errors).find(([key]) => raw.includes(key))?.[1] ?? 'Не удалось сохранить перевод. Проверьте соединение и повторите.';
}
const el = (tag, text, cls = '') => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; node.className = cls; return node; };
function options(select, choices) {
  select.replaceChildren();
  for (const [value, label] of choices) { const option = el('option', label); option.value = value; select.append(option); }
}

export function createOwnerEmployeeTransfer({ getDepartments, refreshed }) {
  const root = document.getElementById('ownerEmployeeTransfer');
  if (!root) return { open() {} };
  const form = root.querySelector('form'), department = root.querySelector('[name=department]'), position = root.querySelector('[name=position]');
  const branch = root.querySelector('[name=branch]'), salary = root.querySelector('[name=oklad]'), effective = root.querySelector('[name=date]');
  const weekly = root.querySelector('[name=weekly]'), status = root.querySelector('[role=status]'), list = root.querySelector('[data-transfers]');
  const submit = root.querySelector('[type=submit]');
  let user = null, catalog = [], revision = 0, busy = false;
  options(branch, BRANCH_OPTIONS.filter(([value]) => value));
  function positions() {
    options(position, catalog.filter(item => item.department_key === department.value && !item.is_leader_position)
      .map(item => [item.value, item.label]));
  }
  department.addEventListener('change', positions);
  async function load() {
    const expected = ++revision, id = user?.user_id;
    if (!id) return;
    submit.disabled = true; status.textContent = 'Загружаю переводы…';
    try {
      const history = await ownerListEmployeeTransfers(id);
      if (expected !== revision || user?.user_id !== id) return;
      list.replaceChildren();
      const pending = history.some(row => row.status === 'scheduled');
      for (const row of history) {
        const line = el('div', undefined, 'employee-transfer-row');
        const labels = { scheduled: 'Запланирован', applied: 'Применён', cancelled: 'Отменён', blocked: 'Не применён: исходные данные изменились' };
        line.append(el('strong', `${date(row.effective_on)} · ${rub(row.before_terms.oklad)} → ${rub(row.after_terms.oklad)}`), el('span', labels[row.status]));
        if (row.status === 'scheduled') {
          const cancel = el('button', 'Отменить перевод'); cancel.type = 'button';
          cancel.addEventListener('click', async () => {
            if (busy || !await confirmDialog({ title: 'Отменить перевод?', message: `Перевод с ${date(row.effective_on)} не будет применён.`, confirmText: 'Отменить перевод' })) return;
            busy = true; cancel.disabled = true;
            try { await ownerCancelEmployeeTransfer(row.id); await load(); await refreshed?.(); }
            catch (error) { status.textContent = errorText(error); }
            finally { busy = false; cancel.disabled = false; }
          });
          line.append(cancel);
        }
        list.append(line);
      }
      status.textContent = pending ? 'До даты перевода действуют прежние условия.' : '';
      submit.disabled = pending || user.role === 'owner';
    } catch (error) { status.textContent = errorText(error); }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!user || busy || submit.disabled) return;
    const oklad = Number(salary.value.replace(',', '.').replace(/\s/g, ''));
    if (!effective.value || !(oklad > 0) || !department.value || !position.value) { status.textContent = 'Заполните дату, отдел, должность и оклад.'; return; }
    const target = user;
    if (!await confirmDialog({ title: 'Запланировать перевод?', message: `${target.display_name}: с ${date(effective.value)} — ${position.selectedOptions[0].textContent}, ${branch.selectedOptions[0].textContent}, месячный оклад ${rub(oklad)}. До этой даты сохраняются прежние условия.`, confirmText: 'Запланировать' })) return;
    busy = true; submit.disabled = true; status.textContent = 'Сохраняю…';
    try {
      await ownerScheduleEmployeeTransfer(target.user_id, { date: effective.value, department: department.value, position: position.value, branch: branch.value, oklad, weeklyHours: Number(weekly.value) });
      await load(); await refreshed?.();
    } catch (error) { status.textContent = errorText(error); submit.disabled = false; }
    finally { busy = false; }
  });
  return { async open(row) {
    revision++; user = row; root.hidden = !row; if (!row) return;
    options(department, (getDepartments?.() ?? []).map(item => [item.key, item.name]));
    department.value = row.department_key ?? ''; branch.value = row.branch ?? 'chateau_alvisa'; salary.value = row.oklad ?? '';
    weekly.value = String(row.weekly_hours ?? 40);
    const tomorrow = new Date(Date.now() + 86400000);
    effective.min = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(tomorrow);
    effective.value = ''; root.querySelector('details').open = false; list.replaceChildren();
    const expected = revision;
    try { const result = await ownerEmployeeTransferOptions(); if (user?.user_id !== row.user_id || expected !== revision) return; catalog = result.positions ?? []; positions(); position.value = row.position ?? ''; }
    catch { catalog = []; positions(); }
    await load();
  } };
}
