import { requireSession } from "./auth.js";
import {
  getMyProfile,
  listAllDepartments,
  ownerListDepartmentMembers,
  ownerListAvailableProfiles,
  ownerAddDepartmentMember,
  ownerRemoveDepartmentMember,
  ownerListDepartmentEditors,
  ownerAddDepartmentEditor,
  ownerRemoveDepartmentEditor,
  ownerBroadcastProductUpdate,
  sendPushNotifications,
} from "./db.js";
import { startPresenceHeartbeat } from "./presence.js";
import { confirmDialog } from "./modal.js";
import { setUiStatus } from "./uiStatus.js";


document.body.classList.add("is-loaded");

const statusPill = document.getElementById("statusPill");
const errorBox = document.getElementById("errorBox");
const departmentsGrid = document.getElementById("departmentsGrid");
const departmentsCount = document.getElementById("departmentsCount");
const departmentsDialog = document.getElementById("departmentsDialog");
const openDepartmentsBtn = document.getElementById("openDepartmentsBtn");
const departmentSearch = document.getElementById("departmentSearch");
const pickerStatus = document.getElementById("departmentPickerStatus");
const retryDepartmentsBtn = document.getElementById("retryDepartmentsBtn");

const departmentManagerSection = document.getElementById("departmentManagerSection");
const departmentManagerTitle = document.getElementById("departmentManagerTitle");
const departmentManagerMeta = document.getElementById("departmentManagerMeta");
const departmentOpenTimesheetLink = document.getElementById("departmentOpenTimesheetLink");
const refreshDepartmentBtn = document.getElementById("refreshDepartmentBtn");
const departmentMembersCount = document.getElementById("departmentMembersCount");
const departmentMembersList = document.getElementById("departmentMembersList");
const availableUsersSelect = document.getElementById("availableUsersSelect");
const availableUsersCount = document.getElementById("availableUsersCount");
const addMemberBtn = document.getElementById("addMemberBtn");

const departmentEditorsCount = document.getElementById("departmentEditorsCount");
const departmentEditorsList = document.getElementById("departmentEditorsList");
const editorUsersSelect = document.getElementById("editorUsersSelect");
const editorUsersCount = document.getElementById("editorUsersCount");
const addEditorBtn = document.getElementById("addEditorBtn");
const broadcastUpdatesBtn = document.getElementById("broadcastUpdatesBtn");

let selectedDepartment = null;
let isDepartmentBusy = false;
let hasOwnerAccess = false;
let departmentsLoading = false;
let loadedDepartments = null;
let previousBodyOverflow = "";
let ownerContextKey = '', recentDepartment = '';

openDepartmentsBtn?.addEventListener("click", () => {
  if (!hasOwnerAccess || departmentsDialog.open) return;
  previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  departmentSearch.value = "";
  filterDepartments();
  departmentsDialog.showModal();
  openDepartmentsBtn.setAttribute("aria-expanded", "true");
  departmentSearch.focus();
  requestAnimationFrame(() => departmentsGrid.querySelector('[aria-current="true"]')?.scrollIntoView({block:'center'}));
});
document.getElementById("closeDepartmentsBtn")?.addEventListener("click", () => departmentsDialog.close());
departmentsDialog?.addEventListener("close", () => {
  document.body.style.overflow = previousBodyOverflow;
  openDepartmentsBtn?.setAttribute("aria-expanded", "false");
});
departmentsDialog?.addEventListener("click", event => {
  if (event.target !== departmentsDialog) return;
  const rect = departmentsDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) departmentsDialog.close();
});
departmentSearch?.addEventListener("input", filterDepartments);
retryDepartmentsBtn?.addEventListener("click", () => {
  void loadDepartments().catch(error => setError(error?.message || "Не удалось загрузить отделы."));
});

broadcastUpdatesBtn?.addEventListener("click", async () => {
  if (!hasOwnerAccess) return;
  const confirmed = await confirmDialog({
    title: "Сообщить всем об обновлении?",
    message: "Пользователи с активными push-уведомлениями получат сообщение о новой версии ALVISA SALARY.",
    note: "Уведомление приведёт на страницу «Новости и обновления».",
    confirmText: "Отправить",
    cancelText: "Отмена",
    tone: "info",
  });
  if (!confirmed) return;

  broadcastUpdatesBtn.disabled = true;
  setError(null);
  setStatus("Отправляю обновление…", "busy");
  try {
    const recipients = await ownerBroadcastProductUpdate();
    const delivery = await sendPushNotifications({ type: "product_update", allUsers: true });
    const sent = Number(delivery?.sent) || 0;
    setStatus(`Получателей: ${recipients}, push отправлено: ${sent}`, "ok");
  } catch (error) {
    setStatus("Ошибка рассылки", "err");
    setError(error?.message || "Не удалось отправить уведомление об обновлении.");
  } finally {
    broadcastUpdatesBtn.disabled = false;
  }
});

function setStatus(text, tone = "neutral") {
  setUiStatus(statusPill, text, tone, { accent: "ring" });
}

function setError(msg) {
  if (!errorBox) return;

  if (!msg) {
    errorBox.classList.add("hidden");
    errorBox.textContent = "";
    return;
  }

  errorBox.classList.remove("hidden");
  errorBox.textContent = msg;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function buildPersonLabel(row) {
  const displayName = String(row?.display_name ?? "").trim();
  const position = String(row?.position ?? row?.position_name ?? "").trim();
  const tabNumber = String(row?.tab_number ?? "").trim();

  const main = displayName || position || "Сотрудник";
  const metaParts = [];
  if (position && position !== main) metaParts.push(position);
  if (tabNumber) metaParts.push(`Таб. № ${tabNumber}`);

  return {
    main,
    meta: metaParts.join(" • "),
  };
}

function renderDepartments(departments) {
  if (!departmentsGrid) return;
  departmentsGrid.replaceChildren();
  for (const department of departments) {
    const name = department.name || department.key;
    const row = document.createElement("div");
    row.className = "owner-department-choice";
    row.dataset.search = `${name} ${department.key}`.toLocaleLowerCase("ru-RU").replaceAll("ё", "е");
    const link = document.createElement("a");
    link.href = `admin.html?department=${encodeURIComponent(department.key)}`;
    if (recentDepartment === department.key) link.setAttribute('aria-current', 'true');
    link.addEventListener('click', () => {
      recentDepartment = department.key;
      try { sessionStorage.setItem(ownerContextKey, recentDepartment); } catch { /* Optional navigation memory. */ }
    });
    link.setAttribute("aria-label", `Открыть табель: ${name}`);
    const title = document.createElement("span");
    title.textContent = name;
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    link.append(title, arrow);
    const manageBtn = document.createElement("button");
    manageBtn.type = "button";
    manageBtn.className = "owner-department-manage";
    manageBtn.title = `Управлять составом: ${name}`;
    manageBtn.setAttribute("aria-label", manageBtn.title);
    const icon = document.querySelector(".owner-users-link > svg");
    if (icon) manageBtn.append(icon.cloneNode(true));
    manageBtn.addEventListener("click", async () => {
      departmentsDialog.close();
      try { await openDepartmentManager(department); }
      catch (error) { setStatus("Ошибка загрузки", "err"); setError(error?.message || "Не удалось загрузить состав отдела."); }
    });
    row.append(link, manageBtn);
    departmentsGrid.append(row);
  }
  filterDepartments();
}

function filterDepartments() {
  if (!departmentsGrid) return;
  const query = String(departmentSearch?.value || "").trim().toLocaleLowerCase("ru-RU").replaceAll("ё", "е");
  let visible = 0;
  for (const row of departmentsGrid.children) {
    row.hidden = !row.dataset.search.includes(query);
    if (!row.hidden) visible++;
  }
  if (departmentsCount) departmentsCount.textContent = query ? `${visible} / ${loadedDepartments?.length || 0}` : String(visible);
  if (loadedDepartments !== null) pickerStatus.textContent = visible ? "" : query ? "Отдел не найден." : "Отделы пока не добавлены.";
}

async function loadDepartments() {
  if (!hasOwnerAccess || departmentsLoading) return;
  departmentsLoading = true;
  pickerStatus.textContent = "Загружаю отделы…";
  retryDepartmentsBtn.hidden = true;
  try {
    const departments = await listAllDepartments();
    loadedDepartments = departments;
    renderDepartments(departments);
    const forms = { one: "отдел", few: "отдела", many: "отделов", other: "отдела" };
    const label = `${departments.length} ${forms[new Intl.PluralRules("ru").select(departments.length)]}`;
    document.getElementById("departmentsLaunchCount").textContent = label;
    setError(null);
    setStatus("Готово", "ok");
  } catch (error) {
    pickerStatus.textContent = "Не удалось загрузить отделы. Проверьте соединение и попробуйте снова.";
    retryDepartmentsBtn.hidden = false;
    throw error;
  } finally { departmentsLoading = false; }
}

function renderDepartmentMembers(rows) {
  if (!departmentMembersList) return;

  departmentMembersList.innerHTML = "";

  const list = Array.isArray(rows) ? rows : [];
  if (departmentMembersCount) {
    departmentMembersCount.textContent = `${list.length} сотрудников`;
  }

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "owner-empty p-4 text-sm text-slate-300";
    empty.textContent = "В этом отделе пока нет сотрудников.";
    departmentMembersList.appendChild(empty);
    return;
  }

  for (const row of list) {
    const item = document.createElement("div");
    item.className = "owner-list-item p-4";

    const label = buildPersonLabel(row);

    const top = document.createElement("div");
    top.className = "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

    const left = document.createElement("div");
    left.className = "min-w-0";

    const main = document.createElement("div");
    main.className = "truncate text-sm font-semibold text-slate-100";
    main.textContent = label.main;

    const meta = document.createElement("div");
    meta.className = "mt-1 text-xs text-slate-400";
    meta.textContent = label.meta || `ID: ${row.user_id}`;

    left.append(main, meta);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className =
      "owner-button-danger rounded-md bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 ring-1 ring-rose-500/20 transition hover:bg-rose-500/15";
    removeBtn.textContent = "Убрать из отдела";
    removeBtn.addEventListener("click", async () => {
      if (!selectedDepartment?.key) return;

      const ok = await confirmDialog({
        title: "Убрать из отдела?",
        message: `"${label.main}" будет убран из отдела "${selectedDepartment.name || selectedDepartment.key}".`,
        confirmText: "Убрать",
        cancelText: "Оставить",
        tone: "danger",
      });
      if (!ok) return;

      try {
        setStatus("Убираю сотрудника…", "busy");
        setError(null);
        await ownerRemoveDepartmentMember(selectedDepartment.key, row.user_id);
        await loadDepartmentManagement(selectedDepartment);
        setStatus("Сотрудник убран из отдела", "ok");
      } catch (e) {
        setStatus("Ошибка удаления", "err");
        setError(e?.message || "Не удалось убрать сотрудника из отдела.");
      }
    });

    top.append(left, removeBtn);
    item.appendChild(top);
    departmentMembersList.appendChild(item);
  }
}

function renderAvailableProfiles(rows) {
  if (!availableUsersSelect) return;

  const list = Array.isArray(rows) ? rows : [];
  availableUsersSelect.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = list.length
    ? "Выберите сотрудника"
    : "Нет свободных сотрудников";
  availableUsersSelect.appendChild(placeholder);

  for (const row of list) {
    const label = buildPersonLabel(row);
    const opt = document.createElement("option");
    opt.value = row.user_id;
    opt.textContent = label.meta ? `${label.main} — ${label.meta}` : label.main;
    availableUsersSelect.appendChild(opt);
  }

  availableUsersSelect.disabled = !list.length;
  if (addMemberBtn) addMemberBtn.disabled = !list.length;

  if (availableUsersCount) {
    availableUsersCount.textContent = `${list.length} свободных сотрудников`;
  }
}

function renderEditorCandidates(rows, editorUserIds) {
  if (!editorUsersSelect) return;

  const taken = new Set(Array.isArray(editorUserIds) ? editorUserIds : []);
  const list = (Array.isArray(rows) ? rows : []).filter((row) => !taken.has(row.user_id));

  editorUsersSelect.innerHTML = "";

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = list.length
    ? "Выберите сотрудника"
    : "Некого назначать";
  editorUsersSelect.appendChild(placeholder);

  for (const row of list) {
    const label = buildPersonLabel(row);
    const opt = document.createElement("option");
    opt.value = row.user_id;
    opt.textContent = label.meta ? `${label.main} — ${label.meta}` : label.main;
    editorUsersSelect.appendChild(opt);
  }

  editorUsersSelect.disabled = !list.length;
  if (addEditorBtn) addEditorBtn.disabled = !list.length;

  if (editorUsersCount) {
    editorUsersCount.textContent = `${list.length} кандидатов`;
  }
}

function renderDepartmentEditors(rows) {
  if (!departmentEditorsList) return;

  departmentEditorsList.innerHTML = "";

  const list = Array.isArray(rows) ? rows : [];
  if (departmentEditorsCount) {
    departmentEditorsCount.textContent = `${list.length} редакторов`;
  }

  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "owner-empty p-4 text-sm text-slate-300";
    empty.textContent = "Редакторы ещё не назначены.";
    departmentEditorsList.appendChild(empty);
    return;
  }

  for (const row of list) {
    const item = document.createElement("div");
    item.className = "owner-list-item p-4";

    const label = buildPersonLabel(row);

    const top = document.createElement("div");
    top.className = "flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between";

    const left = document.createElement("div");
    left.className = "min-w-0";

    const main = document.createElement("div");
    main.className = "truncate text-sm font-semibold text-slate-100";
    main.textContent = label.main;

    const meta = document.createElement("div");
    meta.className = "mt-1 text-xs text-slate-400";
    meta.textContent = label.meta || `ID: ${row.user_id}`;

    left.append(main, meta);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className =
      "owner-button-danger rounded-md bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-200 ring-1 ring-amber-500/20 transition hover:bg-amber-500/15";
    removeBtn.textContent = "Снять права";
    removeBtn.addEventListener("click", async () => {
      if (!selectedDepartment?.key) return;

      const ok = await confirmDialog({
        title: "Снять права редактора?",
        message: `"${label.main}" больше не сможет редактировать табель этого отдела.`,
        confirmText: "Снять права",
        cancelText: "Оставить",
        tone: "warning",
      });
      if (!ok) return;

      try {
        setStatus("Снимаю права…", "busy");
        setError(null);
        await ownerRemoveDepartmentEditor(selectedDepartment.key, row.user_id);
        await loadDepartmentManagement(selectedDepartment);
        setStatus("Права редактора сняты", "ok");
      } catch (e) {
        setStatus("Ошибка", "err");
        setError(e?.message || "Не удалось снять права редактора.");
      }
    });

    top.append(left, removeBtn);
    item.appendChild(top);
    departmentEditorsList.appendChild(item);
  }
}


async function loadDepartmentManagement(department) {
  if (!department?.key) return;
  if (isDepartmentBusy) return;

  isDepartmentBusy = true;

  try {
    setStatus("Загружаю состав отдела…", "busy");
    setError(null);

    const [members, available, editors] = await Promise.all([
      ownerListDepartmentMembers(department.key),
      ownerListAvailableProfiles(department.key),
      ownerListDepartmentEditors(department.key),
    ]);

    selectedDepartment = department;

    if (departmentManagerSection) {
      departmentManagerSection.classList.remove("hidden");
    }

    if (departmentManagerTitle) {
      departmentManagerTitle.textContent = `Управление отделом: ${department.name || department.key}`;
    }

    if (departmentManagerMeta) {
      departmentManagerMeta.textContent = `Ключ отдела: ${department.key}`;
    }

    if (departmentOpenTimesheetLink) {
      departmentOpenTimesheetLink.href = `admin.html?department=${encodeURIComponent(department.key)}`;
    }

    renderDepartmentMembers(members);
    renderAvailableProfiles(available);
    renderDepartmentEditors(editors);

    const editorUserIds = editors.map((row) => row.user_id);
    const editorCandidates = [...members, ...available];
    renderEditorCandidates(editorCandidates, editorUserIds);

    setStatus("Состав отдела загружен", "ok");
  } finally {
    isDepartmentBusy = false;
  }
}

async function openDepartmentManager(department) {
  await loadDepartmentManagement(department);

  departmentManagerSection?.scrollIntoView({
    behavior: "smooth",
    block: "start",
  });
  departmentManagerTitle?.setAttribute("tabindex", "-1");
  departmentManagerTitle?.focus({ preventScroll: true });
}

refreshDepartmentBtn?.addEventListener("click", async () => {
  if (!selectedDepartment?.key) return;

  try {
    await loadDepartmentManagement(selectedDepartment);
  } catch (e) {
    setStatus("Ошибка обновления", "err");
    setError(e?.message || "Не удалось обновить состав отдела.");
  }
});

addMemberBtn?.addEventListener("click", async () => {
  if (!selectedDepartment?.key) return;

  const userId = String(availableUsersSelect?.value || "").trim();
  if (!userId) {
    setError("Сначала выберите сотрудника.");
    return;
  }

  const optionText =
    availableUsersSelect?.selectedOptions?.[0]?.textContent?.trim() || "Сотрудник";

  try {
    setStatus("Добавляю сотрудника…", "busy");
    setError(null);

    await ownerAddDepartmentMember(selectedDepartment.key, userId);
    await loadDepartmentManagement(selectedDepartment);

    setStatus("Сотрудник добавлен в отдел", "ok");
    setError(null);
  } catch (e) {
    setStatus("Ошибка добавления", "err");
    setError(e?.message || `Не удалось добавить "${optionText}" в отдел.`);
  }
});

addEditorBtn?.addEventListener("click", async () => {
  if (!selectedDepartment?.key) return;

  const userId = String(editorUsersSelect?.value || "").trim();
  if (!userId) {
    setError("Сначала выберите сотрудника для назначения.");
    return;
  }

  try {
    setStatus("Назначаю редактора…", "busy");
    setError(null);

    await ownerAddDepartmentEditor(selectedDepartment.key, userId);
    await loadDepartmentManagement(selectedDepartment);

    setStatus("Редактор назначен", "ok");
  } catch (e) {
    setStatus("Ошибка", "err");
    setError(e?.message || "Не удалось назначить редактора.");
  }
});

(async () => {
  try {
    await requireSession();
  } catch {
    location.href = "login.html?next=owner.html";
    return;
  }

  try {
    setStatus("Проверяю доступ…", "busy");
    setError(null);

    const profile = await getMyProfile();
    if (profile?.role !== "owner") {
      setStatus("Доступ запрещён", "err");
      setError("Эта страница доступна только овнеру.");
      return;
    }

    hasOwnerAccess = true;
    ownerContextKey = 'alvisa.owner.last-department:' + profile.user_id;
    try { recentDepartment = sessionStorage.getItem(ownerContextKey) || ''; } catch { /* Storage may be disabled. */ }
    document.getElementById("ownerActions").hidden = false;

    startPresenceHeartbeat("Owner: отделы");

    setStatus("Загружаю отделы…", "busy");
    await loadDepartments();

    setStatus("Готово", "ok");
  } catch (e) {
    setStatus("Ошибка загрузки", "err");
    setError(e?.message || "Не удалось загрузить список отделов.");
  }
})();
