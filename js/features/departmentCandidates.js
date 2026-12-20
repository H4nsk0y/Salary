import { listManagedDepartmentCandidates, addManagedDepartmentCandidate } from '../db.js';
import { POSITION_OPTIONS, BRANCH_OPTIONS } from './employeeProfileOptions.js';
const positions = new Map(POSITION_OPTIONS), branches = new Map(BRANCH_OPTIONS);
const errorText = (error) => /CANDIDATE_ALREADY_ASSIGNED/.test(error?.message || '') ? 'Сотрудника уже добавили в отдел. Обновите список.'
  : /CANDIDATE_POSITION_MISMATCH|CANDIDATE_NOT_AVAILABLE/.test(error?.message || '') ? 'Должность или доступность сотрудника изменились. Обновите список.'
  : /PGRST202|schema cache|managed_.*department_candidate/.test(error?.message || '') ? 'Для добавления сотрудников нужно применить SQL 085.'
  : error?.message || 'Не удалось загрузить список сотрудников.';

export function initDepartmentCandidates({ departmentKey, onAdded }) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'schedule-tools-button admin-icon-action';
  button.setAttribute('aria-label', 'Добавить сотрудника');button.dataset.tooltip = 'Добавить сотрудника';
  button.innerHTML = '<!-- Lucide user-round-plus, ISC --><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 21a8 8 0 0 1 13.292-6"/><circle cx="10" cy="8" r="5"/><path d="M19 16v6m-3-3h6"/></svg>';
  document.getElementById('scheduleToolButtons')?.append(button);
  const dialog = document.createElement('dialog');
  dialog.className = 'timesheet-snapshot-dialog';
  dialog.setAttribute('aria-labelledby', 'departmentCandidatesTitle');
  dialog.innerHTML = `<div class="schedule-tools-head"><h2 id="departmentCandidatesTitle">Добавить сотрудника</h2><button type="button" class="schedule-tools-button" data-close aria-label="Закрыть">×</button></div><div class="schedule-tools-body"><label for="departmentCandidateSearch">Поиск по имени или должности</label><input id="departmentCandidateSearch" type="search" autocomplete="off" style="width:100%;margin:12px 0"><div data-candidates></div><p data-status role="status" aria-live="polite"></p></div>`;
  document.body.append(dialog);
  const search = dialog.querySelector('input'), list = dialog.querySelector('[data-candidates]'), status = dialog.querySelector('[data-status]');
  let version = 0, timer = null, busy = false;
  async function load() {
    const request = ++version;
    list.replaceChildren(); status.textContent = 'Загружаю…';
    try {
      const users = await listManagedDepartmentCandidates(departmentKey, search.value.trim());
      if (request !== version || !dialog.open) return;
      status.textContent = users.length ? '' : 'Нет нераспределённых сотрудников с должностью вашего отдела.';
      for (const user of users) {
        const row = document.createElement('div'); row.className = 'snapshot-list-item';
        const caption = document.createElement('div'), name = document.createElement('strong'), detail = document.createElement('small');
        name.textContent = user.display_name || 'Имя не указано';
        detail.textContent = [positions.get(user.position) || user.position, branches.get(user.branch) || user.branch].filter(Boolean).join(' · ');
        caption.append(name, detail);
        const add = document.createElement('button'); add.type = 'button'; add.className = 'schedule-tools-button'; add.textContent = 'Добавить';
        add.addEventListener('click', async () => {
          if (busy) return;
          busy = true; dialog.querySelectorAll('button:not([data-close]),input').forEach(el => { el.disabled = true; });
          try {
            await addManagedDepartmentCandidate(departmentKey, user.user_id);
            await onAdded();
            if (dialog.open) { await load(); status.textContent = `${user.display_name || 'Сотрудник'} — добавлен в отдел.`; }
          } catch (error) { if (dialog.open) status.textContent = errorText(error); }
          finally { busy = false; dialog.querySelectorAll('button,input').forEach(el => { el.disabled = false; }); }
        });
        row.append(caption, add); list.append(row);
      }
    } catch (error) { if (request === version && dialog.open) status.textContent = errorText(error); }
  }
  button.addEventListener('click', () => { if (!dialog.open) { search.value = ''; dialog.showModal(); void load(); search.focus(); } });
  search.addEventListener('input', () => { version++; clearTimeout(timer); timer = setTimeout(load, 250); });
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { version++; clearTimeout(timer); });
}
