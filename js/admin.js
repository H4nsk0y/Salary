// =========================
// FILE: /admin.js
// =========================
import { getSession, requireSession, signOut } from "./auth.js";
import {
  clearDepartmentTimesheetMonthCache,
  getMyManagedDepartment,
  getMyDepartmentMembershipKey,
  getMyProfile,
  getDepartmentByKey,
  listEgaisDepartmentTimesheetView,
  listManagedDepartmentMembers,
  listDepartmentLeader,
  listManagedDepartmentNightShiftRestrictions,
  managedListTimesheetsBefore,
  managedLoadTimesheets,
  managedSaveManyTimesheets,
  ownerListDepartmentTimesheetAudit,
  ownerSearchDepartmentTimesheetAudit,
  removeManagedDepartmentMember,
  notifyPersonalTimesheetChanges,
  ownerCreateDepartmentInvite,
  sendPushNotifications,
  setDepartmentMemberOrder,
} from "./db.js";
import { confirmDialog } from "./modal.js";
import { beginPageTiming } from "./performanceTelemetry.js";
import { readableClientError } from "./clientErrorInsights.js";
import { POSITION_OPTIONS } from "./features/employeeProfileOptions.js";
import { saveOfflineTimesheet } from "./features/offlineTimesheets.js";
import { shouldNavigateGrid } from "./features/gridKeyboard.js";
import { startPresenceHeartbeat } from "./presence.js";
import { createSerialTaskQueue } from "./asyncTasks.js";
import { setUiStatus } from "./uiStatus.js";
import {
  getProductionCalendarMonth,
  shouldApplyProductionCalendar,
} from "./productionCalendar.js";
import {
  hardenTimesheetInput,
  rejectUnexpectedTimesheetAutofill,
} from "./timesheetInput.js";
import {
  normalizeShiftComments,
  openShiftCommentDialog,
  updateShiftCommentCell,
} from "./shiftComments.js";
import {
  getMatrixSelectionBounds,
  sumMatrixSelectionHours,
} from "./features/matrixSelection.js";
import { isTimesheetAutosaveDisabled, isManualSaveWarningEnabled } from "./features/autosavePreference.js?v=20261203-1";
import { scheduleAdjacentMonthPrefetch } from "./features/monthPrefetch.js";
import { initAdminTimesheetSnapshots } from "./features/adminTimesheetSnapshots.js?v=20261125-1";
import { planSnapshotRestore } from "./features/timesheetSnapshots.js";
import { initDepartmentCandidates } from './features/departmentCandidates.js';
import { filterAuditEntries } from "./features/auditSearch.js";
import {
  CHATEAU_ALVISA_BRANCH,
  DEFAULT_DAY_HOURS,
  DEFAULT_WEEKLY_HOURS,
  DISMISSED_LEAVE_TYPE,
  FEMALE_DAY_HOURS,
  formatHourForInput,
  getBaseDayHours,
  leaveTypeToCode,
  normalizeLeaveToken,
  normalizeLeaveTypeLegacy,
  normalizeNormSnapshot,
  normalizeWeeklyHours,
  NOT_EMPLOYED_LEAVE_TYPE,
  REDUCED_WEEKLY_HOURS,
  sanitizeDayCellValue,
  sanitizeHourNumber,
  sanitizeLeaveDisplayValue,
  sanitizeNumericValue,
} from "./features/timesheetValues.js";

document.body.classList.add("is-loaded");

const MAX_HOURS_PER_DAY = 24;
const MINOR_OVERTIME_LIMIT_HOURS = 10;
const SHORT_DAY_REDUCTION_HOURS = 1;
const TABLE_DRAG_THRESHOLD_PX = 5;
const ODYSSEY_BRANCH = "contract_odyssey";

const monthNames = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];
const monthNamesGenitive = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
const DOW_SHORT = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

const errorBox = document.getElementById("errorBox");
const logoutBtn = document.getElementById("logoutBtn");
const saveBtn = document.getElementById("saveBtn");
const saveSilentBtn = document.getElementById("saveSilentBtn");
const reloadBtn = document.getElementById("reloadBtn");
const clearMonthBtn = document.getElementById("clearMonthBtn");
const saveStatus = document.getElementById("saveStatus");

const monthSelect = document.getElementById("monthSelect");
const yearSelect = document.getElementById("yearSelect");
const monthYearDisplay = document.getElementById("monthYearDisplay");

const normMonthEl = document.getElementById("normMonth");
const normFirstHalfEl = document.getElementById("normFirstHalf");
const teamCountEl = document.getElementById("teamCount");

const headerRow = document.getElementById("headerRow");
const matrixBody = document.getElementById("matrixBody");
const headerRowOdyssey = document.getElementById("headerRowOdyssey");
const matrixBodyOdyssey = document.getElementById("matrixBodyOdyssey");
const tableScrollable = document.getElementById("tableScrollable");
const tableScrollableOdyssey = document.getElementById("tableScrollableOdyssey");
const odysseyEmptyState = document.getElementById("odysseyEmptyState");
const matrixBodies = [matrixBody, matrixBodyOdyssey].filter(Boolean);
const topTableScroll = document.getElementById("topTableScroll");
const topTableScrollSpacer = document.getElementById("topTableScrollSpacer");
const announcementLink = document.getElementById("announcementLink");
const createInviteBtn = document.getElementById("createInviteBtn");
const inviteBox = document.getElementById("inviteBox");
const inviteLinkInput = document.getElementById("inviteLinkInput");
const copyInviteBtn = document.getElementById("copyInviteBtn");
const adminPageHeading = document.getElementById("adminPageHeading");
const departmentViewNotice = document.getElementById("departmentViewNotice");
const auditLogBtn = document.getElementById("auditLogBtn");
const auditLogModal = document.getElementById("auditLogModal");
const auditLogCloseBtn = document.getElementById("auditLogCloseBtn");
const auditLogPeriod = document.getElementById("auditLogPeriod");
const auditLogList = document.getElementById("auditLogList");
const auditLogSearch = document.getElementById("auditLogSearch");

const backToTableLink = document.getElementById("backToTableLink");
const pageParams = new URLSearchParams(window.location.search);
const requestedDepartmentKey = String(pageParams.get("department") || "").trim();
const requestedEmployeeId = String(pageParams.get("employee") || "").trim();

let currentProfile = null;
let currentUserId = null;
let departmentViewOnly = false;

let year = new Date().getFullYear();
let month = new Date().getMonth();
let daysInMonth = 31;

let managedDepartment = null;
let teamStates = [];
let sharedHoliday = [];
let sharedTransferredOff = [];
let sharedShortDay = [];
let productionCalendarVersion = null;
let headerCells = [];
let columnCells = [];
let focusedDayIndex = null;
let isScrolledX = false;
let horizontalScrollRaf = 0;
let resizeRaf = 0;
let isSyncingHorizontalScroll = false;
let tableDragState = null;
let memberDragState = null;
let memberOrderSaveSeq = 0;
let matrixSelectionDrag = null;
let matrixSelectionWasDragged = false;

// Mobile toolbar
let mobileSelectedIdx = 0;
let mobileActiveState = null;
const mPrevDay = document.getElementById("mPrevDay");
const mNextDay = document.getElementById("mNextDay");
const mToday = document.getElementById("mToday");
const mHolidayBtn = document.getElementById("mHolidayBtn");
const mTransferredBtn = document.getElementById("mTransferredBtn");
const mShortBtn = document.getElementById("mShortBtn");
const mDayLabel = document.getElementById("mDayLabel");
const mEmployeeName = document.getElementById("mEmployeeName");
const mCommentBtn = document.getElementById("mCommentBtn");

let dirty = false;
let lastSavedSignature = "";
let changeRevision = 0;
let sharedMarksRevision = 0;
const dirtyUserRevisions = new Map();
let notificationBaselineByUserId = new Map();
let hasPendingPersonalPush = false;
let saveTimer = null;
const runTimesheetTask = createSerialTaskQueue();
const runMemberOrderTask = createSerialTaskQueue();
let monthTransitionPending = false;
let monthDataLoaded = false;
let cancelAdjacentMonthPrefetch = null;
let scheduleToolsInitializationPromise = null;
let auditLogEntries = [];
let auditLogSearchTimer = null;
let auditLogRequest = 0;

function setError(msg) {
  msg = readableClientError(msg);
  if (!msg) {
    errorBox.classList.add("hidden");
    errorBox.textContent = "";
    errorBox.classList.remove("shake");
    return;
  }
  errorBox.classList.remove("hidden");
  errorBox.textContent = msg;
  errorBox.classList.remove("shake");
  errorBox.offsetWidth;
  errorBox.classList.add("shake");
}

function isMobileNow() {
  return window.matchMedia?.("(max-width: 767px)")?.matches ?? (window.innerWidth < 768);
}

function syncHorizontalScrollState() {
  if (!tableScrollable) return;
  const next = tableScrollable.scrollLeft > 12;
  if (next === isScrolledX) return;
  isScrolledX = next;
  tableScrollable.classList.toggle("is-scrolled-x", next);
}

function auditShiftLabel(state) {
  const leave = leaveTypeToCode(state?.leave, state?.leave);
  if (leave) return `код ${leave}`;

  const day = sanitizeHourNumber(Number(state?.day));
  const night = sanitizeHourNumber(Number(state?.night));
  if (day > 0 && night > 0) return `день ${fmtHours(day)} / ночь ${fmtHours(night)}`;
  if (day > 0) return `день ${fmtHours(day)} ч`;
  if (night > 0) return `ночь ${fmtHours(night)} ч`;
  return "выходной";
}

function auditCalendarLabel(state) {
  if (state?.holiday) return "праздничный день";
  if (state?.transferred) return "перенесённый выходной";
  if (state?.short) return "сокращённый день";
  return "обычный день";
}

function appendAuditChange(parent, text) {
  const line = document.createElement("p");
  line.className = "timesheet-audit-change";
  line.textContent = text;
  parent.append(line);
}

function auditCommentExcerpt(value) {
  const text = String(value || "").trim();
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

function renderAuditEntry(entry) {
  const article = document.createElement("article");
  article.className = "timesheet-audit-entry";

  const meta = document.createElement("div");
  meta.className = "timesheet-audit-meta";
  const actor = document.createElement("span");
  actor.className = "timesheet-audit-actor";
  actor.textContent = entry?.actor_name || "Пользователь";
  const time = document.createElement("time");
  time.className = "timesheet-audit-time";
  const createdAt = new Date(entry?.created_at);
  time.textContent = Number.isNaN(createdAt.getTime())
    ? "Время неизвестно"
    : createdAt.toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
  meta.append(actor, time);
  article.append(meta);

  const calendarChanges = Array.isArray(entry?.calendar_changes) ? entry.calendar_changes : [];
  if (calendarChanges.length) {
    const group = document.createElement("div");
    group.className = "timesheet-audit-group";
    const title = document.createElement("div");
    title.className = "timesheet-audit-group-title";
    title.textContent = "Календарь отдела";
    group.append(title);
    for (const change of calendarChanges) {
      appendAuditChange(
        group,
        `${change.day} число: ${auditCalendarLabel(change.before)} → ${auditCalendarLabel(change.after)}`
      );
    }
    article.append(group);
  }

  const employeeChanges = Array.isArray(entry?.employee_changes) ? entry.employee_changes : [];
  for (const employee of employeeChanges) {
    const group = document.createElement("div");
    group.className = "timesheet-audit-group";
    const title = document.createElement("div");
    title.className = "timesheet-audit-group-title";
    title.textContent = employee?.name || "Сотрудник";
    group.append(title);

    for (const change of Array.isArray(employee?.days) ? employee.days : []) {
      const details = [];
      if (auditShiftLabel(change.before) !== auditShiftLabel(change.after)) {
        details.push(`${auditShiftLabel(change.before)} → ${auditShiftLabel(change.after)}`);
      }
      const beforeComment = String(change?.before?.comment || "").trim();
      const afterComment = String(change?.after?.comment || "").trim();
      if (beforeComment !== afterComment) {
        if (beforeComment && afterComment) {
          details.push(`комментарий «${auditCommentExcerpt(beforeComment)}» → «${auditCommentExcerpt(afterComment)}»`);
        } else if (afterComment) {
          details.push(`добавлен комментарий «${auditCommentExcerpt(afterComment)}»`);
        } else {
          details.push(`удалён комментарий «${auditCommentExcerpt(beforeComment)}»`);
        }
      }
      appendAuditChange(group, `${change.day} число: ${details.join("; ") || "данные изменены"}`);
    }
    article.append(group);
  }

  return article;
}

function renderAuditEntries(entries, query = "") {
  if (!auditLogList) return;
  auditLogList.replaceChildren();
  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "timesheet-audit-empty";
    empty.textContent = String(query).trim()
      ? "По вашему запросу ничего не найдено."
      : "В этом месяце изменений пока нет.";
    auditLogList.append(empty);
    return;
  }
  auditLogList.append(...entries.map(renderAuditEntry));
}

async function searchAuditLog() {
  const query = String(auditLogSearch?.value || "").trim();
  renderAuditEntries(filterAuditEntries(auditLogEntries, query), query);
  if (query.length < 2 || !managedDepartment?.key) return;

  const request = ++auditLogRequest;
  auditLogSearch?.setAttribute("aria-busy", "true");
  try {
    const entries = await ownerSearchDepartmentTimesheetAudit({
      departmentKey: managedDepartment.key,
      year,
      month,
      query,
      limit: 200,
    });
    if (request !== auditLogRequest || query !== String(auditLogSearch?.value || "").trim()) return;
    renderAuditEntries(entries, query);
  } catch (error) {
    if (request !== auditLogRequest) return;
    if (!/owner_search_department_timesheet_audit|schema cache|PGRST202/i.test(String(error?.message || ""))) {
      setError(error?.message || "Не удалось выполнить поиск по журналу.");
    }
  } finally {
    if (request === auditLogRequest) auditLogSearch?.removeAttribute("aria-busy");
  }
}

async function openAuditLog() {
  if (currentProfile?.role !== "owner" || !managedDepartment?.key) return;
  auditLogModal?.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  auditLogPeriod.textContent = `${monthNames[month]} ${year} • ${managedDepartment.name || managedDepartment.key}`;
  auditLogEntries = [];
  if (auditLogSearch) {
    auditLogSearch.value = "";
    auditLogSearch.disabled = true;
    auditLogSearch.removeAttribute("aria-busy");
  }
  auditLogList.replaceChildren();
  const loading = document.createElement("div");
  loading.className = "timesheet-audit-empty";
  loading.textContent = "Загружаю журнал…";
  auditLogList.append(loading);
  const request = ++auditLogRequest;

  try {
    const entries = await ownerListDepartmentTimesheetAudit({
      departmentKey: managedDepartment.key,
      year,
      month,
      limit: 50,
    });
    if (request !== auditLogRequest) return;
    auditLogEntries = entries;
    renderAuditEntries(entries);
    if (auditLogSearch) {
      auditLogSearch.disabled = false;
      auditLogSearch.focus();
    }
  } catch (error) {
    if (request !== auditLogRequest) return;
    const empty = document.createElement("div");
    empty.className = "timesheet-audit-empty";
    empty.textContent = /owner_list_department_timesheet_audit|schema cache|PGRST202/i.test(String(error?.message || ""))
      ? "В базе нужно запустить supabase-sql/043_department_timesheet_audit.sql."
      : error?.message || "Не удалось загрузить журнал.";
    auditLogList.replaceChildren(empty);
  }
}

function closeAuditLog() {
  auditLogRequest++;
  if (auditLogSearchTimer) clearTimeout(auditLogSearchTimer);
  auditLogSearchTimer = null;
  auditLogModal?.classList.add("hidden");
  document.body.style.overflow = "";
  auditLogBtn?.focus();
}

function syncTopTableScrollWidth() {
  if (!tableScrollable || !topTableScroll || !topTableScrollSpacer) return;

  const scrollWidth = tableScrollable.scrollWidth;
  topTableScrollSpacer.style.width = `${scrollWidth}px`;
  topTableScroll.classList.toggle("is-hidden", scrollWidth <= tableScrollable.clientWidth + 2);
  topTableScroll.scrollLeft = tableScrollable.scrollLeft;
}

window.addEventListener("alvisa:table-zoom", syncTopTableScrollWidth);

function syncTopScrollFromTable() {
  if (!topTableScroll || !tableScrollable || isSyncingHorizontalScroll) return;

  isSyncingHorizontalScroll = true;
  topTableScroll.scrollLeft = tableScrollable.scrollLeft;
  isSyncingHorizontalScroll = false;
}

function syncTableScrollFromTop() {
  if (!topTableScroll || !tableScrollable || isSyncingHorizontalScroll) return;

  isSyncingHorizontalScroll = true;
  tableScrollable.scrollLeft = topTableScroll.scrollLeft;
  syncHorizontalScrollState();
  isSyncingHorizontalScroll = false;
}

function requestHorizontalScrollStateSync() {
  if (horizontalScrollRaf) return;

  horizontalScrollRaf = requestAnimationFrame(() => {
    horizontalScrollRaf = 0;
    syncHorizontalScrollState();
    syncTopScrollFromTable();
  });
}

function scrollTableToColumn(dayIdx0) {
  const scrollContainer = mobileActiveState?.plantScope === "odyssey"
    ? tableScrollableOdyssey
    : tableScrollable;
  if (!scrollContainer) return;
  const cells = columnCells[dayIdx0];
  if (!cells || cells.length === 0) return;

  const firstCell = mobileActiveState?.dayInputs?.[dayIdx0]?.closest("td") || cells[0];
  const containerWidth = scrollContainer.clientWidth;
  const cellRect = firstCell.getBoundingClientRect();
  const viewportRect = scrollContainer.getBoundingClientRect();
  const cellLeft = cellRect.left - viewportRect.left + scrollContainer.scrollLeft - scrollContainer.clientLeft;
  const cellWidth = cellRect.width;
  const labelWidth = scrollContainer.querySelector(".label-cell")?.getBoundingClientRect().width || (isMobileNow() ? 56 : 190);
  const targetScrollLeft =
    cellLeft - labelWidth - (containerWidth - labelWidth) / 2 + cellWidth / 2;

  scrollContainer.scrollTo({
    left: Math.max(0, targetScrollLeft),
    behavior: "smooth",
  });

  if (scrollContainer === tableScrollable) requestHorizontalScrollStateSync();
}


function clearFocusColumn(dayIdx = focusedDayIndex) {
  if (!Number.isInteger(dayIdx) || dayIdx < 0 || dayIdx >= daysInMonth) return;
  const cells = columnCells[dayIdx] ?? [];
  for (const el of cells) {
    el.classList.remove("focus-col");
  }
  if (focusedDayIndex === dayIdx) focusedDayIndex = null;
}

function focusDayColumn(dayIdx0) {
  if (!Number.isInteger(dayIdx0) || dayIdx0 < 0 || dayIdx0 >= daysInMonth) return;
  if (focusedDayIndex === dayIdx0) return;

  clearFocusColumn();
  const cells = columnCells[dayIdx0] ?? [];
  for (const cell of cells) {
    cell.classList.add("focus-col");
  }
  focusedDayIndex = dayIdx0;
}

function updateMobileToolbar() {
  const idx = mobileSelectedIdx;
  if (idx < 0 || idx >= daysInMonth) return;

  const d = new Date(year, month, idx + 1);
  mDayLabel.textContent = `${idx + 1} · ${DOW_SHORT[d.getDay()]}`;
  mHolidayBtn?.classList.toggle("is-active", Boolean(sharedHoliday[idx]));
  mTransferredBtn?.classList.toggle("is-active", Boolean(sharedTransferredOff[idx]));
  mShortBtn?.classList.toggle("is-active", Boolean(sharedShortDay[idx]));
  const hasComment = Boolean(String(mobileActiveState?.shiftComments?.[idx] ?? "").trim());
  mCommentBtn?.classList.toggle("is-active", hasComment);
  if (mCommentBtn) mCommentBtn.textContent = hasComment ? "Есть комментарий" : "Комментарий";
}

function setMobileDay(dayIdx0, options = {}) {
  const shouldScroll = options.scroll !== false;

  if (dayIdx0 < 0) dayIdx0 = 0;
  if (dayIdx0 >= daysInMonth) dayIdx0 = daysInMonth - 1;

  mobileSelectedIdx = dayIdx0;
  focusDayColumn(dayIdx0);
  if (shouldScroll) scrollTableToColumn(dayIdx0);
  updateMobileToolbar();
}

function setMobileEmployee(activeState) {
  const previous = mobileActiveState;
  mobileActiveState = activeState ?? null;
  if (!mEmployeeName) return;
  mEmployeeName.textContent = activeState?.name || "—";

  if (previous !== mobileActiveState) previous?.labelCell?.classList.remove("is-mobile-active");
  mobileActiveState?.labelCell?.classList.add("is-mobile-active");
  updateMobileToolbar();
}

function setSaveStatus(text, tone = "neutral") {
  setUiStatus(saveStatus, text, tone, {
    baseClassName: "inline-flex items-center rounded-full px-4 py-1.5 text-xs ring-1",
    accent: "ring",
  });
}

function parseNumberValue(raw) {
  const s = String(raw ?? "").trim().replace(/\s+/g, "").replace(",", ".");
  if (!s) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function sumArr(arr) {
  return arr.reduce((acc, n) => acc + (Number.isFinite(n) ? n : 0), 0);
}

function sumRange(arr, startIdx, endIdxInclusive) {
  let total = 0;
  for (let i = startIdx; i <= endIdxInclusive; i++) {
    total += Number.isFinite(arr[i]) ? arr[i] : 0;
  }
  return total;
}

function fmtHours(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return "0";
  return value.toFixed(1).replace(/\.0$/, "");
}

function isWeekendByIndex(y, m, dayIndex0) {
  const d = new Date(y, m, dayIndex0 + 1).getDay();
  return d === 0 || d === 6;
}

function getBaseDayHoursForState(state) {
  if (normalizeWeeklyHours(state?.weeklyHours) !== null) {
    return getBaseDayHours(state?.gender, state?.branch, state?.weeklyHours);
  }

  const snapshot = normalizeNormSnapshot(state?.normSnapshot);
  if (snapshot) return snapshot.baseDayHours;
  return getBaseDayHours(state?.gender, state?.branch, state?.weeklyHours);
}

function createNormSnapshotForState(state) {
  const snapshot = normalizeNormSnapshot(state?.normSnapshot);
  const explicitWeeklyHours = normalizeWeeklyHours(state?.weeklyHours);
  const currentBaseDayHours = Number(
    getBaseDayHours(state?.gender, state?.branch, state?.weeklyHours).toFixed(2)
  );

  if (snapshot && explicitWeeklyHours === null) return snapshot;
  if (snapshot && Math.abs(snapshot.baseDayHours - currentBaseDayHours) < 0.001) return snapshot;

  const weeklyHours = explicitWeeklyHours ?? DEFAULT_WEEKLY_HOURS;
  return {
    weeklyHours,
    baseDayHours: currentBaseDayHours,
    gender: state?.gender ?? null,
    branch: state?.branch ?? null,
  };
}

function normHoursForDay(index, baseDayHours) {
  if (isWeekendByIndex(year, month, index)) return 0;
  if (sharedHoliday[index] || sharedTransferredOff[index]) return 0;
  return Math.max(0, baseDayHours - (sharedShortDay[index] ? SHORT_DAY_REDUCTION_HOURS : 0));
}

function parseIsoDateLocal(value) {
  const match = String(value ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const date = new Date(y, m, d);

  if (date.getFullYear() !== y || date.getMonth() !== m || date.getDate() !== d) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

function applyEmploymentDateDefaultsToState(state) {
  const employmentDate = parseIsoDateLocal(state?.employmentDate);
  if (!employmentDate) return;

  const baseDayHours = getBaseDayHoursForState(state);

  for (let i = 0; i < daysInMonth; i += 1) {
    const date = new Date(year, month, i + 1);
    date.setHours(0, 0, 0, 0);
    if (date >= employmentDate) continue;
    if (normHoursForDay(i, baseDayHours) <= 0) continue;
    if (normalizeLeaveTypeLegacy(state.leaveType[i])) continue;
    if ((Number(state.dayHours[i]) || 0) > 0 || (Number(state.nightHours[i]) || 0) > 0) continue;

    state.leaveType[i] = NOT_EMPLOYED_LEAVE_TYPE;
  }
}

function isDismissedLeaveType(leaveTypeValue) {
  return normalizeLeaveTypeLegacy(leaveTypeValue) === DISMISSED_LEAVE_TYPE;
}

function isNormAffectingLeaveType(leaveTypeValue) {
  const leave = normalizeLeaveTypeLegacy(leaveTypeValue);
  return Boolean(leave && leave !== DISMISSED_LEAVE_TYPE);
}

function findDismissalIndex(state) {
  if (state?.dismissedBeforeMonth) return -1;
  return state?.leaveType?.findIndex((leave) => isDismissedLeaveType(leave)) ?? -1;
}

function payloadHasDismissal(payload) {
  if (!payload || !Array.isArray(payload.leaveType)) return false;
  return payload.leaveType.some((leave) => isDismissedLeaveType(leave));
}

function applyDismissalsBeforeMonth(rows) {
  const dismissedUsers = new Set();

  for (const row of rows ?? []) {
    if (payloadHasDismissal(row?.payload)) dismissedUsers.add(String(row.user_id));
  }

  for (const state of teamStates) {
    state.dismissedBeforeMonth = dismissedUsers.has(String(state.userId));
  }
}

function parseHoursOrLeave(raw) {
  const leave = normalizeLeaveToken(raw);
  if (leave) return { kind: "leave", leave };

  const n = parseNumberValue(raw);
  if (!Number.isFinite(n)) return { kind: "invalid" };

  return { kind: "hours", hours: n };
}

function markDirty({ state = null, shared = false } = {}) {
  changeRevision += 1;
  if (state?.userId) dirtyUserRevisions.set(String(state.userId), changeRevision);
  if (shared) sharedMarksRevision = changeRevision;
  dirty = true;
  setSaveStatus("Есть несохранённые изменения", "neutral");
}

function revertToPrev(inputEl) {
  inputEl.value = inputEl.dataset.prev ?? "";
}

function buildMemberLabel(member) {
  return (
    String(member?.display_name ?? "").trim() ||
    String(member?.position ?? "").trim() ||
    `Сотрудник ${String(member?.user_id ?? "").slice(0, 8)}`
  );
}

function createState(member) {
  return {
    userId: member.user_id,
    name: buildMemberLabel(member),
    gender: member?.gender ?? null,
    branch: member?.branch ?? null,
    plantScope: member?.branch === ODYSSEY_BRANCH ? "odyssey" : "chateau",
    weeklyHours: member?.weekly_hours ?? null,
    normSnapshot: null,
    employmentDate: member?.employment_date ?? null,
    dismissedBeforeMonth: false,
    position: member?.position ?? "",
    tabNumber: member?.tab_number ?? "",
    sortOrder: member?.sort_order ?? null,
    updatedAt: null,
    basePayload: null,
    dayHours: new Array(daysInMonth).fill(0),
    nightHours: new Array(daysInMonth).fill(0),
    leaveType: new Array(daysInMonth).fill(null),
    shiftComments: new Array(daysInMonth).fill(""),
    dayInputs: [],
    nightInputs: [],
    summaryEl: null,
    labelCell: null,
    dayRowEl: null,
    nightRowEl: null,
  };
}

function setFromQueryOrNow() {
  const u = new URL(location.href);
  const hasYear = u.searchParams.has("year");
  const hasMonth = u.searchParams.has("month");
  const qYear = Number(u.searchParams.get("year"));
  const qMonth = Number(u.searchParams.get("month"));

  if (!hasYear && !hasMonth) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth();
  } else {
    if (Number.isInteger(qYear) && qYear >= 2000 && qYear <= 2100) year = qYear;
    if (Number.isInteger(qMonth) && qMonth >= 0 && qMonth <= 11) month = qMonth;
  }

  monthSelect.value = String(month);
}

function fillYearOptions() {
  const nowY = new Date().getFullYear();
  yearSelect.innerHTML = "";
  for (let y = nowY - 2; y <= nowY + 2; y++) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    yearSelect.appendChild(opt);
  }
  yearSelect.value = String(year);
}

function updateUrlForMonth() {
  const u = new URL(location.href);
  u.searchParams.set("year", String(year));
  u.searchParams.set("month", String(month));
  history.replaceState(null, "", u.toString());
}

function resetMonthArrays(members) {
  daysInMonth = new Date(year, month + 1, 0).getDate();
  sharedHoliday = new Array(daysInMonth).fill(false);
  sharedTransferredOff = new Array(daysInMonth).fill(false);
  sharedShortDay = new Array(daysInMonth).fill(false);
  productionCalendarVersion = null;
  headerCells = [];
  columnCells = Array.from({ length: daysInMonth }, () => []);
  focusedDayIndex = null;
  teamStates = (members ?? [])
    .map((member) => createState(member))
    .sort((left, right) => Number(left.plantScope === "odyssey") - Number(right.plantScope === "odyssey"));
}

function hasSharedMarks(payload) {
  return Boolean(
    payload &&
    Array.isArray(payload.isHoliday) &&
    payload.isHoliday.length === daysInMonth
  );
}

function hasDepartmentSharedMarks(payload) {
  if (!hasSharedMarks(payload)) return false;
  if (payload.sharedMarksSource !== "department") return false;
  return !payload.sharedMarksDepartmentKey || payload.sharedMarksDepartmentKey === managedDepartment?.key;
}

function getSharedMarkCode(payload, index) {
  if (payload.isHoliday?.[index]) return "holiday";
  if (payload.isTransferredOff?.[index]) return "transferred";
  if (payload.isShortDay?.[index]) return "short";
  return "none";
}

function chooseSharedMarkSet(payloadsByUserId) {
  const payloads = Array.from(payloadsByUserId.values())
    .filter(hasSharedMarks)
    .filter((payload) => payload.sharedMarksSource !== "personal");
  if (!payloads.length) return null;

  const departmentPayloads = payloads.filter(hasDepartmentSharedMarks);
  const sources = departmentPayloads.length ? departmentPayloads : payloads;
  const nextHoliday = new Array(daysInMonth).fill(false);
  const nextTransferred = new Array(daysInMonth).fill(false);
  const nextShort = new Array(daysInMonth).fill(false);

  for (let i = 0; i < daysInMonth; i++) {
    const counts = { none: 0, holiday: 0, transferred: 0, short: 0 };

    for (const payload of sources) {
      counts[getSharedMarkCode(payload, i)] += 1;
    }

    let best = "none";
    for (const code of ["holiday", "transferred", "short"]) {
      if (counts[code] > counts[best]) best = code;
    }

    nextHoliday[i] = best === "holiday";
    nextTransferred[i] = best === "transferred";
    nextShort[i] = best === "short";
  }

  return {
    isHoliday: nextHoliday,
    isTransferredOff: nextTransferred,
    isShortDay: nextShort,
  };
}

function applyLoadedPayloads(payloadsByUserId) {
  const sharedSource = chooseSharedMarkSet(payloadsByUserId);

  if (sharedSource?.isHoliday?.length === daysInMonth) {
    sharedHoliday = sharedSource.isHoliday.map(Boolean);
  }
  if (sharedSource?.isTransferredOff?.length === daysInMonth) {
    sharedTransferredOff = sharedSource.isTransferredOff.map(Boolean);
  }
  if (sharedSource?.isShortDay?.length === daysInMonth) {
    sharedShortDay = sharedSource.isShortDay.map(Boolean);
  }

  for (const state of teamStates) {
    const payload = payloadsByUserId.get(state.userId);

    if (payload?.dayHours?.length === daysInMonth) {
      state.dayHours = payload.dayHours.map((x) => sanitizeHourNumber(Number(x)));
    }
    if (payload?.nightHours?.length === daysInMonth) {
      state.nightHours = payload.nightHours.map((x) => sanitizeHourNumber(Number(x)));
    }
    if (payload?.leaveType?.length === daysInMonth) {
      state.leaveType = payload.leaveType.map((x) => normalizeLeaveTypeLegacy(x));
    }
    state.shiftComments = normalizeShiftComments(payload?.shiftComments, daysInMonth);
    state.normSnapshot = normalizeNormSnapshot(payload?.normSnapshot);

    applyEmploymentDateDefaultsToState(state);
  }
}

function makeInitials(name) {
  const parts = String(name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const raw = parts.length >= 2
    ? `${parts[0][0] || ""}${parts[1][0] || ""}`
    : String(name ?? "").slice(0, 2);

  return raw.toUpperCase() || "С";
}

function makeLabelCell(state) {
  const td = document.createElement("td");
  td.className = "label-cell member-draggable-cell";
  td.rowSpan = 2;
  td.title = departmentViewOnly
    ? state.name || "Сотрудник"
    : state.name
      ? `${state.name}. Перетащите, чтобы изменить порядок.`
      : "Сотрудник";
  td.draggable = !departmentViewOnly && !isMobileNow();
  td.dataset.userId = state.userId;

  const main = document.createElement("span");
  main.className = "label-main";
  const nameParts = String(state.name || "").trim().split(/\s+/);
  main.textContent = nameParts.length >= 3 ? nameParts.slice(0, 2).join(" ") : state.name;

  const overtimeBadge = document.createElement("span");
  overtimeBadge.className = "label-overtime-badge is-hidden";
  state.overtimeBadge = overtimeBadge;

  const titleRow = document.createElement("span");
  titleRow.className = "label-title-row";

  const dragHandle = document.createElement("span");
  dragHandle.className = "member-drag-handle";
  dragHandle.textContent = "⋮⋮";
  dragHandle.setAttribute("aria-hidden", "true");
  dragHandle.classList.toggle("hidden", departmentViewOnly);

  titleRow.append(dragHandle, main);

  if (!departmentViewOnly && String(state.userId) !== String(currentUserId)) {
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "member-remove-button";
    removeButton.textContent = "×";
    removeButton.title = `Убрать ${state.name} из отдела`;
    removeButton.setAttribute("aria-label", removeButton.title);
    for (const eventName of ["pointerdown", "mousedown", "dragstart"]) {
      removeButton.addEventListener(eventName, (event) => event.stopPropagation());
    }
    removeButton.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await removeDepartmentMember(state, removeButton);
    });
    td.append(removeButton);
  }

  const patronymic = document.createElement("span");
  patronymic.className = "label-patronymic";
  patronymic.textContent = nameParts.length >= 3 ? nameParts.slice(2).join(" ") : "";

  const avatar = document.createElement("span");
  avatar.className = "label-avatar";
  avatar.textContent = makeInitials(state.name);

  td.addEventListener("click", () => {
    if (isMobileNow()) setMobileEmployee(state);
  });

  td.append(avatar, titleRow);
  if (patronymic.textContent) td.append(patronymic);
  if (state.position) {
    const position = document.createElement("span");
    position.className = "label-patronymic label-position";
    position.textContent = POSITION_OPTIONS.find(([value]) => value === state.position)?.[1] || state.position;
    position.title = position.textContent;
    td.append(position);
  }
  td.append(overtimeBadge);
  return td;
}

async function removeDepartmentMember(state, button) {
  if (!state?.userId || !managedDepartment?.key || departmentViewOnly) return;
  if (dirty) {
    setError("Сначала сохраните изменения табеля, затем уберите сотрудника из отдела.");
    return;
  }

  const confirmed = await confirmDialog({
    title: "Убрать сотрудника из отдела?",
    message: `${state.name} исчезнет из общего табеля. Аккаунт и сохраненные табели останутся в системе.`,
    confirmText: "Убрать из отдела",
    cancelText: "Отмена",
    tone: "danger",
  });
  if (!confirmed) return;

  button.disabled = true;
  setSaveStatus("Убираю сотрудника…", "busy");
  setError(null);
  try {
    await removeManagedDepartmentMember(managedDepartment.key, state.userId);
    await loadCurrentMonth(year, month);
    setSaveStatus("Сотрудник убран из отдела", "ok");
  } catch (error) {
    const message = String(error?.message || "");
    if (message.includes("CANNOT_REMOVE_SELF")) {
      setError("Нельзя убрать из отдела самого себя.");
    } else if (message.includes("PROTECTED_MEMBER")) {
      setError("Сначала снимите с сотрудника права редактора отдела.");
    } else if (message.includes("MEMBER_NOT_FOUND")) {
      setError("Сотрудник уже не состоит в этом отделе. Обновите табель.");
    } else if (message.includes("ACCESS_DENIED")) {
      setError("Недостаточно прав для удаления сотрудника из отдела.");
    } else if (/remove_managed_department_member|schema cache|PGRST202/i.test(message)) {
      setError("В базе нужно запустить supabase-sql/042_department_member_management.sql.");
    } else {
      setError(message || "Не удалось убрать сотрудника из отдела.");
    }
  } finally {
    button.disabled = false;
  }
}

function setSharedDayMarkByCycle(dayIndex, clickCount) {
  if (clickCount === 1) return setSharedDayMark(dayIndex, "holiday");
  if (clickCount === 2) return setSharedDayMark(dayIndex, "transferred");
  return setSharedDayMark(dayIndex, "short");
}

function setSharedDayMark(dayIndex, type) {
  const nextHoliday = type === "holiday";
  const nextTransferred = type === "transferred";
  const nextShort = type === "short";
  const changed =
    sharedHoliday[dayIndex] !== nextHoliday ||
    sharedTransferredOff[dayIndex] !== nextTransferred ||
    sharedShortDay[dayIndex] !== nextShort;

  sharedHoliday[dayIndex] = nextHoliday;
  sharedTransferredOff[dayIndex] = nextTransferred;
  sharedShortDay[dayIndex] = nextShort;

  return changed;
}

function clearSharedDayMark(dayIndex) {
  const changed =
    Boolean(sharedHoliday[dayIndex]) ||
    Boolean(sharedTransferredOff[dayIndex]) ||
    Boolean(sharedShortDay[dayIndex]);

  sharedHoliday[dayIndex] = false;
  sharedTransferredOff[dayIndex] = false;
  sharedShortDay[dayIndex] = false;

  return changed;
}

function createHeaderCell(dayIndex) {
  const th = document.createElement("th");
  th.dataset.dayIndex = String(dayIndex);
  th.tabIndex = 0;

  const dayNumber = dayIndex + 1;
  const weekday = new Date(year, month, dayNumber).getDay();
  const weekend = isWeekendByIndex(year, month, dayIndex);

  const numEl = document.createElement("span");
  numEl.textContent = String(dayNumber);

  const dowEl = document.createElement("span");
  dowEl.className = "th-dow";
  dowEl.textContent = DOW_SHORT[weekday];
  if (weekend) dowEl.style.color = "rgba(252, 165, 165, 0.8)";

  th.append(numEl, dowEl);

  if (departmentViewOnly) {
    th.tabIndex = -1;
    th.style.cursor = "default";
    return th;
  }

  th.style.cursor = "pointer";
  th.title = "1 клик — праздник. 2 клика — перенесённый выходной. 3 клика — сокращённый день. ПКМ — очистить.";

  let clickCount = 0;
  let clickTimer = null;

  const markByPointerCount = () => {
    clickCount += 1;
    if (clickTimer) clearTimeout(clickTimer);

    clickTimer = setTimeout(() => {
      const changed = setSharedDayMarkByCycle(dayIndex, clickCount >= 3 ? 3 : clickCount);
      clickCount = 0;
      clickTimer = null;

      updateDayMarkClasses(dayIndex);
      renderSharedSummary();
      recalcAllPeople();
      if (changed) scheduleSave({ shared: true });
      updateMobileToolbar();
    }, 320);
  };

  th.addEventListener("pointerup", (e) => {
    if (e.pointerType === "touch") {
      setMobileDay(dayIndex);
      return;
    }

    if (e.button !== 0) return;

    setMobileDay(dayIndex, { scroll: false });
    markByPointerCount();
  });

  th.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    setMobileDay(dayIndex, { scroll: false });
    markByPointerCount();
  });

  th.addEventListener("contextmenu", (e) => {
    e.preventDefault();

    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    clickCount = 0;

    if (isMobileNow()) setMobileDay(dayIndex);

    const changed = clearSharedDayMark(dayIndex);
    updateDayMarkClasses(dayIndex);
    renderSharedSummary();
    recalcAllPeople();
    if (changed) scheduleSave({ shared: true });
    updateMobileToolbar();
  });

  return th;
}

function currentPayloadForState(state) {
  return {
    v: 5,
    year,
    month,
    sharedMarksSource: "department",
    sharedMarksDepartmentKey: managedDepartment?.key ?? null,
    isHoliday: [...sharedHoliday],
    isTransferredOff: [...sharedTransferredOff],
    isShortDay: [...sharedShortDay],
    productionCalendarVersion,
    dayHours: [...state.dayHours],
    nightHours: [...state.nightHours],
    leaveType: [...state.leaveType],
    shiftComments: [...state.shiftComments],
    normSnapshot: createNormSnapshotForState(state),
  };
}

function currentSaveItems({ changedOnly = false } = {}) {
  const states = changedOnly && !sharedMarksRevision
    ? teamStates.filter((state) => dirtyUserRevisions.has(String(state.userId)))
    : teamStates;

  return states.map((state) => ({
    user_id: state.userId,
    name: state.name,
    year,
    month,
    payload: currentPayloadForState(state),
    expected_updated_at: state.updatedAt,
    base_payload: state.basePayload,
  }));
}

function applySavedVersions(rows) {
  const versions = new Map(
    (rows ?? []).map((row) => [String(row.user_id), row.updated_at ?? null])
  );
  for (const state of teamStates) {
    if (versions.has(String(state.userId))) {
      state.updatedAt = versions.get(String(state.userId));
    }
  }
}

function currentSignature() {
  return JSON.stringify(currentSaveItems());
}

function notificationSnapshotForState(state) {
  return {
    isHoliday: sharedHoliday.map(Boolean),
    isTransferredOff: sharedTransferredOff.map(Boolean),
    isShortDay: sharedShortDay.map(Boolean),
    dayHours: state.dayHours.map((value) => sanitizeHourNumber(Number(value))),
    nightHours: state.nightHours.map((value) => sanitizeHourNumber(Number(value))),
    leaveType: state.leaveType.map((value) => normalizeLeaveTypeLegacy(value)),
    shiftComments: normalizeShiftComments(state.shiftComments, daysInMonth),
  };
}

function resetNotificationBaseline() {
  notificationBaselineByUserId = new Map(
    teamStates.map((state) => [state.userId, notificationSnapshotForState(state)])
  );
}

function updateNotificationBaseline(userIds, snapshots) {
  const ids = new Set((Array.isArray(userIds) ? userIds : []).map(String));

  for (const state of teamStates) {
    if (!ids.has(String(state.userId))) continue;
    notificationBaselineByUserId.set(state.userId, snapshots.get(state.userId));
  }
}

function notificationCellLabel(snapshot, index) {
  const leaveCode = leaveTypeToCode(snapshot?.leaveType?.[index], "ОТ");
  if (leaveCode) return `Код ${leaveCode}`;

  const day = sanitizeHourNumber(Number(snapshot?.dayHours?.[index]));
  const night = sanitizeHourNumber(Number(snapshot?.nightHours?.[index]));
  if (day > 0 && night > 0) return `Ночь ${fmtHours(day)}/${fmtHours(night)}`;
  if (day > 0) return `День ${fmtHours(day)} ч`;
  if (night > 0) return `Ночь ${fmtHours(night)} ч`;
  return "Выходной";
}

function notificationDayMarkLabel(snapshot, index) {
  if (snapshot?.isHoliday?.[index]) return "Праздничный день";
  if (snapshot?.isTransferredOff?.[index]) return "Перенесённый выходной";
  if (snapshot?.isShortDay?.[index]) return "Сокращённый день";
  return "Обычный день";
}

function notificationNumberChanged(previous, current) {
  return Math.abs(Number(previous || 0) - Number(current || 0)) > 1e-9;
}

function collectPersonalTimesheetChanges() {
  const result = [];

  for (const state of teamStates) {
    const previous = notificationBaselineByUserId.get(state.userId);
    if (!previous) continue;

    const current = notificationSnapshotForState(state);
    const dayChanges = [];

    for (let index = 0; index < daysInMonth; index += 1) {
      const cellChanged =
        notificationNumberChanged(previous.dayHours?.[index], current.dayHours?.[index]) ||
        notificationNumberChanged(previous.nightHours?.[index], current.nightHours?.[index]) ||
        normalizeLeaveTypeLegacy(previous.leaveType?.[index]) !==
          normalizeLeaveTypeLegacy(current.leaveType?.[index]);
      const commentChanged =
        String(previous.shiftComments?.[index] ?? "") !== String(current.shiftComments?.[index] ?? "");

      const markChanged =
        Boolean(previous.isHoliday?.[index]) !== Boolean(current.isHoliday?.[index]) ||
        Boolean(previous.isTransferredOff?.[index]) !== Boolean(current.isTransferredOff?.[index]) ||
        Boolean(previous.isShortDay?.[index]) !== Boolean(current.isShortDay?.[index]);

      if (!cellChanged && !markChanged && !commentChanged) continue;

      const details = [];
      if (cellChanged) details.push(notificationCellLabel(current, index));
      if (markChanged) details.push(notificationDayMarkLabel(current, index));
      if (commentChanged) {
        const hadComment = Boolean(String(previous.shiftComments?.[index] ?? "").trim());
        const hasComment = Boolean(String(current.shiftComments?.[index] ?? "").trim());
        details.push(hasComment ? (hadComment ? "Комментарий обновлён" : "Комментарий добавлен") : "Комментарий удалён");
      }

      dayChanges.push(`${index + 1}: ${details.join(", ")}`);
    }

    if (!dayChanges.length) continue;

    const visibleChanges = dayChanges.slice(0, 3);
    const hiddenCount = dayChanges.length - visibleChanges.length;
    const summary = `${visibleChanges.join("; ")}${
      hiddenCount > 0 ? `; ещё изменений: ${hiddenCount}` : ""
    }.`;

    result.push({
      userId: state.userId,
      summary,
    });
  }

  return result;
}

function lockNightCell(state, i) {
  const el = state.nightInputs[i];
  if (!el) return;
  el.value = "";
  el.dataset.prev = "";
  el.disabled = true;
  el.classList.add("opacity-50", "cursor-not-allowed");
  el.title = "Недоступно для заполнения";
}

function unlockNightCell(state, i) {
  const el = state.nightInputs[i];
  if (!el) return;
  el.disabled = false;
  el.classList.remove("opacity-50", "cursor-not-allowed");
  el.title = "";
}

function lockDayCell(state, i) {
  const el = state.dayInputs[i];
  if (!el) return;
  el.disabled = true;
  el.classList.add("opacity-50", "cursor-not-allowed");
  el.title = "Сотрудник уволен, дальнейшее заполнение заблокировано";
}

function unlockDayCell(state, i) {
  const el = state.dayInputs[i];
  if (!el) return;
  el.disabled = false;
  el.classList.remove("opacity-50", "cursor-not-allowed");
  el.title = "";
}

function clearDismissalTailForState(state, startIndex) {
  for (let i = startIndex; i < daysInMonth; i += 1) {
    if (!isDismissedLeaveType(state.leaveType[i])) continue;
    state.leaveType[i] = null;
    state.dayHours[i] = 0;
    state.nightHours[i] = 0;
    if (state.dayInputs[i]) {
      state.dayInputs[i].value = "";
      state.dayInputs[i].dataset.prev = "";
    }
    if (state.nightInputs[i]) {
      state.nightInputs[i].value = "";
      state.nightInputs[i].dataset.prev = "";
    }
  }
}

function applyDismissalLockToState(state, { clearFuture = true } = {}) {
  const dismissalIndex = findDismissalIndex(state);
  const hasDismissal = state.dismissedBeforeMonth || dismissalIndex >= 0;

  for (let i = 0; i < daysInMonth; i += 1) {
    const isAfterDismissal = state.dismissedBeforeMonth || (dismissalIndex >= 0 && i > dismissalIndex);

    if (isAfterDismissal) {
      if (clearFuture) {
        state.dayHours[i] = 0;
        state.nightHours[i] = 0;
        state.leaveType[i] = DISMISSED_LEAVE_TYPE;
        if (state.dayInputs[i]) {
          state.dayInputs[i].value = "УВ";
          state.dayInputs[i].dataset.prev = "УВ";
        }
        if (state.nightInputs[i]) {
          state.nightInputs[i].value = "";
          state.nightInputs[i].dataset.prev = "";
        }
      }
      lockDayCell(state, i);
      lockNightCell(state, i);
      continue;
    }

    unlockDayCell(state, i);

    if (normalizeLeaveTypeLegacy(state.leaveType[i])) lockNightCell(state, i);
    else unlockNightCell(state, i);
  }

  state.labelCell?.classList.toggle("is-dismissed", hasDismissal);
}

function clampDayTotalOrRevert({ state, index, nextDay, nextNight, onRevert }) {
  const d = sanitizeHourNumber(nextDay);
  const n = sanitizeHourNumber(nextNight);

  if (d > MAX_HOURS_PER_DAY || n > MAX_HOURS_PER_DAY || d + n > MAX_HOURS_PER_DAY) {
    setError(`В сутки нельзя больше ${MAX_HOURS_PER_DAY} ч. Проверьте ${state.name}, день ${index + 1}.`);
    onRevert?.();
    return false;
  }
  return true;
}

function getMatrixViewportBounds() {
  let top = 12;
  let bottom = window.innerHeight - 20;

  for (const selector of [".app-top-header", "#mobileBar", "#topTableScroll"]) {
    const el = document.querySelector(selector);
    if (!(el instanceof HTMLElement)) continue;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;

    const rect = el.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) continue;

    top = Math.max(top, rect.bottom + 12);
  }

  return { top, bottom };
}

function scrollElementIntoContainerView(el, container) {
  if (!(el instanceof HTMLElement) || !(container instanceof HTMLElement)) return;
  if (container.scrollHeight <= container.clientHeight + 2) return;

  const rect = el.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  const topEdge = containerRect.top + 12;
  const bottomEdge = containerRect.bottom - 12;

  if (rect.top < topEdge) {
    container.scrollTop += rect.top - topEdge;
  } else if (rect.bottom > bottomEdge) {
    container.scrollTop += rect.bottom - bottomEdge;
  }
}

function scrollWindowToMatrixCell(el) {
  if (!(el instanceof HTMLElement)) return;

  const rect = el.getBoundingClientRect();
  const bounds = getMatrixViewportBounds();

  if (rect.top < bounds.top) {
    window.scrollBy({ top: rect.top - bounds.top, left: 0, behavior: "auto" });
  } else if (rect.bottom > bounds.bottom) {
    window.scrollBy({ top: rect.bottom - bounds.bottom, left: 0, behavior: "auto" });
  }
}

function scrollMatrixCellHorizontal(el) {
  if (!(el instanceof HTMLElement) || !tableScrollable) return;

  const rect = el.getBoundingClientRect();
  const containerRect = tableScrollable.getBoundingClientRect();
  const leftEdge = containerRect.left + (isMobileNow() ? 58 : 200);
  const rightEdge = containerRect.right - 14;

  if (rect.left < leftEdge) {
    tableScrollable.scrollLeft += rect.left - leftEdge;
  } else if (rect.right > rightEdge) {
    tableScrollable.scrollLeft += rect.right - rightEdge;
  }

  requestHorizontalScrollStateSync();
}

function focusInputWithoutAutoScroll(el) {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function ensureMatrixCellVisible(el) {
  if (!(el instanceof HTMLElement)) return;

  scrollElementIntoContainerView(el, tableScrollable);
  scrollWindowToMatrixCell(el);
  scrollMatrixCellHorizontal(el);
}

function focusCell(state, rowType, idx) {
  const arr = rowType === "day" ? state.dayInputs : state.nightInputs;
  const el = arr[idx];
  if (!el || el.disabled) return false;
  focusInputWithoutAutoScroll(el);
  ensureMatrixCellVisible(el);
  if (typeof el.select === "function") el.select();
  return true;
}

function focusHorizontal(state, rowType, startIdx, step) {
  let i = startIdx;
  while (i >= 0 && i < daysInMonth) {
    if (focusCell(state, rowType, i)) return;
    i += step;
  }
}

function matrixRowIndex(memberIndex, rowType) {
  return memberIndex * 2 + (rowType === "night" ? 1 : 0);
}

function getMatrixRowContext(rowIndex) {
  if (!Number.isInteger(rowIndex) || rowIndex < 0) return null;

  const memberIndex = Math.floor(rowIndex / 2);
  const state = teamStates[memberIndex];
  if (!state) return null;

  return {
    state,
    memberIndex,
    rowType: rowIndex % 2 === 0 ? "day" : "night",
  };
}

function focusVertical(ctx, step) {
  const maxRows = teamStates.length * 2;
  let rowIndex = matrixRowIndex(ctx.memberIndex, ctx.rowType) + step;

  while (rowIndex >= 0 && rowIndex < maxRows) {
    const target = getMatrixRowContext(rowIndex);
    if (target && focusCell(target.state, target.rowType, ctx.index)) return;
    rowIndex += step;
  }
}

function setupMatrixInput(inputEl, memberIndex, rowType, index) {
  inputEl.dataset.memberIndex = String(memberIndex);
  inputEl.dataset.row = rowType;
  inputEl.dataset.idx = String(index);
}

function getMatrixInput(target) {
  if (!(target instanceof HTMLInputElement)) return null;
  if (!target.classList.contains("input-hour")) return null;
  return target;
}

function getInputContext(inputEl) {
  const memberIndex = Number(inputEl.dataset.memberIndex);
  const index = Number(inputEl.dataset.idx);
  const rowType = inputEl.dataset.row;
  const state = teamStates[memberIndex];

  if (!state || !Number.isInteger(index) || index < 0 || index >= daysInMonth) {
    return null;
  }
  if (rowType !== "day" && rowType !== "night") return null;

  return { state, memberIndex, rowType, index };
}

function getMatrixSelectionCell(target) {
  if (!(target instanceof Element)) return null;
  const input = getMatrixInput(target)
    || target.closest("td.shift-comment-cell")?.querySelector("input.input-hour");
  const ctx = input ? getInputContext(input) : null;
  if (!input || !ctx) return null;

  return {
    ...ctx,
    input,
    cell: input.closest("td.shift-comment-cell"),
    rowIndex: matrixRowIndex(ctx.memberIndex, ctx.rowType),
    columnIndex: ctx.index,
  };
}

let matrixSelectedInputs = new Map();
const selectedHoursFormatter = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

function clearMatrixSelection() {
  for (const candidate of matrixSelectedInputs.values()) candidate.cell?.classList.remove("matrix-cell-selected");
  matrixSelectedInputs.clear();
  matrixSelectionWasDragged = false;
  updateMatrixSelectionSummary();
}

function renderMatrixSelection(anchor, current) {
  const bounds = getMatrixSelectionBounds(anchor, current);
  if (!bounds) return;

  const next = new Map();
  for (let row = bounds.minRow; row <= bounds.maxRow; row++) {
    const ctx = getMatrixRowContext(row);
    if (!ctx) continue;
    const inputs = ctx.rowType === "day" ? ctx.state.dayInputs : ctx.state.nightInputs;
    for (let column = bounds.minColumn; column <= bounds.maxColumn; column++) {
      const input = inputs[column];
      if (!input || input.disabled) continue;
      const candidate = matrixSelectedInputs.get(input) || getMatrixSelectionCell(input);
      if (candidate) next.set(input, candidate);
    }
  }
  for (const [input, candidate] of matrixSelectedInputs) {
    if (!next.has(input)) candidate.cell?.classList.remove("matrix-cell-selected");
  }
  for (const [input, candidate] of next) {
    if (!matrixSelectedInputs.has(input)) candidate.cell?.classList.add("matrix-cell-selected");
  }
  matrixSelectedInputs = next;
  updateMatrixSelectionSummary();
}

function updateMatrixSelectionSummary() {
  const badge = document.getElementById("matrixSelectionSummary");
  if (!badge) return;
  const cells = selectedMatrixCells();
  badge.hidden = cells.length === 0;
  badge.textContent = cells.length
    ? `Выделено: ${selectedHoursFormatter.format(sumMatrixSelectionHours(cells))} ч`
    : "";
}

function startMatrixSelection(event) {
  if (departmentViewOnly || isMobileNow() || event.pointerType !== "mouse" || event.button !== 0) return;

  const anchor = getMatrixSelectionCell(event.target);
  if (!anchor || anchor.input.disabled) return;

  clearMatrixSelection();
  matrixSelectionDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    anchor,
    hasMoved: false,
  };
  renderMatrixSelection(anchor, anchor);
}

function moveMatrixSelection(event) {
  const drag = matrixSelectionDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;

  if (!drag.hasMoved) {
    const dx = Math.abs(event.clientX - drag.startX);
    const dy = Math.abs(event.clientY - drag.startY);
    if (dx < TABLE_DRAG_THRESHOLD_PX && dy < TABLE_DRAG_THRESHOLD_PX) return;
    drag.hasMoved = true;
    matrixSelectionWasDragged = true;
    document.body.classList.add("is-selecting-matrix-cells");
    window.getSelection?.()?.removeAllRanges?.();
  }

  const pointedElement = document.elementFromPoint(event.clientX, event.clientY);
  const current = getMatrixSelectionCell(pointedElement);
  if (!current) return;

  renderMatrixSelection(drag.anchor, current);
  event.preventDefault();
}

function endMatrixSelection(event) {
  if (!matrixSelectionDrag) return;
  if (event?.pointerId !== undefined && matrixSelectionDrag.pointerId !== event.pointerId) return;
  matrixSelectionDrag = null;
  document.body.classList.remove("is-selecting-matrix-cells");
}

function selectedMatrixCells() {
  return [...matrixSelectedInputs.values()].filter((cell) => cell.input.isConnected && !cell.input.disabled);
}

function clearSelectedMatrixCells() {
  const selected = selectedMatrixCells();
  if (departmentViewOnly || !selected.length) return;

  const changedStates = new Set();

  for (const cell of selected) {
    const { state, rowType, index } = cell;

    if (rowType === "night") {
      if (state.leaveType[index] || !state.nightHours[index]) continue;
      state.nightHours[index] = 0;
      changedStates.add(state);
      continue;
    }

    if (findDismissalIndex(state) === index) {
      clearDismissalTailForState(state, index);
      changedStates.add(state);
      continue;
    }

    if (!state.dayHours[index] && !state.leaveType[index]) continue;
    state.dayHours[index] = 0;
    if (state.leaveType[index]) {
      state.leaveType[index] = null;
      state.nightHours[index] = 0;
    }
    changedStates.add(state);
  }

  if (!changedStates.size) return;

  for (const state of changedStates) applyDismissalLockToState(state, { clearFuture: true });
  applyStateToDom();
  for (const state of changedStates) scheduleSave({ state });
}

async function clearEntireMonth() {
  if (departmentViewOnly || !monthDataLoaded) return;
  const confirmed = await confirmDialog({
    title: "Очистить весь месяц?",
    message: `Будут удалены смены, коды отсутствия и комментарии всех сотрудников за ${monthNames[month].toLowerCase()} ${year}. Праздники, переносы и сокращённые дни останутся.`,
    confirmText: "Очистить месяц",
    cancelText: "Отмена",
    tone: "danger",
  });
  if (!confirmed) return;

  const changedStates = new Set();
  for (const state of teamStates) {
    for (let index = 0; index < daysInMonth; index++) {
      if (state.dayInputs[index]?.disabled) continue;
      const hasValue = Boolean(state.dayHours[index] || state.nightHours[index] ||
        state.leaveType[index] || String(state.shiftComments[index] || "").trim());
      if (!hasValue) continue;
      state.dayHours[index] = 0;
      state.nightHours[index] = 0;
      state.leaveType[index] = null;
      state.shiftComments[index] = "";
      changedStates.add(state);
    }
  }
  if (!changedStates.size) {
    setSaveStatus("Месяц уже пуст", "ok");
    return;
  }
  applyStateToDom();
  for (const state of changedStates) scheduleSave({ state });
  setSaveStatus(
    isTimesheetAutosaveDisabled()
      ? "Месяц очищен — сохраните изменения вручную"
      : "Месяц очищен, сохраняю…",
    "busy"
  );
}

function handleMatrixSelectionKeyDown(event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;

  if (event.key === "Escape" && selectedMatrixCells().length) {
    clearMatrixSelection();
    return;
  }
  if (event.key !== "Delete" && event.key !== "Backspace") return;

  const selected = selectedMatrixCells();
  const activeInput = getMatrixInput(document.activeElement);
  if (selected.length < 2 && !matrixSelectionWasDragged && activeInput) return;
  if (!selected.length) return;

  event.preventDefault();
  event.stopPropagation();
  clearSelectedMatrixCells();
}

function clearMatrixSelectionOutside(event) {
  if (!matrixSelectionDrag && event.target instanceof Element && !event.target.closest("#matrixBody, #matrixBodyOdyssey")) {
    clearMatrixSelection();
  }
}

function handleMatrixFocusIn(e) {
  const inputEl = getMatrixInput(e.target);
  if (!inputEl) return;

  const ctx = getInputContext(inputEl);
  if (!ctx) return;

  inputEl.dataset.prev = inputEl.value ?? "";

  if (isMobileNow()) {
    mobileSelectedIdx = ctx.index;
    setMobileEmployee(ctx.state);
    requestMobileFocusSync();
  }
}

let mobileFocusRaf = 0;
function requestMobileFocusSync() {
  if (mobileFocusRaf) return;
  mobileFocusRaf = requestAnimationFrame(() => {
    mobileFocusRaf = 0;
    if (!isMobileNow()) return;
    scrollTableToColumn(mobileSelectedIdx);
    focusDayColumn(mobileSelectedIdx);
  });
}

function handleMatrixFocusOut(e) {
  if (departmentViewOnly) return;
  const inputEl = getMatrixInput(e.target);
  if (!inputEl) return;

  const ctx = getInputContext(inputEl);
  if (!ctx) return;

  const s = String(inputEl.value ?? "").trim();

  if (ctx.rowType === "day") {
    if (s === "0" || s === "0.0" || s === "0,0") {
      inputEl.value = "";
      ctx.state.dayHours[ctx.index] = 0;
      onPersonDataChanged(ctx.state);
      return;
    }

    if (s.toUpperCase() === "О") {
      inputEl.value = "ОТ";
      inputEl.dataset.prev = "ОТ";
    }
    return;
  }

  if (s === "0" || s === "0.0" || s === "0,0") {
    inputEl.value = "";
    ctx.state.nightHours[ctx.index] = 0;
    onPersonDataChanged(ctx.state);
  }
}

function handleMatrixKeyDown(e) {
  const inputEl = getMatrixInput(e.target);
  if (!inputEl) return;
  if (!shouldNavigateGrid(e, inputEl)) return;

  const key = e.key;

  const ctx = getInputContext(inputEl);
  if (!ctx) return;

  e.preventDefault();

  if (key === "ArrowLeft") focusHorizontal(ctx.state, ctx.rowType, ctx.index - 1, -1);
  else if (key === "ArrowRight") focusHorizontal(ctx.state, ctx.rowType, ctx.index + 1, 1);
  else if (key === "ArrowUp") focusVertical(ctx, -1);
  else focusVertical(ctx, 1);
}

function onPersonDataChanged(state) {
  setError(null);
  recalcPerson(state);
  scheduleSave({ state });
}

function handleDayInput(input, state, i) {
  const weekend = isWeekendByIndex(year, month, i);

  const sanitized = sanitizeDayCellValue(input.value);
  if (sanitized !== input.value) input.value = sanitized;

  const raw = input.value;
  const hadDismissalAtCell = isDismissedLeaveType(state.leaveType[i]);

  if (!raw.trim()) {
    if (hadDismissalAtCell) {
      clearDismissalTailForState(state, i);
      applyDismissalLockToState(state, { clearFuture: false });
    }
    if (state.leaveType[i]) {
      state.leaveType[i] = null;
      unlockNightCell(state, i);
      applyDismissalLockToState(state, { clearFuture: false });
    }
    state.dayHours[i] = 0;
    input.dataset.prev = "";
    onPersonDataChanged(state);
    return;
  }

  const parsed = parseHoursOrLeave(raw);

  if (parsed.kind === "leave") {
    if (weekend && parsed.leave !== "vac_paid" && parsed.leave !== DISMISSED_LEAVE_TYPE) {
      setError("На выходные можно ставить только ОТ как календарную отметку отпуска.");
      revertToPrev(input);
      return;
    }

    if (hadDismissalAtCell && parsed.leave !== DISMISSED_LEAVE_TYPE) {
      clearDismissalTailForState(state, i);
    }
    state.leaveType[i] = parsed.leave;
    input.value = sanitizeLeaveDisplayValue(raw, parsed.leave);
    state.dayHours[i] = 0;
    state.nightHours[i] = 0;
    lockNightCell(state, i);
    input.dataset.prev = input.value;
    applyDismissalLockToState(state, { clearFuture: true });
    onPersonDataChanged(state);
    return;
  }

  if (parsed.kind === "hours") {
    if (hadDismissalAtCell) {
      clearDismissalTailForState(state, i);
      applyDismissalLockToState(state, { clearFuture: false });
    }
    if (state.leaveType[i]) {
      state.leaveType[i] = null;
      unlockNightCell(state, i);
      applyDismissalLockToState(state, { clearFuture: false });
    }

    const nextDay = sanitizeHourNumber(parsed.hours);
    const nextNight = sanitizeHourNumber(state.nightHours[i] || 0);
    const ok = clampDayTotalOrRevert({
      state,
      index: i,
      nextDay,
      nextNight,
      onRevert: () => revertToPrev(input),
    });
    if (!ok) return;

    state.dayHours[i] = nextDay;
    input.dataset.prev = input.value;
    onPersonDataChanged(state);
    return;
  }

  setError(`Некорректное значение у ${state.name}, день ${i + 1}. Допустимы числа или коды: ОТ, ОД, ОЗ, У, УД, Б, НТ, УВ.`);
}

function handleNightInput(input, state, i) {
  if (state.leaveType[i]) return;

  const sanitized = sanitizeNumericValue(input.value);
  if (sanitized !== input.value) input.value = sanitized;

  const raw = input.value;
  if (!raw.trim()) {
    state.nightHours[i] = 0;
    input.dataset.prev = "";
    onPersonDataChanged(state);
    return;
  }

  const n = parseNumberValue(raw);
  if (!Number.isFinite(n)) {
    setError(`Ночные часы у ${state.name}, день ${i + 1}: введите число или оставьте пусто.`);
    return;
  }

  const nextNight = sanitizeHourNumber(n);
  const nextDay = sanitizeHourNumber(state.dayHours[i] || 0);
  const ok = clampDayTotalOrRevert({
    state,
    index: i,
    nextDay,
    nextNight,
    onRevert: () => revertToPrev(input),
  });
  if (!ok) return;

  state.nightHours[i] = nextNight;
  input.dataset.prev = input.value;
  onPersonDataChanged(state);
}

function handleMatrixInput(e) {
  if (departmentViewOnly) return;
  const input = getMatrixInput(e.target);
  if (!input) return;
  if (rejectUnexpectedTimesheetAutofill(input)) return;

  const ctx = getInputContext(input);
  if (!ctx) return;

  if (ctx.rowType === "day") handleDayInput(input, ctx.state, ctx.index);
  else handleNightInput(input, ctx.state, ctx.index);
}

function isTableDragIgnoredTarget(target) {
  if (!(target instanceof Element)) return true;
  return Boolean(target.closest("thead, input, textarea, select, button, a, label, .member-draggable-cell"));
}

function startTableDrag(e) {
  const scrollContainer = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
  if (!scrollContainer) return;
  if (e.button !== 0 || e.pointerType === "touch") return;
  if (isTableDragIgnoredTarget(e.target)) return;

  tableDragState = {
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    startScrollLeft: scrollContainer.scrollLeft,
    scrollContainer,
    hasMoved: false,
  };

  scrollContainer.setPointerCapture?.(e.pointerId);
}

function moveTableDrag(e) {
  if (!tableDragState || tableDragState.pointerId !== e.pointerId) return;
  const scrollContainer = tableDragState.scrollContainer;

  const dx = e.clientX - tableDragState.startX;
  const dy = e.clientY - tableDragState.startY;

  if (!tableDragState.hasMoved) {
    if (Math.abs(dx) < TABLE_DRAG_THRESHOLD_PX && Math.abs(dy) < TABLE_DRAG_THRESHOLD_PX) return;
    tableDragState.hasMoved = true;
    scrollContainer.classList.add("is-dragging");
  }

  scrollContainer.scrollLeft = tableDragState.startScrollLeft - dx;
  if (scrollContainer === tableScrollable) requestHorizontalScrollStateSync();
  e.preventDefault();
}

function endTableDrag(e) {
  if (!tableDragState) return;
  if (e?.pointerId !== undefined && tableDragState.pointerId !== e.pointerId) return;

  tableDragState.scrollContainer.releasePointerCapture?.(tableDragState.pointerId);
  tableDragState.scrollContainer.classList.remove("is-dragging");
  tableDragState = null;
}

function getMemberDragCell(target) {
  if (!(target instanceof Element)) return null;
  return target.closest(".member-draggable-cell");
}

function getMemberRowFromTarget(target) {
  if (!(target instanceof Element)) return null;
  const row = target.closest("tr[data-user-id]");
  if (!row) return null;
  const userId = String(row.dataset.userId || "");
  return teamStates.find((state) => String(state.userId) === userId) ?? null;
}

function findMemberIndexByUserId(userId) {
  return teamStates.findIndex((state) => String(state.userId) === String(userId));
}

function clearMemberDropCue() {
  for (const state of teamStates) {
    state.dayRowEl?.classList.remove("member-drop-before");
    state.nightRowEl?.classList.remove("member-drop-after");
  }
}

function setMemberDropCue(targetState, placement) {
  clearMemberDropCue();
  if (!targetState) return;
  if (placement === "before") targetState.dayRowEl?.classList.add("member-drop-before");
  else targetState.nightRowEl?.classList.add("member-drop-after");
}

function getMemberDropPlacement(event, targetState) {
  const dayBox = targetState?.dayRowEl?.getBoundingClientRect();
  const nightBox = targetState?.nightRowEl?.getBoundingClientRect();
  if (!dayBox || !nightBox) return "after";
  const middle = (dayBox.top + nightBox.bottom) / 2;
  return event.clientY < middle ? "before" : "after";
}

function clearMemberDragState() {
  clearMemberDropCue();
  for (const state of teamStates) {
    state.labelCell?.classList.remove("is-drag-source");
    state.dayRowEl?.classList.remove("member-row-dragging");
    state.nightRowEl?.classList.remove("member-row-dragging");
  }
  memberDragState = null;
}

function handleMemberDragStart(event) {
  if (departmentViewOnly) {
    event.preventDefault();
    return;
  }
  const cell = getMemberDragCell(event.target);
  if (!cell || isMobileNow() || teamStates.length < 2) {
    event.preventDefault();
    return;
  }

  const userId = String(cell.dataset.userId || "");
  const sourceIndex = findMemberIndexByUserId(userId);
  const sourceState = teamStates[sourceIndex];
  if (!sourceState) {
    event.preventDefault();
    return;
  }

  memberDragState = { userId };
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", userId);

  sourceState.labelCell?.classList.add("is-drag-source");
  sourceState.dayRowEl?.classList.add("member-row-dragging");
  sourceState.nightRowEl?.classList.add("member-row-dragging");
}

function handleMemberDragOver(event) {
  if (!memberDragState) return;

  const targetState = getMemberRowFromTarget(event.target);
  const sourceState = teamStates.find((state) => String(state.userId) === String(memberDragState.userId));
  if (!targetState || sourceState?.plantScope !== targetState.plantScope ||
      String(targetState.userId) === String(memberDragState.userId)) {
    clearMemberDropCue();
    return;
  }

  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  setMemberDropCue(targetState, getMemberDropPlacement(event, targetState));
}

function moveMemberState(sourceUserId, targetUserId, placement) {
  const sourceIndex = findMemberIndexByUserId(sourceUserId);
  if (sourceIndex < 0) return false;

  const sourceState = teamStates[sourceIndex];
  const nextStates = teamStates.filter((state) => String(state.userId) !== String(sourceUserId));
  const targetIndex = nextStates.findIndex((state) => String(state.userId) === String(targetUserId));
  if (targetIndex < 0) return false;

  const insertIndex = targetIndex + (placement === "after" ? 1 : 0);
  nextStates.splice(insertIndex, 0, sourceState);

  const changed = nextStates.some((state, index) => state !== teamStates[index]);
  if (!changed) return false;

  teamStates = nextStates;
  return true;
}

function mapMemberOrderError(error) {
  const message = String(error?.message || "");

  if (message.includes("ACCESS_DENIED")) return "Недостаточно прав для изменения порядка сотрудников.";
  if (message.includes("MEMBER_ORDER_MISMATCH")) return "Список сотрудников изменился. Обновите страницу и попробуйте снова.";
  if (
    message.includes("set_department_member_order") ||
    message.includes("sort_order") ||
    message.includes("schema cache") ||
    message.includes("Could not find the function")
  ) {
    return "В базе нужно запустить supabase-sql/022_department_member_order.sql.";
  }

  return message || "Не удалось сохранить порядок сотрудников.";
}

async function persistMemberOrder({ hadDirtyChanges } = {}) {
  const seq = ++memberOrderSaveSeq;
  const requestedOrder = teamStates.map((state) => state.userId);
  setSaveStatus("Сохраняю порядок…", "busy");
  setError(null);

  try {
    await runMemberOrderTask(() => setDepartmentMemberOrder(
      managedDepartment?.key,
      requestedOrder
    ));

    if (seq !== memberOrderSaveSeq) return;

    if (hadDirtyChanges || dirty) {
      dirty = true;
      setSaveStatus("Порядок сохранён, есть несохранённые изменения", "neutral");
    } else {
      dirty = false;
      lastSavedSignature = currentSignature();
      setSaveStatus("Порядок сохранён", "ok");
    }
  } catch (error) {
    if (seq !== memberOrderSaveSeq) return;
    setSaveStatus("Порядок не сохранён", "err");
    setError(mapMemberOrderError(error));
  }
}

function handleMemberDrop(event) {
  if (!memberDragState) return;

  const targetState = getMemberRowFromTarget(event.target);
  const sourceUserId = memberDragState.userId;
  const sourceState = teamStates.find((state) => String(state.userId) === String(sourceUserId));
  if (!targetState || sourceState?.plantScope !== targetState.plantScope ||
      String(targetState.userId) === String(sourceUserId)) {
    clearMemberDragState();
    return;
  }

  event.preventDefault();
  const placement = getMemberDropPlacement(event, targetState);
  const hadDirtyChanges = dirty;
  clearMemberDragState();

  if (!moveMemberState(sourceUserId, targetState.userId, placement)) return;

  buildTable();
  syncTopTableScrollWidth();
  syncHorizontalScrollState();
  if (!hadDirtyChanges) lastSavedSignature = currentSignature();
  void persistMemberOrder({ hadDirtyChanges });
}

const matrixInputTemplates = {};
function createMatrixHourInput(rowType, memberIndex, index) {
  if (!matrixInputTemplates[rowType]) {
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = rowType === "day" ? "text" : "decimal";
    input.className = "input-hour";
    if (rowType === "day") input.autocapitalize = "characters";
    input.spellcheck = false;
    hardenTimesheetInput(input);
    matrixInputTemplates[rowType] = input;
  }
  const input = matrixInputTemplates[rowType].cloneNode();
  setupMatrixInput(input, memberIndex, rowType, index);
  return input;
}

function createDayInput(state, i, memberIndex) {
  const td = document.createElement("td");
  td.classList.add("shift-comment-cell");
  td.dataset.dayIndex = String(i);

  const input = createMatrixHourInput("day", memberIndex, i);

  td.appendChild(input);
  state.dayInputs.push(input);
  columnCells[i].push(td);

  return td;
}

function createNightInput(state, i, memberIndex) {
  const td = document.createElement("td");
  td.className = "night-cell shift-comment-cell";
  td.dataset.dayIndex = String(i);

  const input = createMatrixHourInput("night", memberIndex, i);

  td.appendChild(input);
  state.nightInputs.push(input);
  columnCells[i].push(td);

  return td;
}

function buildTable() {
  for (const step of buildTableSteps()) { /* Synchronous rebuild for existing in-page operations. */ }
}
async function buildTableCooperatively({ isCurrent = () => true, beforeCommit = async () => {} } = {}) {
  const steps = buildTableSteps();
  try {
    while (true) {
      if (!isCurrent()) throw new DOMException("Rendering superseded", "AbortError");
      const step = steps.next();if (step.done) return;
      if (step.value.phase === "commit") await beforeCommit();
      else if (teamStates.length >= 32) {
        setSaveStatus(`Готовлю табель: ${step.value.done} из ${teamStates.length}`, "busy");
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
  } finally { steps.return(); }
}
function* buildTableSteps() {
  cancelAnimationFrame(mobileFocusRaf);
  mobileFocusRaf = 0;
  clearMatrixSelection();
  endMatrixSelection();
  headerRow.innerHTML = "";
  matrixBody.innerHTML = "";
  if (headerRowOdyssey) headerRowOdyssey.innerHTML = "";
  if (matrixBodyOdyssey) matrixBodyOdyssey.innerHTML = "";
  headerCells = [];
  columnCells = Array.from({ length: daysInMonth }, () => []);
  focusedDayIndex = null;

  const buildHeader = (target) => {
    if (!target) return;
    const labelTh = document.createElement("th");
    labelTh.className = "label-cell";
    labelTh.textContent = "Сотрудник";
    target.appendChild(labelTh);
    for (let i = 0; i < daysInMonth; i++) {
      const th = createHeaderCell(i);
      if (isWeekendByIndex(year, month, i)) th.classList.add("weekend-col");
      target.appendChild(th);
      headerCells.push(th);
      columnCells[i].push(th);
    }
    const summaryTh = document.createElement("th");
    summaryTh.className = "summary-head";
    summaryTh.innerHTML = 'Итоги<br><span class="th-dow">1-я пол. / месяц</span>';
    target.appendChild(summaryTh);
  };

  buildHeader(headerRow);
  buildHeader(headerRowOdyssey);

  const fragments = {
    chateau: document.createDocumentFragment(),
    odyssey: document.createDocumentFragment(),
  };
  const scopePositions = { chateau: 0, odyssey: 0 };
  const scopeCounts = teamStates.reduce((counts, state) => {
    counts[state.plantScope] += 1;
    return counts;
  }, { chateau: 0, odyssey: 0 });

  for (let idx = 0; idx < teamStates.length; idx++) {
    const state = teamStates[idx];
    const scope = state.plantScope;

    state.dayInputs = [];
    state.nightInputs = [];
    state.summaryEl = null;
    state.summaryValues = null;

    const dayTr = document.createElement("tr");
    const nightTr = document.createElement("tr");

    state.dayRowEl = dayTr;
    state.nightRowEl = nightTr;

    dayTr.classList.add("employee-day-row");
    nightTr.classList.add("employee-night-row");
    dayTr.dataset.userId = state.userId;
    nightTr.dataset.userId = state.userId;
    dayTr.dataset.memberIndex = String(idx);
    nightTr.dataset.memberIndex = String(idx);

    scopePositions[scope] += 1;
    if (scopePositions[scope] < scopeCounts[scope]) {
      nightTr.classList.add("person-divider");
    }

    state.labelCell = makeLabelCell(state);
    dayTr.appendChild(state.labelCell);

    for (let i = 0; i < daysInMonth; i++) {
      dayTr.appendChild(createDayInput(state, i, idx));
    }

    const summaryTd = document.createElement("td");
    summaryTd.className = "summary-cell";
    summaryTd.rowSpan = 2;
    state.summaryEl = summaryTd;
    dayTr.appendChild(summaryTd);

    for (let i = 0; i < daysInMonth; i++) {
      nightTr.appendChild(createNightInput(state, i, idx));
    }

    fragments[scope].append(dayTr, nightTr);
    if ((idx + 1) % 8 === 0) yield { phase: "rows", done: idx + 1 };
  }

  yield* applyStateToDomSteps();
  yield { phase: "commit" };
  matrixBody.appendChild(fragments.chateau);
  matrixBodyOdyssey?.appendChild(fragments.odyssey);
  const hasOdyssey = scopeCounts.odyssey > 0;
  odysseyEmptyState?.classList.toggle("hidden", hasOdyssey);
  tableScrollableOdyssey?.classList.toggle("hidden", !hasOdyssey);
  if (isMobileNow()) {
    setMobileEmployee(teamStates[0]);
  }
}

function applyStateToDom() {
  for (const step of applyStateToDomSteps()) { /* Keep bulk editing synchronous. */ }
}
function* applyStateToDomSteps() {
  for (const [index, state] of teamStates.entries()) {
    for (let i = 0; i < daysInMonth; i++) {
      const leave = normalizeLeaveTypeLegacy(state.leaveType[i]);

      if (leave) {
        state.dayInputs[i].value = leaveTypeToCode(leave, "ОТ");
        state.dayHours[i] = 0;
        state.nightHours[i] = 0;
        lockNightCell(state, i);
      } else {
        state.dayInputs[i].value = formatHourForInput(state.dayHours[i]);
        unlockNightCell(state, i);
        state.nightInputs[i].value = formatHourForInput(state.nightHours[i]);
      }

      state.dayInputs[i].dataset.prev = state.dayInputs[i].value ?? "";
      state.nightInputs[i].dataset.prev = state.nightInputs[i].value ?? "";
      updateStateShiftCommentCells(state, i);
    }

    applyDismissalLockToState(state, { clearFuture: true });
    updatePersonSummary(state);
    if ((index + 1) % 8 === 0) yield { phase: "values", done: index + 1 };
  }

  for (let i = 0; i < daysInMonth; i++) {
    updateDayMarkClasses(i);
  }

  renderSharedSummary();
  updateMatrixSelectionSummary();
}

function updateDayMarkClasses(index) {
  const cells = columnCells[index] ?? [];
  for (const el of cells) {
    el.classList.remove("holiday-col", "transferred-col", "short-col", "weekend-col");
    if (isWeekendByIndex(year, month, index)) el.classList.add("weekend-col");

    if (sharedHoliday[index]) el.classList.add("holiday-col");
    else if (sharedTransferredOff[index]) el.classList.add("transferred-col");
    else if (sharedShortDay[index]) el.classList.add("short-col");
  }
}

function updateStateShiftCommentCells(state, index) {
  const comment = String(state.shiftComments?.[index] ?? "").trim();
  updateShiftCommentCell(state.dayInputs[index]?.closest("td"), comment);
  updateShiftCommentCell(state.nightInputs[index]?.closest("td"), comment);
}

function openStateShiftComment(state, index, anchor) {
  if (!state || index < 0 || index >= daysInMonth) return;
  openShiftCommentDialog({
    anchor,
    editable: !departmentViewOnly,
    title: `${state.name}, ${index + 1} ${monthNamesGenitive[month]}`,
    comment: state.shiftComments[index],
    onSave: departmentViewOnly ? null : (comment) => {
      state.shiftComments[index] = comment;
      updateStateShiftCommentCells(state, index);
      updateMobileToolbar();
      scheduleSave({ state });
    },
  });
}

let shiftCommentLongPress = null;

function clearShiftCommentLongPress() {
  if (!shiftCommentLongPress) return;
  clearTimeout(shiftCommentLongPress.timer);
  shiftCommentLongPress = null;
}

function getShiftCommentContext(target) {
  const input = getMatrixInput(target) || target?.closest?.("td.shift-comment-cell")?.querySelector("input.input-hour");
  if (!input) return null;
  const context = getInputContext(input);
  return context ? { ...context, cell: input.closest("td") } : null;
}

function handleShiftCommentContextMenu(event) {
  const context = getShiftCommentContext(event.target);
  if (!context) return;
  event.preventDefault();
  openStateShiftComment(context.state, context.index, context.cell);
}

function handleShiftCommentPointerDown(event) {
  if (!isMobileNow() || event.pointerType === "mouse") return;
  const context = getShiftCommentContext(event.target);
  if (!context) return;
  clearShiftCommentLongPress();
  shiftCommentLongPress = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    timer: setTimeout(() => {
      openStateShiftComment(context.state, context.index, context.cell);
      shiftCommentLongPress = null;
    }, 600),
  };
}

function handleShiftCommentPointerMove(event) {
  if (!shiftCommentLongPress || event.pointerId !== shiftCommentLongPress.pointerId) return;
  if (Math.hypot(event.clientX - shiftCommentLongPress.x, event.clientY - shiftCommentLongPress.y) > 10) {
    clearShiftCommentLongPress();
  }
}

function calendarNormHoursForBase(baseDayHours) {
  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;

  for (let i = 0; i < daysInMonth; i++) {
    if (isWeekendByIndex(year, month, i)) continue;
    weekdays++;

    if (sharedHoliday[i]) holidayWeekdays++;
    else if (sharedTransferredOff[i]) transferredWeekdays++;
    else if (sharedShortDay[i]) shortWeekdays++;
  }

  return (
    weekdays * baseDayHours -
    holidayWeekdays * baseDayHours -
    transferredWeekdays * baseDayHours -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS
  );
}

function calendarFirstHalfNormForBase(baseDayHours) {
  const endIdx = Math.min(14, daysInMonth - 1);
  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;

  for (let i = 0; i <= endIdx; i++) {
    if (isWeekendByIndex(year, month, i)) continue;
    weekdays++;

    if (sharedHoliday[i]) holidayWeekdays++;
    else if (sharedTransferredOff[i]) transferredWeekdays++;
    else if (sharedShortDay[i]) shortWeekdays++;
  }

  return (
    weekdays * baseDayHours -
    holidayWeekdays * baseDayHours -
    transferredWeekdays * baseDayHours -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS
  );
}

function personalNormHours(state) {
  const baseDayHours = getBaseDayHoursForState(state);
  const monthNorm = calendarNormHoursForBase(baseDayHours);

  let effectiveLeaveHours = 0;
  for (let i = 0; i < daysInMonth; i++) {
    if (!isNormAffectingLeaveType(state.leaveType[i])) continue;
    effectiveLeaveHours += normHoursForDay(i, baseDayHours);
  }

  const personalNorm = Math.max(0, monthNorm - effectiveLeaveHours);
  return { monthNorm, personalNorm };
}

function firstHalfStats(state) {
  const baseDayHours = getBaseDayHoursForState(state);
  const endIdx = Math.min(14, daysInMonth - 1);

  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;
  let leaveEffectiveHours = 0;

  for (let i = 0; i <= endIdx; i++) {
    if (isWeekendByIndex(year, month, i)) continue;
    weekdays++;

    if (sharedHoliday[i]) holidayWeekdays++;
    else if (sharedTransferredOff[i]) transferredWeekdays++;
    else if (sharedShortDay[i]) shortWeekdays++;

    if (isNormAffectingLeaveType(state.leaveType[i])) {
      leaveEffectiveHours += normHoursForDay(i, baseDayHours);
    }
  }

  const monthHalfNorm =
    weekdays * baseDayHours -
    holidayWeekdays * baseDayHours -
    transferredWeekdays * baseDayHours -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS;

  const personalHalfNorm = Math.max(0, monthHalfNorm - leaveEffectiveHours);
  const dayFH = sumRange(state.dayHours, 0, endIdx);
  const nightFH = sumRange(state.nightHours, 0, endIdx);
  const workedFH = dayFH + nightFH;

  return { personalHalfNorm, workedFH, dayFH, nightFH };
}

function updatePersonSummary(state) {
  const totalDay = sumArr(state.dayHours);
  const totalNight = sumArr(state.nightHours);
  const workedTotal = totalDay + totalNight;

  const { personalNorm } = personalNormHours(state);
  const { personalHalfNorm, workedFH, dayFH, nightFH } = firstHalfStats(state);

  const overtime = workedTotal - personalNorm;
  const hasOvertime = overtime > 0.0001;
  const hasMinorOvertime = overtime > 0.0001 && overtime <= MINOR_OVERTIME_LIMIT_HOURS + 0.0001;
  const hasMajorOvertime = overtime > MINOR_OVERTIME_LIMIT_HOURS + 0.0001;

  state.dayRowEl?.classList.toggle("overtime-row", hasOvertime);
  state.dayRowEl?.classList.toggle("overtime-row-top", hasOvertime);
  state.dayRowEl?.classList.toggle("overtime-row-minor", hasMinorOvertime);
  state.dayRowEl?.classList.toggle("overtime-row-major", hasMajorOvertime);

  state.nightRowEl?.classList.toggle("overtime-row", hasOvertime);
  state.nightRowEl?.classList.toggle("overtime-row-bottom", hasOvertime);
  state.nightRowEl?.classList.toggle("overtime-row-minor", hasMinorOvertime);
  state.nightRowEl?.classList.toggle("overtime-row-major", hasMajorOvertime);

  state.labelCell?.classList.toggle("is-overtime", hasMajorOvertime);
  state.labelCell?.classList.toggle("is-overtime-minor", hasMinorOvertime);
  state.summaryEl?.classList.toggle("is-overtime", hasMajorOvertime);
  state.summaryEl?.classList.toggle("is-overtime-minor", hasMinorOvertime);

  if (state.overtimeBadge) {
    state.overtimeBadge.textContent = hasOvertime ? `+${fmtHours(overtime)} ч` : "";
    state.overtimeBadge.classList.toggle("is-hidden", !hasOvertime);
    state.overtimeBadge.classList.toggle("is-minor", hasMinorOvertime);
    state.overtimeBadge.classList.toggle("is-major", hasMajorOvertime);
  }

  if (!state.summaryEl) return;

  if (!state.summaryValues) {
    state.summaryEl.innerHTML = `
    <div class="summary-box">
      <div class="summary-main">
        <span>Норма месяца</span>
        <strong></strong>
      </div>
      <div class="summary-line">
        <span>Отработал</span>
        <strong></strong>
      </div>
      <div class="summary-line">
        <span>День / ночь (1–15)</span>
        <strong></strong>
      </div>
      <div class="summary-line muted">
        <span>День / ночь (месяц)</span>
        <strong></strong>
      </div>
    </div>
  `;
    state.summaryValues = [...state.summaryEl.querySelectorAll("strong")];
  }
  const values = [
    `${fmtHours(personalHalfNorm)} / ${fmtHours(personalNorm)}`,
    `${fmtHours(workedFH)} / ${fmtHours(workedTotal)}`,
    `${fmtHours(dayFH)} / ${fmtHours(nightFH)}`,
    `${fmtHours(totalDay)} / ${fmtHours(totalNight)}`,
  ];
  state.summaryValues.forEach((element, index) => {
    if (element.textContent !== values[index]) element.textContent = values[index];
  });
}

function getReferenceBaseHours() {
  return DEFAULT_DAY_HOURS;
}

function renderSharedSummary() {
  const deptName = managedDepartment?.name ? ` • ${managedDepartment.name}` : "";
  monthYearDisplay.textContent = `${monthNames[month]} ${year}${deptName}`;
  teamCountEl.textContent = String(teamStates.length);

  const baseHours = getReferenceBaseHours();
  normMonthEl.textContent = fmtHours(calendarNormHoursForBase(baseHours));
  normFirstHalfEl.textContent = fmtHours(calendarFirstHalfNormForBase(baseHours));
}

function recalcPerson(state) {
  updatePersonSummary(state);
  updateMatrixSelectionSummary();
}

function recalcAllPeople() {
  for (const state of teamStates) {
    updatePersonSummary(state);
  }
  updateMatrixSelectionSummary();
}

function recalcAll() {
  setError(null);
  renderSharedSummary();
  recalcAllPeople();
}

function initCurrentDaySelection() {
  const now = new Date();

  if (now.getFullYear() === year && now.getMonth() === month) {
    const dayIdx = Math.min(now.getDate() - 1, daysInMonth - 1);
    if (dayIdx >= 0) {
      requestAnimationFrame(() => {
        if (isMobileNow()) {
          setMobileDay(dayIdx, { scroll: false });
        } else {
          mobileSelectedIdx = dayIdx;
          focusDayColumn(dayIdx);
          updateMobileToolbar();
          scrollTableToColumn(dayIdx);
        }
      });
    }
  } else if (isMobileNow()) {
    requestAnimationFrame(() => setMobileDay(0, { scroll: false }));
  } else {
    requestAnimationFrame(() => setMobileDay(0, { scroll: false }));
  }
}

function buildInviteUrl(token) {
  const url = new URL("login.html", window.location.href);
  url.searchParams.set("mode", "signup");
  url.searchParams.set("invite", String(token ?? "").trim());
  url.searchParams.set("next", "profile.html");
  return url.toString();
}

async function copyText(value) {
  const textValue = String(value ?? "");

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(textValue);
    return;
  }

  const input = document.createElement("input");
  input.value = textValue;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

function mapInviteError(error) {
  const message = String(error?.message || "");

  if (message.includes("ACCESS_DENIED")) return "Недостаточно прав для создания приглашения в этот отдел.";
  if (message.includes("DEPARTMENT_NOT_FOUND")) return "Отдел не найден.";
  if (message.includes("owner_create_department_invite") || message.includes("department_invites") || message.includes("gen_random_bytes")) {
    return "В базе нужно запустить supabase-sql/006_fix_invite_permissions_and_pgcrypto.sql.";
  }

  return message || "Не удалось создать приглашение.";
}

function mapNotificationError(error) {
  const message = String(error?.message || "");

  if (message.includes("ACCESS_DENIED")) return "Табель сохранён, но уведомление не отправлено: недостаточно прав.";
  if (message.includes("DEPARTMENT_NOT_FOUND")) return "Табель сохранён, но уведомление не отправлено: отдел не найден.";
  if (message.includes("RECIPIENT_NOT_IN_DEPARTMENT")) {
    return "Табель сохранён, но один из получателей больше не состоит в этом отделе. Обновите страницу.";
  }
  if (
    message.includes("notify_personal_timesheet_changes") ||
    message.includes("notify_department_timesheet_saved") ||
    message.includes("user_notifications") ||
    message.includes("Could not find the function") ||
    message.includes("schema cache")
  ) {
    return "Табель сохранён, но для персональных уведомлений нужно запустить supabase-sql/012_personal_timesheet_notifications.sql.";
  }

  return "Табель сохранён, но уведомление не отправлено.";
}

function mapPushNotificationError(error) {
  const message = String(error?.message || error?.context?.message || "");

  if (
    message.includes("FunctionsHttpError") ||
    message.includes("send-push-notifications") ||
    message.includes("Edge Function") ||
    message.includes("not found")
  ) {
    return "Уведомление на сайте отправлено, но push ещё не настроен: нужно задеплоить Supabase Edge Function send-push-notifications.";
  }

  if (message.includes("push_sent_at") || message.includes("push_subscriptions")) {
    return "Уведомление на сайте отправлено, но для push нужно запустить SQL-файлы 010 и 011.";
  }

  if (message.includes("ACCESS_DENIED")) {
    return "Уведомление на сайте отправлено, но push не отправлен: недостаточно прав.";
  }

  return "Уведомление на сайте отправлено, но push на телефон не отправился.";
}

async function createCurrentDepartmentInvite() {
  if (departmentViewOnly) return;
  if (!managedDepartment?.key) {
    setError("Не найден текущий отдел для приглашения.");
    return;
  }

  try {
    setSaveStatus("Создаю приглашение…", "busy");
    setError(null);
    if (createInviteBtn) createInviteBtn.disabled = true;

    const invite = await ownerCreateDepartmentInvite({
      departmentKey: managedDepartment.key,
      expiresInDays: 14,
      maxUses: 20,
    });

    if (!invite?.token) {
      throw new Error("Не удалось получить токен приглашения.");
    }

    const link = buildInviteUrl(invite.token);
    if (inviteLinkInput) inviteLinkInput.value = link;
    inviteBox?.classList.remove("hidden");
    await copyText(link).catch(() => {});
    setSaveStatus("Ссылка приглашения создана", "ok");
  } catch (error) {
    setSaveStatus("Ошибка приглашения", "err");
    setError(mapInviteError(error));
  } finally {
    if (createInviteBtn) createInviteBtn.disabled = false;
  }
}


function doSaveAll(options = {}) {
  return runTimesheetTask(() => saveAllNow(options));
}

async function saveAllNow({ notify = false } = {}) {
  if (departmentViewOnly) return;
  if (!monthDataLoaded) {
    setError("Табель еще не загружен. Нажмите Обновить.");
    return;
  }
  setSaveStatus("Сохраняю…", "busy");
  setError(null);

  try {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }

    const personalChanges = notify ? collectPersonalTimesheetChanges() : [];
    const notifiedSnapshots = notify
      ? new Map(teamStates.map((state) => [state.userId, notificationSnapshotForState(state)]))
      : null;
    const saveRevision = changeRevision;
    const items = structuredClone(currentSaveItems({ changedOnly: true }));
    if (items.length) {
      const savedRows = await managedSaveManyTimesheets(managedDepartment?.key, items);
      applySavedVersions(savedRows);
      const latest=new Map((savedRows??[]).map(row=>[String(row.user_id),row.payload]));
      for(const item of items){
        const state=teamStates.find(s=>String(s.userId)===String(item.user_id));
        if(state)state.basePayload=structuredClone(changeRevision===saveRevision?(latest.get(String(item.user_id))??item.payload):item.payload);
      }
      if(changeRevision===saveRevision&&latest.size){
        const payloads=new Map(teamStates.map(state=>[state.userId,latest.get(String(state.userId))??currentPayloadForState(state)]));
        applyLoadedPayloads(payloads);applyStateToDom();
        for(let i=0;i<daysInMonth;i++)updateDayMarkClasses(i);
        renderSharedSummary();recalcAllPeople();
      }
    }

    for (const item of items) {
      const key = String(item.user_id);
      if ((dirtyUserRevisions.get(key) ?? 0) <= saveRevision) dirtyUserRevisions.delete(key);
    }
    if (sharedMarksRevision && sharedMarksRevision <= saveRevision) sharedMarksRevision = 0;

    dirty = dirtyUserRevisions.size > 0 || sharedMarksRevision > 0;
    if (!dirty) {
      lastSavedSignature = currentSignature();
      cacheDepartmentTimesheet();
    }

    if (notify) {
      try {
        if (personalChanges.length) {
          await notifyPersonalTimesheetChanges({
            departmentKey: managedDepartment?.key,
            year,
            month,
            changes: personalChanges,
          });

          updateNotificationBaseline(personalChanges.map((item) => item.userId), notifiedSnapshots);
          hasPendingPersonalPush = true;
        }

        if (!personalChanges.length && !hasPendingPersonalPush) {
          setSaveStatus("Сохранено, новых изменений нет", "ok");
          return;
        }

        try {
          await sendPushNotifications({
            departmentKey: managedDepartment?.key,
            type: "personal_timesheet_changed",
          });
          hasPendingPersonalPush = false;
        } catch (pushError) {
          setSaveStatus(
            personalChanges.length
              ? `Сохранено для ${personalChanges.length}, push не отправлен`
              : "Сохранено, push не отправлен",
            "err"
          );
          setError(mapPushNotificationError(pushError));
          return;
        }

        setSaveStatus(
          personalChanges.length
            ? `Сохранено и отправлено: ${personalChanges.length}`
            : "Сохранено, новых изменений нет",
          "ok"
        );
        return;
      } catch (notificationError) {
        setSaveStatus("Сохранено без уведомления", "err");
        setError(mapNotificationError(notificationError));
        return;
      }
    }

    setSaveStatus(
      `Сохранено: ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`,
      "ok"
    );
  } catch (e) {
    setSaveStatus("Ошибка сохранения", "err");
    const message = String(e?.message || "");
    setError(
      /TIMESHEET_CONFLICT/i.test(message)||e?.code==='TIMESHEET_CONFLICT'
        ? e?.conflicts?.length?message:"Этот табель уже изменил другой редактор. Ваши правки не затёрты и остаются на экране. Обновите страницу, проверьте свежую версию и внесите изменения повторно."
        : /managed_save_department_timesheets_v2|schema cache|PGRST202/i.test(message)
          ? "В базе нужно запустить supabase-sql/095_atomic_timesheet_saves.sql."
          : /managed_save_department_timesheets/i.test(message)
            ? "В базе нужно запустить supabase-sql/043_department_timesheet_audit.sql."
            : message || "Не удалось сохранить табели."
    );
  }
}

function scheduleSave({ state = null, shared = false } = {}) {
  if (departmentViewOnly || !monthDataLoaded) return;
  markDirty({ state, shared });
  if (saveTimer) clearTimeout(saveTimer);

  if (isTimesheetAutosaveDisabled()) {
    saveTimer = null;
    setSaveStatus("Не сохранено — нажмите кнопку сохранения", "busy");
    return;
  }

  saveTimer = setTimeout(async () => {
    const nextSignature = currentSignature();
    if (nextSignature === lastSavedSignature) {
      dirtyUserRevisions.clear();
      sharedMarksRevision = 0;
      dirty = false;
      setSaveStatus("Сохранено", "ok");
      return;
    }
    await doSaveAll({ notify: false });
  }, 900);
}

async function resolveManagedDepartment() {
  currentProfile = await getMyProfile();
  const isOwner = currentProfile?.role === "owner";
  saveSilentBtn?.classList.toggle("hidden", !isOwner);
  auditLogBtn?.classList.toggle("hidden", !isOwner);

  if (isOwner) {
    if (!requestedDepartmentKey) {
      location.href = "owner.html";
      return null;
    }

    const ownerDepartment = await getDepartmentByKey(requestedDepartmentKey);
    if (!ownerDepartment) {
      throw new Error("Указанный отдел не найден.");
    }

    if (backToTableLink) {
      backToTableLink.href = "owner.html";
      backToTableLink.textContent = "Все отделы";
    }

    return ownerDepartment;
  }

  const [managedDepartment, membershipDepartmentKey] = await Promise.all([
    getMyManagedDepartment(),
    getMyDepartmentMembershipKey(),
  ]);

  if (backToTableLink) {
    backToTableLink.href = "table.html";
    backToTableLink.textContent = "Личный табель";
  }

  if (managedDepartment) return managedDepartment;

  if (requestedDepartmentKey === "egais" && membershipDepartmentKey === "egais") {
    const egaisDepartment = await getDepartmentByKey("egais");
    if (!egaisDepartment) throw new Error("Отдел ЕГАИС не найден.");
    departmentViewOnly = true;
    return egaisDepartment;
  }

  return null;
}

function applyDepartmentViewOnlyUi() {
  if (!departmentViewOnly) return;

  document.body.classList.add("department-view-only");
  departmentViewNotice?.classList.remove("hidden");
  if (adminPageHeading) adminPageHeading.textContent = "График отдела ЕГАИС";
  if (backToTableLink) {
    backToTableLink.href = "table.html";
    backToTableLink.textContent = "Личный табель";
  }

  for (const element of [saveBtn, saveSilentBtn, announcementLink, createInviteBtn, inviteBox]) {
    element?.classList.add("hidden");
  }
  for (const element of [mHolidayBtn, mTransferredBtn, mShortBtn]) {
    element?.classList.add("hidden");
  }
  mHolidayBtn?.parentElement?.classList.add("hidden");

  setSaveStatus("Только просмотр", "busy");
}

function initializeScheduleTools() {
  if (scheduleToolsInitializationPromise) return scheduleToolsInitializationPromise;

  scheduleToolsInitializationPromise = (async () => {
    const [{ initAdminScheduleTools }, loadedLeaderId, restrictions] = await Promise.all([
      import("./features/adminScheduleTools.js?v=20261125-1"),
      listDepartmentLeader(managedDepartment.key),
      listManagedDepartmentNightShiftRestrictions(managedDepartment.key).catch((error) => {
        if (/night_shift_restriction|PGRST202|schema cache/i.test(String(error?.message || ""))) return null;
        throw error;
      }),
    ]);
    const noNightShiftUserIds = new Set((restrictions ?? [])
      .filter((row) => row.no_night_shifts !== false)
      .map((row) => String(row.user_id)));
    if (restrictions === null) {
      setError("Для ограничений ночных смен нужно запустить supabase-sql/049_night_shift_restrictions.sql.");
    }

    initAdminScheduleTools({
      isOwner: currentProfile?.role === "owner",
      leaderId: loadedLeaderId,
      getContext: (scope = "chateau") => ({
        year, month, teamStates: teamStates.filter((state) => scope === 'all' || state.plantScope === scope),
        holiday: sharedHoliday,
        transferredOff: sharedTransferredOff,
        shortDay: sharedShortDay,
        departmentKey: managedDepartment?.key ?? "",
        noNightShiftUserIds,
        personalNorm: (state) => personalNormHours(state).personalNorm,
      }),
      signature: currentSignature,
      loadPreviousMany: async (userIds, currentYear, currentMonth) => {
        const previous = new Date(currentYear, currentMonth, 0);
        const rows = await managedLoadTimesheets(
          userIds,
          previous.getFullYear(),
          previous.getMonth()
        );
        return new Map(rows.map((row) => [String(row.user_id), row.payload ?? null]));
      },
      loadNextMany: async (userIds, currentYear, currentMonth) => {
        const next = new Date(currentYear, currentMonth + 1, 1);
        const rows = await managedLoadTimesheets(userIds, next.getFullYear(), next.getMonth());
        return new Map(rows.map((row) => [String(row.user_id), row.payload ?? null]));
      },
      applyChanges: (plans, tool) => {
        const highlightChanges = tool === "fillNorm" || tool === "reduceOvertime" || tool === "bottling";
        for (const { state, changes } of plans) {
          if (!changes.length) continue;
          for (const { index, from, to } of changes) {
            state.dayHours[index] = to.dayHours;
            state.nightHours[index] = to.nightHours;
            const dayInput = state.dayInputs[index];
            const nightInput = state.nightInputs[index];
            if (dayInput) dayInput.value = dayInput.dataset.prev = formatHourForInput(to.dayHours);
            if (nightInput) nightInput.value = nightInput.dataset.prev = formatHourForInput(to.nightHours);
            if (highlightChanges) {
              if (Number(from.dayHours) !== Number(to.dayHours)) {
                dayInput?.closest("td")?.classList.add("schedule-tool-changed");
              }
              if (Number(from.nightHours) !== Number(to.nightHours)) {
                nightInput?.closest("td")?.classList.add("schedule-tool-changed");
              }
            }
          }
          recalcPerson(state);
          scheduleSave({ state });
        }
      },
    });
  })().catch((error) => {
    scheduleToolsInitializationPromise = null;
    throw error;
  });

  return scheduleToolsInitializationPromise;
}

function setupScheduleTools() {
  if (departmentViewOnly) return;
  void import('./features/timesheetExport.js').then(({initTimesheetExport})=>initTimesheetExport({
    userId:currentProfile?.user_id,signature:currentSignature,
    getContext:(scope,format)=>monthDataLoaded?{year,month,scope,departmentKey:managedDepartment.key,department:managedDepartment.name,
      isHoliday:[...sharedHoliday],isTransferredOff:[...sharedTransferredOff],
      people:teamStates.filter(s=>scope==='all'||format==='salary'||s.plantScope===scope).map(s=>({name:s.name,position:s.position,tabNumber:s.tabNumber,gender:s.gender,branch:s.branch,plantScope:s.plantScope,dismissedBeforeMonth:s.dismissedBeforeMonth,
        dayHours:[...s.dayHours],nightHours:[...s.nightHours],leaveType:[...s.leaveType],norm:personalNormHours(s).personalNorm,halfNorm:firstHalfStats(s).personalHalfNorm}))}:null,
  })).catch(()=>setError('Не удалось подключить выгрузку Excel. Обновите страницу.'));
  initDepartmentCandidates({ departmentKey: managedDepartment.key, onAdded: () => runTimesheetTask(async () => {
    if (dirty) { setSaveStatus('Сотрудник добавлен — сохраните правки и обновите табель', 'busy'); return; }
    await loadCurrentMonth();
  }) });

  initAdminTimesheetSnapshots({
    getContext: (scope) => monthDataLoaded ? ({ year, month, departmentKey: managedDepartment.key,
      teamStates: teamStates.filter((state) => state.plantScope === scope) }) : null,
    signature: currentSignature,
    restore: async (snapshot, context, baseline) => {
      const restrictions = await listManagedDepartmentNightShiftRestrictions(context.departmentKey);
      return runTimesheetTask(async () => {
        if (departmentViewOnly || !monthDataLoaded || year !== context.year || month !== context.month || currentSignature() !== baseline) {
          throw new Error("Табель изменился. Откройте список и выберите снимок заново.");
        }
        const states = teamStates.filter((state) => state.plantScope === context.scope);
        const noNightIds = new Set((restrictions ?? []).filter((row) => row.no_night_shifts !== false).map((row) => String(row.user_id)));
        const result = planSnapshotRestore(snapshot, states, year, month, noNightIds);
        for (const { state, changes } of result.plans) {
          for (const { index, to } of changes) {
            state.dayHours[index] = to.dayHours;
            state.nightHours[index] = to.nightHours;
            state.leaveType[index] = to.leaveType;
            state.shiftComments[index] = to.comment;
          }
          markDirty({ state });
        }
        applyStateToDom();
        clearMatrixSelection();
        if (result.count) {
          if (isTimesheetAutosaveDisabled()) setSaveStatus("Снимок загружен — нажмите кнопку сохранения", "busy");
          else await saveAllNow({ notify: false });
        }
        return result;
      });
    },
  });

  const buttonGroups = [...document.querySelectorAll("[data-schedule-scope]")];
  buttonGroups.forEach((group) => group.classList.remove("hidden"));

  const labLink = document.getElementById("scheduleLabLink");
  if (labLink && managedDepartment?.key) {
    labLink.href = `schedule-lab.html?department=${encodeURIComponent(managedDepartment.key)}`;
    labLink.classList.toggle("hidden", currentProfile?.role !== "owner");
  }

  let pendingTrigger = null;
  const bootstrap = async (event) => {
    const trigger = event.target.closest("[data-schedule-tool]");
    if (!trigger || pendingTrigger) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pendingTrigger = trigger;
    trigger.setAttribute("aria-busy", "true");

    try {
      await initializeScheduleTools();
      buttonGroups.forEach((group) => group.removeEventListener("click", bootstrap, true));
      trigger.removeAttribute("aria-busy");
      pendingTrigger = null;
      trigger.click();
    } catch (error) {
      trigger.removeAttribute("aria-busy");
      pendingTrigger = null;
      setError(/list_department_leader|PGRST202|schema cache/i.test(String(error?.message || ""))
        ? "Для инструментов графика нужно запустить supabase-sql/047_department_leaders.sql."
        : error?.message || "Не удалось загрузить инструменты графика.");
    }
  };

  buttonGroups.forEach((group) => group.addEventListener("click", bootstrap, true));
}


async function guardManagedDepartment() {
  try {
    const session = await requireSession();
    currentUserId = session?.user?.id ?? null;
  } catch {
    const next = requestedDepartmentKey
      ? `admin.html?department=${encodeURIComponent(requestedDepartmentKey)}`
      : "admin.html";
    location.href = `login.html?next=${encodeURIComponent(next)}`;
    return false;
  }

  managedDepartment = await resolveManagedDepartment();
  if (!managedDepartment) {
    setError("Доступ запрещён. У вас нет прав на этот общий табель.");
    return false;
  }

  applyDepartmentViewOnlyUi();

  if (!departmentViewOnly) {
    try {
      const leaderId = await listDepartmentLeader(managedDepartment.key);
      const link = document.getElementById("departmentUsersLink");
      if (link) link.hidden = String(leaderId) !== String(currentUserId);
    } catch {
      // A missing leader migration must not break the existing timesheet.
    }
  }

  await setupScheduleTools();

  if (announcementLink) {
    announcementLink.href = `announcements.html?department=${encodeURIComponent(managedDepartment.key)}`;
  }

  return true;
}

function queueAdjacentMonthPrefetch(targetYear, targetMonth, calendarBranch) {
  const userIds = teamStates.map((state) => state.userId);
  cancelAdjacentMonthPrefetch?.();
  cancelAdjacentMonthPrefetch = scheduleAdjacentMonthPrefetch(
    targetYear,
    targetMonth,
    ({ year: adjacentYear, month: adjacentMonth }) => {
      const timesheetRequests = departmentViewOnly
        ? [listEgaisDepartmentTimesheetView(adjacentYear, adjacentMonth)]
        : [
            managedLoadTimesheets(userIds, adjacentYear, adjacentMonth),
            managedListTimesheetsBefore(userIds, adjacentYear, adjacentMonth),
          ];
      return Promise.all([
        ...timesheetRequests,
        getProductionCalendarMonth(adjacentYear, adjacentMonth, { branch: calendarBranch }),
      ]);
    }
  );
}

let monthLoadId = 0, monthLoadView = null, monthLoadInert = false;
async function loadCurrentMonth(targetYear = year, targetMonth = month) {
  const requestId = ++monthLoadId, shell = document.querySelector(".admin-shell");
  if (!monthLoadView) {
    monthLoadView = { year, month, daysInMonth, teamStates, sharedHoliday, sharedTransferredOff, sharedShortDay, productionCalendarVersion, loaded: monthDataLoaded };
    monthLoadInert = Boolean(shell?.inert);
  }
  const checkCurrent = () => { if (requestId !== monthLoadId) throw new DOMException("Loading superseded", "AbortError"); };
  clearTimeout(saveTimer);monthDataLoaded = false;
  if (shell) { shell.inert = true;shell.classList.add("is-building");shell.setAttribute("aria-busy", "true"); }
  const finishDataTiming = beginPageTiming("data");
  let finishRenderTiming = () => {};
  setSaveStatus("Загружаю…", "busy");

  try {
    if (!managedDepartment?.key) {
      managedDepartment = await resolveManagedDepartment();
    }
    checkCurrent();
    if (!managedDepartment?.key) {
      throw new Error("Не найден доступный отдел.");
    }

    let payloadsByUserId;

    if (departmentViewOnly) {
      const viewRows = await listEgaisDepartmentTimesheetView(targetYear, targetMonth);
      checkCurrent();
      const members = viewRows.map((row) => ({
        ...row,
        position: row.position_name ?? "",
      }));
      year = targetYear;
      month = targetMonth;
      resetMonthArrays(members);
      payloadsByUserId = new Map(viewRows.map((row) => [row.user_id, row.payload]));

      const dismissedUsers = new Set(
        viewRows.filter((row) => row.dismissed_before_month).map((row) => String(row.user_id))
      );
      for (const state of teamStates) {
        state.dismissedBeforeMonth = dismissedUsers.has(String(state.userId));
      }
    } else {
      const members = await listManagedDepartmentMembers(managedDepartment.key);

      const userIds = members.map((member) => member.user_id);
      const [payloadRows, previousRows] = await Promise.all([
        managedLoadTimesheets(userIds, targetYear, targetMonth),
        managedListTimesheetsBefore(userIds, targetYear, targetMonth),
      ]);
      checkCurrent();

      year = targetYear;
      month = targetMonth;
      resetMonthArrays(members);
      payloadsByUserId = new Map(
        payloadRows.map((row) => [String(row.user_id), row.payload ?? null])
      );
      const updatedAtByUserId = new Map(
        payloadRows.map((row) => [String(row.user_id), row.updated_at ?? null])
      );
      for (const state of teamStates) {
        state.updatedAt = updatedAtByUserId.get(String(state.userId)) ?? null;
        state.basePayload=structuredClone(payloadsByUserId.get(String(state.userId))??null);
      }
      applyDismissalsBeforeMonth(previousRows);
    }

    applyLoadedPayloads(payloadsByUserId);

    const knownBranches = teamStates.map((state) => state.branch).filter(Boolean);
    const calendarBranch = knownBranches.includes(CHATEAU_ALVISA_BRANCH) &&
      knownBranches.every((branch) => branch === CHATEAU_ALVISA_BRANCH || branch === ODYSSEY_BRANCH)
      ? CHATEAU_ALVISA_BRANCH
      : null;
    const productionCalendar = await getProductionCalendarMonth(targetYear, targetMonth, {
      branch: calendarBranch,
    });
    checkCurrent();
    productionCalendarVersion = productionCalendar?.version ?? null;
    const savedPayloads = Array.from(payloadsByUserId.values()).filter(Boolean);
    const hasSavedDepartmentMarks = savedPayloads.some(hasDepartmentSharedMarks);
    const hasCurrentCalendar = savedPayloads.some(
      (payload) => !shouldApplyProductionCalendar(payload, productionCalendar)
    );
    if (!hasSavedDepartmentMarks && !hasCurrentCalendar) {
      sharedHoliday = productionCalendar.isHoliday.map(Boolean);
      sharedTransferredOff = productionCalendar.isTransferredOff.map(Boolean);
      sharedShortDay = productionCalendar.isShortDay.map(Boolean);
    }
    finishDataTiming();
    finishRenderTiming = beginPageTiming("render");
    await buildTableCooperatively({
      isCurrent: () => requestId === monthLoadId,
      beforeCommit: async () => {
        const session = await getSession();checkCurrent();
        if (String(session?.user?.id || "") !== String(currentUserId || "")) throw new Error("SESSION_CHANGED");
      },
    });
    checkCurrent();monthDataLoaded = true;
    if (departmentViewOnly) {
      document.querySelectorAll("#matrixBody input.input-hour, #matrixBodyOdyssey input.input-hour").forEach((input) => {
        input.readOnly = true;
        input.tabIndex = -1;
        input.classList.add("cursor-default");
      });
    }
    syncTopTableScrollWidth();
    syncHorizontalScrollState();

    lastSavedSignature = currentSignature();
    resetNotificationBaseline();
    dirtyUserRevisions.clear();
    sharedMarksRevision = 0;
    hasPendingPersonalPush = false;
    dirty = false;
    setSaveStatus(
      departmentViewOnly ? "Только просмотр" : "Сохранено",
      departmentViewOnly ? "busy" : "ok"
    );

    initCurrentDaySelection();
    focusRequestedEmployee();
    setError(null);
    cacheDepartmentTimesheet();
    finishRenderTiming();
    queueAdjacentMonthPrefetch(targetYear, targetMonth, calendarBranch);
    return true;
  } catch (e) {
    if (requestId !== monthLoadId) return false;
    const previous = monthLoadView;
    if (String(e?.message) === "SESSION_CHANGED") {
      clearMatrixSelection();teamStates = [];matrixBody.replaceChildren();matrixBodyOdyssey?.replaceChildren();setMobileEmployee(null);
      teamCountEl.textContent = "0";
    } else if (previous) {
      ({ year, month, daysInMonth, teamStates, sharedHoliday, sharedTransferredOff, sharedShortDay, productionCalendarVersion } = previous);
      monthDataLoaded = previous.loaded;
      if (previous.loaded) buildTable();
      if (dirty && !isTimesheetAutosaveDisabled()) saveTimer = setTimeout(() => void doSaveAll({ notify: false }), 900);
    }
    finishDataTiming("failed");
    finishRenderTiming("failed");
    setSaveStatus("Ошибка загрузки", "err");
    const message = String(e?.message || "");
    setError(
      departmentViewOnly && /list_egais_department_timesheet_view|schema cache|PGRST202/i.test(message)
        ? "В базе нужно запустить supabase-sql/030_egais_department_timesheet_view.sql."
        : message === "SESSION_CHANGED" ? "Аккаунт изменился. Обновите страницу для загрузки своего табеля." : message || "Не удалось загрузить общий табель."
    );
    return false;
  } finally {
    if (requestId === monthLoadId) {
      monthLoadView = null;
      if (shell) { shell.inert = monthLoadInert;shell.classList.remove("is-building");shell.removeAttribute("aria-busy"); }
    }
  }
}

function cacheDepartmentTimesheet() {
  saveOfflineTimesheet({ userId: currentUserId, page: "admin", departmentKey: managedDepartment?.key,
    title: managedDepartment?.name || "Табель отдела", year, month, rows: teamStates });
}

function focusRequestedEmployee() {
  if (!requestedEmployeeId) return;
  const state = teamStates.find((item) => String(item.userId) === requestedEmployeeId);
  if (!state?.labelCell) return;
  state.labelCell.classList.add("member-focus-target");
  requestAnimationFrame(() => {
    state.labelCell.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  });
}

// === Mobile toolbar events ===
mPrevDay?.addEventListener("click", () => setMobileDay(mobileSelectedIdx - 1));
mNextDay?.addEventListener("click", () => setMobileDay(mobileSelectedIdx + 1));

mToday?.addEventListener("click", () => {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() === month) {
    setMobileDay(now.getDate() - 1);
  }
});

mHolidayBtn?.addEventListener("click", () => {
  if (departmentViewOnly) return;
  const idx = mobileSelectedIdx;
  if (idx < 0 || idx >= daysInMonth) return;

  const changed = setSharedDayMark(idx, sharedHoliday[idx] ? null : "holiday");

  updateDayMarkClasses(idx);
  renderSharedSummary();
  recalcAllPeople();
  if (changed) scheduleSave({ shared: true });
  updateMobileToolbar();
});

mTransferredBtn?.addEventListener("click", () => {
  if (departmentViewOnly) return;
  const idx = mobileSelectedIdx;
  if (idx < 0 || idx >= daysInMonth) return;

  const changed = setSharedDayMark(idx, sharedTransferredOff[idx] ? null : "transferred");

  updateDayMarkClasses(idx);
  renderSharedSummary();
  recalcAllPeople();
  if (changed) scheduleSave({ shared: true });
  updateMobileToolbar();
});

mShortBtn?.addEventListener("click", () => {
  if (departmentViewOnly) return;
  const idx = mobileSelectedIdx;
  if (idx < 0 || idx >= daysInMonth) return;

  const changed = setSharedDayMark(idx, sharedShortDay[idx] ? null : "short");

  updateDayMarkClasses(idx);
  renderSharedSummary();
  recalcAllPeople();
  if (changed) scheduleSave({ shared: true });
  updateMobileToolbar();
});

mCommentBtn?.addEventListener("click", () => {
  if (!mobileActiveState) return;
  openStateShiftComment(mobileActiveState, mobileSelectedIdx, mCommentBtn);
});

logoutBtn?.addEventListener("click", async () => {
  try {
    await signOut();
  } finally {
    location.href = "login.html";
  }
});

saveBtn?.addEventListener("click", async () => {
  await doSaveAll({ notify: true });
});

saveSilentBtn?.addEventListener("click", async () => {
  await doSaveAll({ notify: false });
});

clearMonthBtn?.addEventListener("click", () => void clearEntireMonth());

auditLogBtn?.addEventListener("click", openAuditLog);
auditLogCloseBtn?.addEventListener("click", closeAuditLog);
auditLogSearch?.addEventListener("input", () => {
  if (auditLogSearchTimer) clearTimeout(auditLogSearchTimer);
  auditLogSearch.removeAttribute("aria-busy");
  const query = String(auditLogSearch.value || "").trim();
  renderAuditEntries(filterAuditEntries(auditLogEntries, query), query);
  auditLogRequest++;
  if (query.length >= 2) {
    auditLogSearchTimer = setTimeout(() => void searchAuditLog(), 250);
  }
});
auditLogModal?.addEventListener("click", (event) => {
  if (event.target === auditLogModal) closeAuditLog();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !auditLogModal?.classList.contains("hidden")) {
    closeAuditLog();
  }
});

createInviteBtn?.addEventListener("click", async () => {
  await createCurrentDepartmentInvite();
});

copyInviteBtn?.addEventListener("click", async () => {
  const value = String(inviteLinkInput?.value || "").trim();
  if (!value) return;

  try {
    await copyText(value);
    setSaveStatus("Ссылка скопирована", "ok");
  } catch (error) {
    setSaveStatus("Ошибка копирования", "err");
    setError(error?.message || "Не удалось скопировать ссылку.");
  }
});

reloadBtn?.addEventListener("click", async () => {
  clearDepartmentTimesheetMonthCache(year, month);
  await changeDepartmentMonth();
});

tableScrollable?.addEventListener("scroll", () => {
  requestHorizontalScrollStateSync();
}, { passive: true });

topTableScroll?.addEventListener("scroll", () => {
  syncTableScrollFromTop();
}, { passive: true });

tableScrollable?.addEventListener("pointerdown", startTableDrag);
tableScrollable?.addEventListener("pointermove", moveTableDrag);
tableScrollable?.addEventListener("pointerup", endTableDrag);
tableScrollable?.addEventListener("pointercancel", endTableDrag);
tableScrollable?.addEventListener("lostpointercapture", endTableDrag);
tableScrollableOdyssey?.addEventListener("pointerdown", startTableDrag);
tableScrollableOdyssey?.addEventListener("pointermove", moveTableDrag);
tableScrollableOdyssey?.addEventListener("pointerup", endTableDrag);
tableScrollableOdyssey?.addEventListener("pointercancel", endTableDrag);
tableScrollableOdyssey?.addEventListener("lostpointercapture", endTableDrag);

for (const body of matrixBodies) {
  body.addEventListener("focusin", handleMatrixFocusIn);
  body.addEventListener("focusout", handleMatrixFocusOut);
  body.addEventListener("input", handleMatrixInput);
  body.addEventListener("keydown", handleMatrixKeyDown);
  body.addEventListener("pointerdown", startMatrixSelection);
  body.addEventListener("contextmenu", handleShiftCommentContextMenu);
  body.addEventListener("pointerdown", handleShiftCommentPointerDown);
  body.addEventListener("pointerup", clearShiftCommentLongPress);
  body.addEventListener("pointercancel", clearShiftCommentLongPress);
  body.addEventListener("pointermove", handleShiftCommentPointerMove);
  body.addEventListener("dragstart", handleMemberDragStart);
  body.addEventListener("dragover", handleMemberDragOver);
  body.addEventListener("drop", handleMemberDrop);
  body.addEventListener("dragend", clearMemberDragState);
}
window.addEventListener("pointermove", moveMatrixSelection, { passive: false });
window.addEventListener("pointerup", endMatrixSelection);
window.addEventListener("pointercancel", endMatrixSelection);
document.addEventListener("pointerdown", clearMatrixSelectionOutside);
document.addEventListener("keydown", handleMatrixSelectionKeyDown);

async function changeDepartmentMonth() {
  if (monthTransitionPending) return;
  if (dirty && isManualSaveWarningEnabled()) {
    const approved = await confirmDialog({
      title: "Есть несохранённые изменения",
      message: "Перед сменой месяца текущий табель будет сохранён.",
      confirmText: "Сохранить и перейти",
      cancelText: "Остаться",
    });
    if (!approved) {
      yearSelect.value = String(year);
      monthSelect.value = String(month);
      return;
    }
  }
  const nextYear = Number(yearSelect.value);
  const nextMonth = Number(monthSelect.value);
  const previousYear = year;
  const previousMonth = month;
  monthTransitionPending = true;
  const shell = document.querySelector(".admin-shell");
  if (shell) shell.inert = true;
  clearTimeout(saveTimer);
  try {
    await runTimesheetTask(async () => {
      if (dirty) {
        await saveAllNow();
        if (dirty) return;
      }
      if (!(await loadCurrentMonth(nextYear, nextMonth))) {
        year = previousYear;
        month = previousMonth;
        return;
      }
      updateUrlForMonth();
    });
  } finally {
    yearSelect.value = String(year);
    monthSelect.value = String(month);
    monthTransitionPending = false;
    if (shell) shell.inert = false;
  }
}

monthSelect?.addEventListener("change", changeDepartmentMonth);
yearSelect?.addEventListener("change", changeDepartmentMonth);


window.addEventListener("resize", () => {
  if (resizeRaf) return;

  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;

    if (isMobileNow()) {
      setMobileDay(mobileSelectedIdx, { scroll: false });
    } else {
      clearFocusColumn();
    }
    syncTopTableScrollWidth();
  });
});

window.addEventListener("beforeunload", (e) => {
  if (!dirty || !isManualSaveWarningEnabled()) return;
  e.preventDefault();
  e.returnValue = "";
});

(async () => {
  const shell = document.querySelector(".admin-shell");
  if (shell) shell.inert = true;
  monthTransitionPending = true;
  try {
    setError(null);
    const ok = await guardManagedDepartment();
    if (!ok) return;

    startPresenceHeartbeat("Общий табель");

    setFromQueryOrNow();
    fillYearOptions();
    updateUrlForMonth();
    await loadCurrentMonth();
    initCurrentDaySelection();
  } catch (e) {
    setError(e?.message || "Ошибка админки.");
    setSaveStatus("Ошибка", "err");
  } finally {
    monthTransitionPending = false;
    if (shell) shell.inert = false;
  }
})();

