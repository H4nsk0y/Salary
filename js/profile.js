// =========================
// FILE: /profile.js
// =========================
import { requireSession, signOut } from "./auth.js";
import { profileJustCompleted } from './features/installOnboardingModel.js';
import { readableClientError } from "./clientErrorInsights.js";
import { hasDatedPay, hydrateDatedPay, calculateDatedPay } from './features/datedPay.js';
import {
  getMyProfile,
  updateMyProfile,
  listMyTimesheetsByYear,
  listMyTimesheetsBefore,
  getProfilePositionOptions,
  submitDepartmentPositionProposal,
  sendPushNotifications,
  getMyVacationBalance,
  saveMyVacationBalance,
  listDepartmentVacationOverlaps,
  listDepartmentVacationCalendar,
  deleteMyTimesheet,
} from "./db.js";
import { startPresenceHeartbeat } from "./presence.js";
import {
  getProductionCalendarMonth,
  mergeProductionCalendarDefaults,
} from "./productionCalendar.js";
import { validateCustomPositionSelection } from "./profilePosition.js";
import { POSITION_OPTIONS } from "./features/employeeProfileOptions.js";
import { formatEmploymentDateInput, normalizeEmploymentDateInput, bindEmploymentDateCalendar } from "./features/employmentDateCalendar.js";
import { setUiStatus } from "./uiStatus.js";
import {
  parseNumber,
  BONUS_RATE,
  normalizeTaxRate,
  NIGHT_EXTRA_RATE,
  computeSalary,
  computeHolidayExtraGross,
} from "./calc.js";
import { supabase } from "./supabaseClient.js";

import {
  getMissingRequiredProfileFields,
  getMissingRequiredProfileLabels,
  isProfileCompleteForTimesheet,
  normalizeInternalNextUrl,
} from "./profileCompletion.js";

import {
  createMoneyAccessGuard,
  EYE_ICON,
  EYE_OFF_ICON,
  isMoneyProtectionEnabled,
  setRevealButtonState,
} from "./moneyPrivacy.js";
import { confirmDialog } from "./modal.js";
import { bindLogoutConfirmation } from "./features/logoutConfirmation.js";
import { openIdeaDialog } from "./ideaDialog.js?v=20260921-1";
import { beginPageDataRequest, finishPageDataRequest } from "./pageLoader.js";
import { buildDecemberForecast, estimateYearEndReserve, getMonthlyForecastRates, confirmedMonthNet } from "./yearEndReserve.js?v=20261203-4";
import {
  CHATEAU_ALVISA_BRANCH,
  DEFAULT_DAY_HOURS,
  DEFAULT_WEEKLY_HOURS,
  DISMISSED_LEAVE_TYPE,
  FEMALE_DAY_HOURS,
  getBaseDayHoursByProfile,
  getWeeklyHoursByProfile,
  normalizeLeaveTypeLegacy,
  normalizeWeeklyHours,
  REDUCED_WEEKLY_HOURS,
} from "./features/timesheetValues.js";
import {
  diffCalendarInclusive,
  formatEmploymentDuration,
  parseProfileDate,
} from "./features/employmentDuration.js";
import {
  buildVacationPlan,
  formatLocalDate,
  projectVacationBalance,
} from "./vacationPlanner.js";

document.body.classList.add("is-loaded");

const OVERTIME_LIMIT_DEFAULT_YEAR = 120;
const SHORT_DAY_REDUCTION_HOURS = 1;
const HAZARD_POSITION_RATE = 0.04;
let BASE_DAY_HOURS = DEFAULT_DAY_HOURS;

let currentProfile = null;

const logoutBtn = document.getElementById("logoutBtn");
const ownerLink = document.getElementById("ownerLink");

const statusPill = document.getElementById("statusPill");
const errorBox = document.getElementById("errorBox");

const avatarImg = document.getElementById("avatarImg");
const avatarFallback = document.getElementById("avatarFallback");
const displayNameEl = document.getElementById("displayName");
const displayNamePrimaryEl = document.getElementById("displayNamePrimary");
const displayNamePatronymicEl = document.getElementById("displayNamePatronymic");

const displayNameInput = document.getElementById("displayNameInput");
const positionSelect = document.getElementById("positionSelect");
const positionLockHint = document.getElementById("positionLockHint");
const okladInput = document.getElementById("okladInput");
const taxRateInput = document.getElementById("taxRateInput");
const genderSelect = document.getElementById("genderSelect");
const branchSelect = document.getElementById("branchSelect");
const weeklyHoursSelect = document.getElementById("weeklyHoursSelect");
const employmentDateInput = document.getElementById("employmentDateInput");
const customPositionOverlay = document.getElementById("customPositionOverlay");
const customPositionCloseBtn = document.getElementById("customPositionCloseBtn");
const customPositionDepartmentSelect = document.getElementById("customPositionDepartmentSelect");
const customPositionInput = document.getElementById("customPositionInput");
const customPositionError = document.getElementById("customPositionError");
const missingDepartmentBtn = document.getElementById("missingDepartmentBtn");
const customPositionSaveBtn = document.getElementById("customPositionSaveBtn");
const suggestPositionBtn = document.getElementById("suggestPositionBtn");
const positionCatalogHint = document.getElementById("positionCatalogHint");
const okladPeekBtnInitial = document.getElementById("okladInputPeekBtn");
const saveProfileBtn = document.getElementById("saveProfileBtn");
const refreshBtn = document.getElementById("refreshBtn");

const yearSelect = document.getElementById("yearSelect");
const overtimeYearEl = document.getElementById("overtimeYear");
const overtimeRemainingEl = document.getElementById("overtimeRemaining");
const overtimeAdjustmentEl = document.getElementById("overtimeAdjustment");
const yearNetIncomeEl = document.getElementById("yearNetIncome");
const yearTaxPaidEl = document.getElementById("yearTaxPaid");
const timesheetsList = document.getElementById("timesheetsList");

const overtimeBarFill = document.getElementById("overtimeBarFill");
const overtimeBarText = document.getElementById("overtimeBarText");
const overtimeLimitLabel = document.getElementById("overtimeLimitLabel");
const overtimeLimitNote = document.getElementById("overtimeLimitNote");

const vacationBalanceInput = document.getElementById("vacationBalanceInput");
const vacationAnnualDaysInput = document.getElementById("vacationAnnualDaysInput");
const vacationBalanceSaveBtn = document.getElementById("vacationBalanceSaveBtn");
const vacationBalanceStatus = document.getElementById("vacationBalanceStatus");
const vacationStartInput = document.getElementById("vacationStartInput");
const vacationDaysInput = document.getElementById("vacationDaysInput");
const vacationCalculateBtn = document.getElementById("vacationCalculateBtn");
const vacationResult = document.getElementById("vacationResult");
const vacationPeriodResult = document.getElementById("vacationPeriodResult");
const vacationReturnResult = document.getElementById("vacationReturnResult");
const vacationHolidaysResult = document.getElementById("vacationHolidaysResult");
const vacationRemainingResult = document.getElementById("vacationRemainingResult");
const vacationPayResult = document.getElementById("vacationPayResult");
const vacationOverlapsList = document.getElementById("vacationOverlapsList");
const vacationCalendarBtn = document.getElementById("vacationCalendarBtn");
const vacationCalendarOverlay = document.getElementById("vacationCalendarOverlay");
const vacationCalendarCloseBtn = document.getElementById("vacationCalendarCloseBtn");
const vacationCalendarPrevBtn = document.getElementById("vacationCalendarPrevBtn");
const vacationCalendarNextBtn = document.getElementById("vacationCalendarNextBtn");
const vacationCalendarYear = document.getElementById("vacationCalendarYear");
const vacationCalendarStatus = document.getElementById("vacationCalendarStatus");
const vacationCalendarGrid = document.getElementById("vacationCalendarGrid");
const vacationCalendarDetail = document.getElementById("vacationCalendarDetail");

/* Avatar DOM */
const avatarFileInput = document.getElementById("avatarFileInput");
const avatarUploadBtn = document.getElementById("avatarUploadBtn");
const avatarRemoveBtn = document.getElementById("avatarRemoveBtn");
const avatarHint = document.getElementById("avatarHint");

const displayNameLabel = document.querySelector('label[for="displayNameInput"]');
const positionLabel = document.querySelector('label[for="positionSelect"]');
const genderLabel = document.querySelector('label[for="genderSelect"]');
const branchLabel = document.querySelector('label[for="branchSelect"]');
const employmentDateLabel = document.querySelector('label[for="employmentDateInput"]');
const okladLabel = document.querySelector('label[for="okladInput"]');

const profileRequiredNotice = document.getElementById("profileRequiredNotice");
const profileRequiredNoticeTitle = document.getElementById("profileRequiredNoticeTitle");
const profileRequiredNoticeText = document.getElementById("profileRequiredNoticeText");
const profileRequiredNoticeBackLink = document.getElementById("profileRequiredNoticeBackLink");

const PROFILE_AUTOFILL_ATTRS = {
  autocomplete: "off",
  autocorrect: "off",
  autocapitalize: "off",
  spellcheck: "false",
  "data-lpignore": "true",
  "data-1p-ignore": "true",
  "data-form-type": "other",
};

const pageParams = new URLSearchParams(window.location.search);
const mustCompleteProfile = pageParams.get("completeProfile") === "1";
const nextAfterProfile = normalizeInternalNextUrl(pageParams.get("next"), "table.html");

/* ===== Avatar upload settings ===== */
const AVATAR_BUCKET = "avatars";
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const monthNamesShort = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];

const positionLabels = new Map(POSITION_OPTIONS);
let positionCatalog = null;

const BRANCH_VALUES = new Set([
  "",
  "chateau_alvisa",
  "alvisa_whisky",
  "alvisa_beverage",
  "alvisa_whisky_distillery",
  "kin_wine_cognac_factory",
  "contract_odyssey",
]);

let loadedYear = new Date().getFullYear();
let payloadByMonth = new Map();

let vacationBalanceSnapshot = null;
let vacationCalendarActiveYear = new Date().getFullYear();
let vacationCalendarRequestId = 0;
let vacationCalendarModulePromise = null;

let ensureProfileMoneyAccess = async () => true;
let okladVisible = true;
let yearMoneyVisible = true;
let yearNetIncomeText = "—";
let yearTaxPaidText = "—";
let okladPeekBtn = null;
let profileYearPeekBtn = null;
let profileFieldsTouched = false;

function getProfileAutofillFields() {
  return [
    displayNameInput,
    positionSelect,
    genderSelect,
    branchSelect,
    weeklyHoursSelect,
    employmentDateInput,
    okladInput,
    taxRateInput,
  ].filter(Boolean);
}

function hardenProfileAutofill() {
  for (const field of getProfileAutofillFields()) {
    for (const [key, value] of Object.entries(PROFILE_AUTOFILL_ATTRS)) {
      field.setAttribute(key, value);
    }
  }

  if (okladInput) {
    okladInput.type = "text";
  }
}

function getExpectedProfileFieldValues(profile) {
  return {
    displayName: profile?.display_name ?? "",
    position: profile?.position ?? "",
    gender: profile?.gender ?? "",
    branch: profile?.branch ?? "",
    weeklyHours: String(normalizeWeeklyHours(profile?.weekly_hours) ?? DEFAULT_WEEKLY_HOURS),
    employmentDate: formatEmploymentDateInput(profile?.employment_date),
    oklad: profile?.oklad != null ? String(profile.oklad) : "",
    taxRate: String(Number((normalizeTaxRate(profile?.tax_rate) * 100).toFixed(4))),
  };
}

function applyExpectedProfileFieldValues(values) {
  if (displayNameInput) displayNameInput.value = values.displayName;
  if (positionSelect) positionSelect.value = values.position;
  if (genderSelect) genderSelect.value = values.gender;
  if (branchSelect) branchSelect.value = values.branch;
  if (weeklyHoursSelect) weeklyHoursSelect.value = values.weeklyHours;
  updateEffectiveWeeklyNorm();
  if (employmentDateInput) {
    employmentDateInput.value = values.employmentDate;
    updateEmploymentDateHint();
  }
  if (okladInput) okladInput.value = values.oklad;
  if (taxRateInput) taxRateInput.value = values.taxRate;
  syncUnsavedProfileFields();
}

function syncUnsavedProfileFields() {
  if (!currentProfile) return false;
  const expected = getExpectedProfileFieldValues(currentProfile);
  const fields = { displayName:displayNameInput,position:positionSelect,gender:genderSelect,branch:branchSelect,
    weeklyHours:weeklyHoursSelect,employmentDate:employmentDateInput,oklad:okladInput,taxRate:taxRateInput };
  let dirty = false;
  for (const [key, field] of Object.entries(fields)) {
    if (!field) continue;
    const changed = !field.disabled && String(field.value) !== String(expected[key]);
    field.classList.toggle('is-unsaved', changed);
    if (changed) dirty = true;
  }
  return dirty;
}

function renderPositionCatalog(position) {
  positionSelect.replaceChildren(new Option("Не выбрана", ""));
  const departments = positionCatalog?.departments ?? [];
  const positions = positionCatalog?.positions ?? [];
  for (const department of departments) {
    const group = positionCatalog.department_key ? positionSelect : document.createElement("optgroup");
    if (group !== positionSelect) group.label = department.label;
    for (const item of positions.filter((item) => item.department_key === department.key)) {
      group.append(new Option(item.label, item.value));
    }
    if (group !== positionSelect && group.childElementCount) positionSelect.append(group);
  }
  if (position && !Array.from(positionSelect.options).some((option) => option.value === position)) {
    const current = new Option(`Текущая: ${positionLabels.get(position) || position}`, position);
    current.disabled = true;
    positionSelect.append(current);
  }
  if (positionCatalog?.department_key && position) positionSelect.options[0].disabled = true;
  positionSelect.value = position || "";
  if (suggestPositionBtn) suggestPositionBtn.disabled = !departments.length;
  if (positionCatalogHint) {
    positionCatalogHint.textContent = positionCatalog ? "" : "Не удалось загрузить список должностей. Остальные поля можно сохранить.";
    positionCatalogHint.classList.toggle("hidden", Boolean(positionCatalog));
  }
}

function setCustomPositionError(message = "") {
  if (customPositionError) customPositionError.textContent = message;
}

function closeCustomPositionModal() {
  customPositionOverlay?.classList.add("hidden");
  document.body.classList.remove("modal-open");
  setCustomPositionError();
  suggestPositionBtn?.focus();
}

function openCustomPositionModal() {
  if (!customPositionOverlay || !positionCatalog?.departments?.length) return;
  const departmentKey = positionCatalog.department_key || "";
  customPositionDepartmentSelect.replaceChildren(new Option("Выберите отдел", ""));
  for (const department of positionCatalog.departments) {
    customPositionDepartmentSelect.add(new Option(department.label, department.key));
  }
  customPositionDepartmentSelect.value = departmentKey;
  customPositionDepartmentSelect.disabled = Boolean(departmentKey);
  if (missingDepartmentBtn) missingDepartmentBtn.hidden = Boolean(departmentKey);
  customPositionInput.value = "";
  setCustomPositionError();
  customPositionOverlay.classList.remove("hidden");
  document.body.classList.add("modal-open");
  (departmentKey ? customPositionInput : customPositionDepartmentSelect).focus();
}

async function saveCustomPosition() {
  if (!positionCatalog || customPositionSaveBtn.disabled) return;
  const result = validateCustomPositionSelection({
    department: customPositionDepartmentSelect.value,
    position: customPositionInput.value,
    allowedDepartments: positionCatalog.departments.map((department) => department.key),
  });
  if (!result.ok) {
    setCustomPositionError(result.message);
    (result.field === "department" ? customPositionDepartmentSelect : customPositionInput).focus();
    return;
  }
  customPositionSaveBtn.disabled = true;
  try {
    await submitDepartmentPositionProposal(result.department, result.position);
    void sendPushNotifications({ type: "project_idea_submitted" }).catch(() => {});
    closeCustomPositionModal();
    setStatus("Предложение отправлено", "ok");
  } catch (error) {
    const messages = {
      POSITION_NOT_ALLOWED: "Можно предложить должность только для своего отдела.",
      POSITION_ALREADY_AVAILABLE: "Такая должность уже есть в списке.",
      POSITION_PROPOSAL_PENDING: "Вы уже отправляли такое предложение. Оно ожидает рассмотрения.",
      INVALID_POSITION_NAME: "Проверьте название должности.",
      IDEA_RATE_LIMIT: "На сегодня достигнут лимит предложений.",
    };
    setCustomPositionError(messages[error?.message] || "Не удалось отправить предложение. Попробуйте ещё раз.");
  } finally {
    customPositionSaveBtn.disabled = false;
  }
}

function updateEmploymentDateHint() {
  if (!employmentDateInput) return;

  const startDate = parseProfileDate(normalizeEmploymentDateInput(employmentDateInput.value));
  if (!startDate) {
    employmentDateInput.title = "Выберите дату трудоустройства, чтобы увидеть стаж в АЛВИСА.";
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (startDate > today) {
    employmentDateInput.title = "Дата трудоустройства еще не наступила.";
    return;
  }

  const duration = diffCalendarInclusive(startDate, today);
  employmentDateInput.title = `Вы работаете в АЛВИСА уже ${formatEmploymentDuration(duration)}.`;
}

function guardProfileFieldsAgainstLateAutofill(profile) {
  const expected = getExpectedProfileFieldValues(profile);
  const restore = () => {
    if (profileFieldsTouched) return;
    applyExpectedProfileFieldValues(expected);
  };

  requestAnimationFrame(restore);
  window.setTimeout(restore, 80);
  window.setTimeout(restore, 300);
  window.setTimeout(restore, 900);
}

function markProfileFieldsTouched() {
  profileFieldsTouched = true;
}

function markProfileTextInputTouched(event) {
  if (event?.inputType === "insertReplacementText") return;
  markProfileFieldsTouched();
}

function replaceElementWithClone(el) {
  if (!el) return null;
  const clone = el.cloneNode(true);
  el.replaceWith(clone);
  return clone;
}

function ensureProfileYearPeekButton() {
  const card = yearNetIncomeEl?.closest(".glass-card");
  if (!card) return null;

  let btn = card.querySelector("#profileYearPeekBtn");
  if (btn) return btn;

  card.classList.add("relative");

  btn = document.createElement("button");
  btn.id = "profileYearPeekBtn";
  btn.type = "button";
  btn.className =
    "absolute right-4 top-4 inline-flex items-center gap-2 rounded-2xl bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-white/10";
  btn.innerHTML = `${EYE_ICON}<span>Показать</span>`;

  card.appendChild(btn);
  return btn;
}

function applyProfileOkladVisibility() {
  if (!okladInput) return;
  okladInput.type = "text";
  okladInput.classList.toggle("profile-money-masked", !okladVisible);

  if (!okladPeekBtn) return;
  okladPeekBtn.innerHTML = okladVisible ? EYE_OFF_ICON : EYE_ICON;
  okladPeekBtn.setAttribute("aria-label", okladVisible ? "Скрыть оклад" : "Показать оклад");
}

function applyProfileYearVisibility() {
  if (yearNetIncomeEl) {
    yearNetIncomeEl.textContent = yearMoneyVisible ? yearNetIncomeText : "••••••";
  }
  if (yearTaxPaidEl) {
    yearTaxPaidEl.textContent = yearMoneyVisible ? yearTaxPaidText : "••••••";
  }

  if (!profileYearPeekBtn) return;

  const textEl = profileYearPeekBtn.querySelector("span");
  setRevealButtonState({
    hidden: !yearMoneyVisible,
    button: profileYearPeekBtn,
    textEl,
    iconEl: profileYearPeekBtn,
    showText: "Показать",
    hideText: "Скрыть",
    showAria: "Показать итоги за год",
    hideAria: "Скрыть итоги за год",
  });

  profileYearPeekBtn.innerHTML = `${yearMoneyVisible ? EYE_OFF_ICON : EYE_ICON}<span>${yearMoneyVisible ? "Скрыть" : "Показать"}</span>`;
}

function syncProfileMoneyUi() {
  const protectedMoney = isMoneyProtectionEnabled(currentProfile);

  if (!protectedMoney) {
    okladVisible = true;
    yearMoneyVisible = true;
  }

  applyProfileOkladVisibility();
  applyProfileYearVisibility();
}

function setupProfileMoneyControls() {
  okladPeekBtn = replaceElementWithClone(okladPeekBtnInitial);
  profileYearPeekBtn = ensureProfileYearPeekButton();

  okladPeekBtn?.addEventListener("click", async (e) => {
    e.preventDefault();

    if (!okladVisible && isMoneyProtectionEnabled(currentProfile)) {
      const ok = await ensureProfileMoneyAccess();
      if (!ok) return;
    }

    okladVisible = !okladVisible;
    applyProfileOkladVisibility();
  });

  profileYearPeekBtn?.addEventListener("click", async () => {
    if (!yearMoneyVisible && isMoneyProtectionEnabled(currentProfile)) {
      const ok = await ensureProfileMoneyAccess();
      if (!ok) return;
    }

    yearMoneyVisible = !yearMoneyVisible;
    applyProfileYearVisibility();
  });

  syncProfileMoneyUi();
}

function requireDom(el, name) {
  if (el) return true;
  setError(`Ошибка верстки профиля: не найден элемент "${name}". Проверь id в profile.html`);
  setStatus("Ошибка верстки", "err");
  return false;
}

function setStatus(text, tone = "neutral") {
  setUiStatus(statusPill, text, tone, { accent: "ring" });
}

function setError(msg) {
  msg = readableClientError(msg);
  if (!errorBox) return;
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

function isWeekendByIndex(y, m, dayIndex0) {
  const d = new Date(y, m, dayIndex0 + 1).getDay();
  return d === 0 || d === 6;
}

function safeNum(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

function sum(arr) {
  if (!Array.isArray(arr)) return 0;
  return arr.reduce((a, b) => a + (Number.isFinite(Number(b)) ? Number(b) : 0), 0);
}

function formatHoursSigned(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n).toFixed(1);
  if (n > 0.0001) return `+${abs} ч`;
  if (n < -0.0001) return `−${abs} ч`;
  return "0.0 ч";
}

function formatHoursPlain(h) {
  const n = Number(h);
  if (!Number.isFinite(n)) return "—";
  return `${n.toFixed(1)} ч`;
}

function formatMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${n.toLocaleString("ru-RU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })} ₽`;
}

function isTimesheetMonthStarted(year, month, now = new Date()) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m)) return false;
  if (m < 0 || m > 11) return false;

  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();

  return y < currentYear || (y === currentYear && m <= currentMonth);
}

function normalizeMoneyNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

function updateEffectiveWeeklyNorm() {
  const hint = document.getElementById('effectiveWeeklyNorm');
  if (!hint) return;
  const selected = { gender: genderSelect?.value, branch: branchSelect?.value, weekly_hours: weeklyHoursSelect?.value };
  const week = getWeeklyHoursByProfile(selected);
  const day = getBaseDayHoursByProfile(selected);
  hint.textContent = `Расчётная норма: ${week} ч в неделю · ${new Intl.NumberFormat('ru-RU').format(day)} ч в рабочий день.`;
}

function resolveBaseDayHoursForPayload(payload, profile = currentProfile) {
  if (normalizeWeeklyHours(profile?.weekly_hours) !== null) {
    return getBaseDayHoursByProfile(profile);
  }

  const snapshotBase = Number(payload?.normSnapshot?.baseDayHours);
  if (Number.isFinite(snapshotBase) && snapshotBase > 0) return snapshotBase;

  const snapshotWeekly = normalizeWeeklyHours(payload?.normSnapshot?.weeklyHours);
  if (snapshotWeekly && snapshotWeekly !== DEFAULT_WEEKLY_HOURS) return snapshotWeekly / 5;

  return getBaseDayHoursByProfile(profile);
}

function getHazardRateByPosition(position) {
  const p = String(position ?? "").trim().toLowerCase();
  if (p === "loader" || p === "грузчик") return HAZARD_POSITION_RATE;
  return 0;
}

function normalizeMoneySnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;

  const okladSnapshot = Number(raw.okladSnapshot);
  if (!(Number.isFinite(okladSnapshot) && okladSnapshot > 0)) return null;

  const hazardRateSnapshot = Number.isFinite(Number(raw.hazardRateSnapshot))
    ? Number(Number(raw.hazardRateSnapshot).toFixed(4))
    : Number.isFinite(Number(raw.hazardRate))
      ? Number(Number(raw.hazardRate).toFixed(4))
      : 0;

  const effectiveRaw = Number(raw.effectiveOkladSnapshot);
  const effectiveOkladSnapshot =
    Number.isFinite(effectiveRaw) && effectiveRaw > 0
      ? Number(effectiveRaw.toFixed(2))
      : Number((okladSnapshot * (1 + hazardRateSnapshot)).toFixed(2));

  return {
    okladSnapshot: Number(okladSnapshot.toFixed(2)),
    hazardRateSnapshot,
    effectiveOkladSnapshot,
  };
}

function resolveMoneySnapshotFromPayload(payload, profile) {
  const direct = normalizeMoneySnapshot(payload?.moneySnapshot);
  if (direct) return direct;

  const calc = payload?.paySummary?.calculated;
  const fromNewCalculated = normalizeMoneySnapshot({
    okladSnapshot: calc?.okladSnapshot,
    hazardRateSnapshot: calc?.hazardRate,
    effectiveOkladSnapshot: calc?.effectiveOkladSnapshot,
  });
  if (fromNewCalculated) return fromNewCalculated;

  const legacyFlat = payload?.paySummary;
  const fromLegacyFlat = normalizeMoneySnapshot({
    okladSnapshot: legacyFlat?.okladSnapshot,
    hazardRateSnapshot: legacyFlat?.hazardRate,
    effectiveOkladSnapshot: legacyFlat?.effectiveOkladSnapshot,
  });
  if (fromLegacyFlat) return fromLegacyFlat;

  const profileOklad = Number(profile?.oklad);
  if (Number.isFinite(profileOklad) && profileOklad > 0) {
    const hazardRateSnapshot = getHazardRateByPosition(profile?.position);
    return {
      okladSnapshot: Number(profileOklad.toFixed(2)),
      hazardRateSnapshot: Number(hazardRateSnapshot.toFixed(4)),
      effectiveOkladSnapshot: Number((profileOklad * (1 + hazardRateSnapshot)).toFixed(2)),
    };
  }

  return null;
}

function cloneCalculatedSummary(calculated) {
  if (!calculated || typeof calculated !== "object") return null;
  return {
    taxRate: normalizeTaxRate(calculated.taxRate),
    net: normalizeMoneyNumber(calculated.net),
    tax: normalizeMoneyNumber(calculated.tax),
    gross: normalizeMoneyNumber(calculated.gross),
    advance: normalizeMoneyNumber(calculated.advance),
    remaining: normalizeMoneyNumber(calculated.remaining),
    okladSnapshot: normalizeMoneyNumber(calculated.okladSnapshot),
    effectiveOkladSnapshot: normalizeMoneyNumber(calculated.effectiveOkladSnapshot),
    hazardRate: Number.isFinite(Number(calculated.hazardRate)) ? Number(Number(calculated.hazardRate).toFixed(4)) : 0,
    monthNorm: Number.isFinite(Number(calculated.monthNorm)) ? Number(Number(calculated.monthNorm).toFixed(2)) : null,
    personalNorm: Number.isFinite(Number(calculated.personalNorm)) ? Number(Number(calculated.personalNorm).toFixed(2)) : null,
    workedHours: Number.isFinite(Number(calculated.workedHours)) ? Number(Number(calculated.workedHours).toFixed(2)) : null,
    workedDayHours: Number.isFinite(Number(calculated.workedDayHours)) ? Number(Number(calculated.workedDayHours).toFixed(2)) : null,
    workedNightHours: Number.isFinite(Number(calculated.workedNightHours)) ? Number(Number(calculated.workedNightHours).toFixed(2)) : null,
  };
}

function createEmptyActualSummary() {
  return {
    net: null,
    advance: null,
    remaining: null,
    paidLeaveNet: null,
    paidLeaveTax: null,
    confirmedAt: null,
    confirmedCalculatedSignature: null,
  };
}

function cloneActualSummary(actual) {
  const src = actual && typeof actual === "object" ? actual : createEmptyActualSummary();
  return {
    net: normalizeMoneyNumber(src.net),
    advance: normalizeMoneyNumber(src.advance),
    remaining: normalizeMoneyNumber(src.remaining),
    paidLeaveNet: normalizeMoneyNumber(src.paidLeaveNet),
    paidLeaveTax: normalizeMoneyNumber(src.paidLeaveTax),
    confirmedAt: src.confirmedAt ? String(src.confirmedAt) : null,
    confirmedCalculatedSignature: src.confirmedCalculatedSignature ? String(src.confirmedCalculatedSignature) : null,
  };
}

function normalizeStoredPaySummary(raw) {
  if (!raw || typeof raw !== "object") {
    return {
      calculated: null,
      actual: createEmptyActualSummary(),
      status: "draft",
    };
  }

  if ("calculated" in raw || "actual" in raw || "status" in raw) {
    return {
      calculated: cloneCalculatedSummary(raw.calculated),
      actual: cloneActualSummary(raw.actual),
      status: typeof raw.status === "string" ? raw.status : "draft",
    };
  }

  return {
    calculated: cloneCalculatedSummary({
      net: raw.net,
      tax: raw.tax,
      gross: raw.gross,
      advance: raw.advance,
      remaining: raw.remaining,
      okladSnapshot: raw.okladSnapshot,
      effectiveOkladSnapshot: raw.effectiveOkladSnapshot,
      hazardRate: raw.hazardRate,
      monthNorm: raw.monthNorm,
      personalNorm: raw.personalNorm,
      workedHours: raw.workedHours,
      workedDayHours: raw.workedDayHours,
      workedNightHours: raw.workedNightHours,
    }),
    actual: createEmptyActualSummary(),
    status: "draft",
  };
}

function hasAnyActualValues(actual) {
  if (!actual) return false;
  return [
    actual.net,
    actual.advance,
    actual.remaining,
    actual.paidLeaveNet,
    actual.paidLeaveTax,
  ].some((x) => Number.isFinite(Number(x)));
}

function hasConfirmedActual(actual) {
  return Boolean(actual?.confirmedAt) && hasAnyActualValues(actual);
}

function getTimesheetMoneyState(payload) {
  const paySummary = normalizeStoredPaySummary(payload?.paySummary);
  const actual = paySummary.actual;
  const calculated = paySummary.calculated;
  const confirmed = hasConfirmedActual(actual);

  return {
    paySummary,
    actual,
    calculated,
    confirmed,
    status:
      confirmed
        ? (typeof paySummary.status === "string" ? paySummary.status : "actual_confirmed")
        : (typeof paySummary.status === "string" ? paySummary.status : "draft"),
  };
}

function getTimesheetActualSummaryLabel(payload) {
  const money = getTimesheetMoneyState(payload);

  if (!hasAnyActualValues(money.actual)) return null;
  if (!money.confirmed) {
    return { text: "Черновик факта", tone: "neutral" };
  }
  if (money.status === "changed_after_confirm") {
    return { text: "Факт + изменения", tone: "warn" };
  }
  return { text: "Факт подтверждён", tone: "ok" };
}

function setRequiredLabelState(labelEl, required) {
  if (!labelEl) return;
  if (!labelEl.dataset.baseText) {
    labelEl.dataset.baseText = labelEl.textContent.trim();
  }

  labelEl.textContent = required
    ? `${labelEl.dataset.baseText} — обязательно`
    : labelEl.dataset.baseText;

  labelEl.classList.toggle("text-rose-200", required);
}

function clearFieldHighlightStyles(fieldEl) {
  if (!fieldEl) return;
  fieldEl.classList.remove("required-missing-field");
  fieldEl.style.borderColor = "";
  fieldEl.style.boxShadow = "";
  fieldEl.style.background = "";
}

function applyFieldHighlightStyles(fieldEl) {
  if (!fieldEl) return;
  fieldEl.classList.add("required-missing-field");
  fieldEl.style.borderColor = "rgba(251, 113, 133, 0.70)";
  fieldEl.style.boxShadow =
    "0 0 0 2px rgba(251, 113, 133, 0.22), 0 10px 30px -20px rgba(251, 113, 133, 0.45)";
  fieldEl.style.background = "rgba(190, 24, 93, 0.08)";
}

function clearRequiredFieldHighlights() {
  const items = [
    [displayNameInput, displayNameLabel],
    [positionSelect, positionLabel],
    [genderSelect, genderLabel],
    [branchSelect, branchLabel],
    [employmentDateInput, employmentDateLabel],
    [okladInput, okladLabel],
  ];

  for (const [fieldEl, labelEl] of items) {
    clearFieldHighlightStyles(fieldEl);
    setRequiredLabelState(labelEl, false);
  }
}

function applyRequiredFieldHighlights(profile) {
  clearRequiredFieldHighlights();

  const missing = new Set(getMissingRequiredProfileFields(profile));
  const config = {
    display_name: [displayNameInput, displayNameLabel],
    position: [positionSelect, positionLabel],
    gender: [genderSelect, genderLabel],
    branch: [branchSelect, branchLabel],
    employment_date: [employmentDateInput, employmentDateLabel],
    oklad: [okladInput, okladLabel],
  };

  for (const [key, [fieldEl, labelEl]] of Object.entries(config)) {
    const required = missing.has(key);
    setRequiredLabelState(labelEl, required);

    if (required) {
      applyFieldHighlightStyles(fieldEl);
    }
  }

  return [...missing];
}

function renderProfileRequiredNotice(profile) {
  const missingLabels = getMissingRequiredProfileLabels(profile);

  if (!profileRequiredNotice || !profileRequiredNoticeTitle || !profileRequiredNoticeText) {
    return missingLabels;
  }

  profileRequiredNotice.classList.remove(
    "hidden",
    "notice-warning",
    "notice-success"
  );

  if (!missingLabels.length) {
    if (!mustCompleteProfile) {
      profileRequiredNotice.classList.add("hidden");
      profileRequiredNoticeBackLink?.classList.add("hidden");
      return missingLabels;
    }

    profileRequiredNotice.classList.add("notice-success");
    profileRequiredNoticeTitle.textContent = "Профиль заполнен";
    profileRequiredNoticeText.textContent = "Все обязательные поля заполнены. Теперь можно вернуться в табель.";

    if (profileRequiredNoticeBackLink) {
      profileRequiredNoticeBackLink.href = nextAfterProfile;
      profileRequiredNoticeBackLink.textContent = "Вернуться в табель";
      profileRequiredNoticeBackLink.classList.remove("hidden");
    }

    return missingLabels;
  }

  profileRequiredNotice.classList.add("notice-warning");
  profileRequiredNoticeTitle.textContent = mustCompleteProfile
    ? "Табель недоступен, пока профиль не заполнен"
    : "Профиль заполнен не полностью";
  profileRequiredNoticeText.textContent = mustCompleteProfile
    ? `Чтобы открыть табель, заполните и сохраните обязательные поля: ${missingLabels.join(", ")}.`
    : `Для корректной работы табеля заполните обязательные поля: ${missingLabels.join(", ")}.`;

  profileRequiredNoticeBackLink?.classList.add("hidden");
  return missingLabels;
}

function focusFirstMissingRequiredField(profile) {
  const missing = getMissingRequiredProfileFields(profile);
  if (!missing.length) return;

  const fieldMap = {
    display_name: displayNameInput,
    position: positionSelect,
    gender: genderSelect,
    branch: branchSelect,
    employment_date: employmentDateInput,
    oklad: okladInput,
  };

  const target = fieldMap[missing[0]];
  if (!target) return;

  requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.focus();
    if (typeof target.select === "function" && target.tagName === "INPUT") {
      target.select();
    }
  });
}

function computeCalendarNormFromPayload(payload, baseDayHours) {
  if (!payload || typeof payload !== "object") return 0;

  const y = safeNum(payload.year);
  const m = safeNum(payload.month);
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const isHoliday = Array.isArray(payload.isHoliday) ? payload.isHoliday : new Array(daysInMonth).fill(false);
  const isTransferredOff = Array.isArray(payload.isTransferredOff) ? payload.isTransferredOff : new Array(daysInMonth).fill(false);
  const isShortDay = Array.isArray(payload.isShortDay) ? payload.isShortDay : new Array(daysInMonth).fill(false);

  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;

  for (let i = 0; i < daysInMonth; i++) {
    if (isWeekendByIndex(y, m, i)) continue;
    weekdays++;

    if (isHoliday[i]) holidayWeekdays++;
    else if (isTransferredOff[i]) transferredWeekdays++;
    else if (isShortDay[i]) shortWeekdays++;
  }

  return (
    weekdays * baseDayHours -
    holidayWeekdays * baseDayHours -
    transferredWeekdays * baseDayHours -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS
  );
}

function getPayloadNormHoursForDay({
  y,
  m,
  index,
  baseDayHours,
  isHoliday,
  isTransferredOff,
  isShortDay,
}) {
  if (isWeekendByIndex(y, m, index)) return 0;
  if (isHoliday[index] || isTransferredOff[index]) return 0;
  return Math.max(0, baseDayHours - (isShortDay[index] ? SHORT_DAY_REDUCTION_HOURS : 0));
}

function getHolidayWorkedTotalsFromPayload(payload) {
  if (!payload || typeof payload !== "object") return { hDay: 0, hNight: 0 };

  const y = safeNum(payload.year);
  const m = safeNum(payload.month);
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const isHoliday = Array.isArray(payload.isHoliday) ? payload.isHoliday : new Array(daysInMonth).fill(false);
  const leaveType = Array.isArray(payload.leaveType) ? payload.leaveType : new Array(daysInMonth).fill(null);
  const dayHours = Array.isArray(payload.dayHours) ? payload.dayHours : new Array(daysInMonth).fill(0);
  const nightHours = Array.isArray(payload.nightHours) ? payload.nightHours : new Array(daysInMonth).fill(0);

  let hDay = 0;
  let hNight = 0;

  for (let i = 0; i < daysInMonth; i++) {
    if (!isHoliday[i]) continue;
    if (normalizeLeaveTypeLegacy(leaveType[i])) continue;
    hDay += Number(dayHours[i]) || 0;
    hNight += Number(nightHours[i]) || 0;
  }

  return { hDay, hNight };
}

function resolveMoneySummaryFromPayload(payload, profile) {
  if (!payload || typeof payload !== "object") {
    return { net: 0, tax: 0 };
  }

  const moneyState = getTimesheetMoneyState(payload);
  const actual = moneyState.actual;
  const calculated = moneyState.calculated;

  if (moneyState.confirmed) {
    const baseNet =
      Number.isFinite(Number(actual.net))
        ? Number(actual.net)
        : Number.isFinite(Number(calculated?.net))
          ? Number(calculated.net)
          : 0;

    const paidLeaveNet =
      Number.isFinite(Number(actual.paidLeaveNet))
        ? Number(actual.paidLeaveNet)
        : 0;

    const calculatedTax =
      Number.isFinite(Number(calculated?.tax))
        ? Number(calculated.tax)
        : Number.isFinite(Number(payload?.paySummary?.tax))
          ? Number(payload.paySummary.tax)
          : 0;

    const taxOverride =
      Number.isFinite(Number(actual.paidLeaveTax))
        ? Number(actual.paidLeaveTax)
        : null;

    return {
      net: baseNet + paidLeaveNet,
      tax: taxOverride !== null ? taxOverride : calculatedTax,
    };
  }

  if (hasDatedPay(payload)) {
    const dated = calculateDatedPay(payload, profile);
    return { net: dated?.net ?? 0, tax: dated?.tax ?? 0 };
  }

  const holidayHours = getHolidayWorkedTotalsFromPayload(payload);
  const repriceHolidays = holidayHours.hDay + holidayHours.hNight > 0;
  if (!repriceHolidays && (Number.isFinite(Number(calculated?.net)) || Number.isFinite(Number(calculated?.tax)))) {
    return {
      net: Number.isFinite(Number(calculated?.net)) ? Number(calculated.net) : 0,
      tax: Number.isFinite(Number(calculated?.tax)) ? Number(calculated.tax) : 0,
    };
  }

  const legacyNet = Number(payload?.paySummary?.net);
  const legacyTax = Number(payload?.paySummary?.tax);
  if (!repriceHolidays && (Number.isFinite(legacyNet) || Number.isFinite(legacyTax))) {
    return {
      net: Number.isFinite(legacyNet) ? legacyNet : 0,
      tax: Number.isFinite(legacyTax) ? legacyTax : 0,
    };
  }

  const moneySnapshot = resolveMoneySnapshotFromPayload(payload, profile);
  const baseOklad = Number(moneySnapshot?.okladSnapshot);

  if (!(Number.isFinite(baseOklad) && baseOklad > 0)) {
    return { net: 0, tax: 0 };
  }

  const hazardRate = Number.isFinite(Number(moneySnapshot?.hazardRateSnapshot))
    ? Number(moneySnapshot.hazardRateSnapshot)
    : getHazardRateByPosition(profile?.position);

  const effectiveOklad =
    Number.isFinite(Number(moneySnapshot?.effectiveOkladSnapshot)) && Number(moneySnapshot.effectiveOkladSnapshot) > 0
      ? Number(moneySnapshot.effectiveOkladSnapshot)
      : baseOklad * (1 + hazardRate);

  const baseDayHours = resolveBaseDayHoursForPayload(payload, profile);
  const monthNorm = computeCalendarNormFromPayload(payload, baseDayHours);

  if (!(monthNorm > 0)) {
    return { net: 0, tax: 0 };
  }

  const dayHours = Array.isArray(payload.dayHours) ? payload.dayHours : [];
  const nightHours = Array.isArray(payload.nightHours) ? payload.nightHours : [];

  const workedHours = sum(dayHours) + sum(nightHours);
  const totalNight = sum(nightHours);

  const calc = computeSalary({
    taxRate: normalizeTaxRate(payload?.paySummary?.calculated?.taxRate),
    oklad: effectiveOklad,
    normHours: monthNorm,
    workedHours,
    nightHours: totalNight,
  });

  if (!calc?.ok || !calc.result) {
    return { net: 0, tax: 0 };
  }

  const r = calc.result;
  const { hDay, hNight } = getHolidayWorkedTotalsFromPayload(payload);
  const holidayTotal = hDay + hNight;

  const baseHourRateGross = effectiveOklad / monthNorm;
  const holidayExtraGross = computeHolidayExtraGross(baseHourRateGross, holidayTotal);

  const holidayTax = holidayExtraGross * normalizeTaxRate(payload?.paySummary?.calculated?.taxRate);
  const holidayNet = holidayExtraGross - holidayTax;

  return {
    net: (Number(r.net) || 0) + holidayNet,
    tax: (Number(r.tax) || 0) + holidayTax,
  };
}

function computeMonthOvertimeSigned(payload) {
  if (!payload || typeof payload !== "object") return 0;
  if (hasDatedPay(payload)) {
    const dated = calculateDatedPay(payload, currentProfile);
    return dated ? dated.workedHours - dated.personalNorm : 0;
  }

  const y = safeNum(payload.year);
  const m = safeNum(payload.month);
  const daysInMonth = new Date(y, m + 1, 0).getDate();

  const isHoliday = Array.isArray(payload.isHoliday) ? payload.isHoliday : new Array(daysInMonth).fill(false);
  const isTransferredOff = Array.isArray(payload.isTransferredOff) ? payload.isTransferredOff : new Array(daysInMonth).fill(false);
  const isShortDay = Array.isArray(payload.isShortDay) ? payload.isShortDay : new Array(daysInMonth).fill(false);
  const dayHours = Array.isArray(payload.dayHours) ? payload.dayHours : new Array(daysInMonth).fill(0);
  const nightHours = Array.isArray(payload.nightHours) ? payload.nightHours : new Array(daysInMonth).fill(0);
  const leaveType = Array.isArray(payload.leaveType) ? payload.leaveType : new Array(daysInMonth).fill(null);
  const baseDayHours = resolveBaseDayHoursForPayload(payload);

  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;

  for (let i = 0; i < daysInMonth; i++) {
    if (isWeekendByIndex(y, m, i)) continue;
    weekdays++;

    if (isHoliday[i]) holidayWeekdays++;
    else if (isTransferredOff[i]) transferredWeekdays++;
    else if (isShortDay[i]) shortWeekdays++;
  }

  const monthNorm =
    weekdays * baseDayHours -
    holidayWeekdays * baseDayHours -
    transferredWeekdays * baseDayHours -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS;

  let leaveEffectiveHours = 0;
  for (let i = 0; i < daysInMonth; i++) {
    const lt = normalizeLeaveTypeLegacy(leaveType[i]);
    if (!lt) continue;
    if (lt === DISMISSED_LEAVE_TYPE) continue;
    leaveEffectiveHours += getPayloadNormHoursForDay({
      y,
      m,
      index: i,
      baseDayHours,
      isHoliday,
      isTransferredOff,
      isShortDay,
    });
  }

  const personalNorm = Math.max(0, monthNorm - leaveEffectiveHours);
  const workedTotal = sum(dayHours) + sum(nightHours);

  return workedTotal - personalNorm;
}

function buildReserveMonthInput(row) {
  const payload = row?.payload;
  if (!payload || typeof payload !== "object") return null;

  const baseDayHours = resolveBaseDayHoursForPayload(payload, currentProfile);
  const calculatedRaw = payload?.paySummary?.calculated ?? payload?.paySummary ?? {};
  const rates = getMonthlyForecastRates(payload, currentProfile, computeCalendarNormFromPayload(payload, baseDayHours));

  const dayHours = Array.isArray(payload.dayHours) ? payload.dayHours : [];
  const nightHours = Array.isArray(payload.nightHours) ? payload.nightHours : [];
  const workedHours = sum(dayHours) + sum(nightHours);
  const workedNightHours = sum(nightHours);
  const { hDay, hNight } = getHolidayWorkedTotalsFromPayload(payload);
  const holidayHours = hDay + hNight;
  const workedNonHolidayHours = Math.max(0, workedHours - holidayHours);
  const nonHolidayNightHours = Math.max(0, workedNightHours - hNight);

  let overtimeHourlyGross = 0;
  let holidayExtraNet = 0;
  if (rates.baseHourlyGross > 0) {
    const baseHourlyGross = rates.baseHourlyGross;
    const standardHourlyGross = baseHourlyGross * (1 + BONUS_RATE);
    const nightShare = workedNonHolidayHours > 0
      ? Math.min(1, nonHolidayNightHours / workedNonHolidayHours)
      : 0;
    overtimeHourlyGross = standardHourlyGross + baseHourlyGross * NIGHT_EXTRA_RATE * nightShare;

    const storedHolidayExtraGross = calculatedRaw?.holidayExtraGross == null ? NaN : Number(calculatedRaw.holidayExtraGross);
    const holidayExtraGross = hasDatedPay(payload) && Number.isFinite(storedHolidayExtraGross)
      ? storedHolidayExtraGross
      : computeHolidayExtraGross(baseHourlyGross, holidayHours);
    holidayExtraNet = Math.max(0, holidayExtraGross * (1 - rates.taxRate));
  }

  const actualNet = confirmedMonthNet(payload);
  const storedNet = calculatedRaw?.net == null ? NaN : Number(calculatedRaw.net);
  const calculatedNet = (hasDatedPay(payload) || holidayHours === 0) && Number.isFinite(storedNet) ? storedNet : rates.baseHourlyGross > 0
    ? rates.baseHourlyGross * (workedHours * (1 + BONUS_RATE) + workedNightHours * NIGHT_EXTRA_RATE) * (1 - rates.taxRate) + holidayExtraNet
    : null;
  const balance = computeMonthOvertimeSigned(payload);
  return {
    year: Number(row.year), month: Number(row.month),
    overtimeBalanceHours: balance,
    workedHours, personalNorm: workedHours - balance,
    holidayHours,
    holidayExtraNet,
    overtimeHourlyGross,
    workedNonHolidayHours,
    calculatedNet,
    actualNet,
    actualConfirmed: actualNet !== null,
    taxRate: rates.taxRate, rateSource: rates.rateSource,
  };
}

function buildYearEndForecast(rows) {
  const months = (Array.isArray(rows) ? rows : [])
    .map(buildReserveMonthInput)
    .filter(Boolean);
  const reserve = estimateYearEndReserve(months, { taxRate: normalizeTaxRate(currentProfile?.tax_rate) });
  const decemberInput = months.find((row) => row.month === 11);

  return {
    ...buildDecemberForecast({ decemberAutoNet: decemberInput?.calculatedNet,
      decemberActualNet: decemberInput?.actualConfirmed ? decemberInput.actualNet : null, reserve }),
    reserve,
  };
}

function showYearEndForecastDialog(forecast, year) {
  const overlay = document.createElement("div");
  overlay.className = "year-end-forecast-overlay";

  const dialog = document.createElement("section");
  dialog.className = "year-end-forecast-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "yearEndForecastTitle");

  const header = document.createElement("header");
  header.className = "year-end-forecast-head";
  const title = document.createElement("h2");
  title.id = "yearEndForecastTitle";
  title.className = "year-end-forecast-title";
  title.textContent = `Прогноз выплаты за декабрь ${year}`;

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "year-end-forecast-close";
  closeButton.setAttribute("aria-label", "Закрыть");
  closeButton.textContent = "×";
  header.append(title, closeButton);

  const body = document.createElement("div");
  body.className = "year-end-forecast-body";
  const moneyRange = (min, max = min) => min === null ? "Нет данных"
    : Math.abs(min - max) < .01 ? formatMoney(min) : `от ${formatMoney(min)} до ${formatMoney(max)}`;
  const details = [
    [forecast.decemberConfirmed ? "Декабрь: подтверждённый факт" : "Декабрь: авторасчёт", moneyRange(forecast.decemberBaseNet)],
    ["Остаток доплаты за сверхурочные", forecast.reserve.unpricedHours > 0 ? "Неполная оценка: есть часы без ставки"
      : moneyRange(forecast.reserve.overtimeReserveNet, forecast.reserve.overtimeReserveMaxNet)],
  ];
  if (forecast.reserve.confirmedHolidayMonths > 0) {
    details.push(["Возможное расхождение по праздникам", formatMoney(forecast.reserve.holidayReserveNet)]);
  }
  details.push(["Декабрь + оценка доплат", moneyRange(forecast.expectedNet, forecast.expectedMaxNet)]);
  for (const [index, [label, value]] of details.entries()) {
    const row = document.createElement("div");
    row.className = "year-end-forecast-row";
    if (index === details.length - 1) row.classList.add("is-total");
    const labelEl = document.createElement("span");
    labelEl.textContent = label;
    const valueEl = document.createElement("strong");
    valueEl.textContent = value;
    row.append(labelEl, valueEl);
    body.append(row);
  }

  const breakdown = document.createElement("p");
  breakdown.className = "year-end-forecast-breakdown";
  breakdown.textContent = `Баланс года по личной норме: ${forecast.reserve.yearBalanceHours.toFixed(1)} ч. В оценке доплаты, после исключения праздников и зачёта недоработок: ${forecast.reserve.overtimeHours.toFixed(1)} ч.`;
  const ledger = document.createElement("details");
  ledger.className = "year-end-forecast-ledger";
  ledger.open = true;
  const summary = document.createElement("summary");
  summary.textContent = "Помесячный расчёт";
  const scroll = document.createElement("div");
  scroll.className = "year-end-forecast-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", "Помесячный расчёт доплат");
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  const holidayVisible = forecast.reserve.confirmedHolidayMonths > 0;
  const columns = ["Месяц", "Личная норма / факт, ч", "Баланс, ч", "В оценке, ч", "Ставка до налога, ₽/ч", "Выплаты", "Остаток доплаты"];
  if (holidayVisible) columns.push("Праздники, ₽");
  for (const label of columns) {
    const th = document.createElement("th"); th.scope = "col"; th.textContent = label; head.append(th);
  }
  const tbody = table.createTBody();
  const number = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
  for (const month of forecast.reserve.monthly) {
    const tr = tbody.insertRow();
    const balance = Number(month.overtimeBalanceHours) || 0;
    const values = [new Date(year, month.month, 1).toLocaleDateString("ru-RU", { month: "long" }),
      `${number.format(month.personalNorm ?? 0)} / ${number.format(month.workedHours ?? 0)}`,
      `${balance > 0 ? "+" : ""}${number.format(balance)}`, number.format(month.overtimeHours),
      `${number.format(month.overtimeHourlyGross ?? 0)}${month.rateSource === "profile" ? " *" : ""}`, month.actualConfirmed ? "Факт" : "Авто",
      month.unpricedHours > 0 ? "Нет ставки" : moneyRange(month.overtimeReserveNet, month.overtimeReserveMaxNet)];
    if (holidayVisible) values.push(month.actualConfirmed && month.holidayHours > 0 ? formatMoney(month.holidayReserveNet) : "Нет подтверждения");
    values.forEach((value, index) => {
      const td = document.createElement(index === 0 ? "th" : "td");
      if (index === 0) td.scope = "row";
      td.textContent = value;
      if (index === 4) td.title = month.rateSource === "profile"
        ? "Снимка ставки нет: использован текущий профиль. Это приближённая оценка."
        : "Ставка сохранённого месяца с премией и средней долей ночных часов этого месяца.";
      tr.append(td);
    });
  }
  scroll.append(table); ledger.append(summary, scroll);
  const note = document.createElement("p");
  note.className = "year-end-forecast-note";
  note.textContent = `Это ориентир, а не расчетный лист. Ставка и налог берутся из каждого месяца, ночные учтены по средней доле этого месяца. Без распределения сверхурочных по утверждённым сменам показан диапазон оплаты 1,5–2 ставки; обычная уже оплаченная часть вычтена. Недоработки гасят ранние часы переработки — это условное распределение для прогноза. Неполный факт и изменённые после подтверждения месяцы считаются по авторасчёту.`;
  const reconciliation = document.createElement("p");
  reconciliation.className = "year-end-forecast-note";
  reconciliation.textContent = `Расхождения до ${forecast.reserve.differenceTolerance} ₽ включительно игнорируются. Праздничная часть учитывается только в подтверждённом месяце с праздничными сменами, не больше рассчитанной праздничной доплаты. Разница выплат не доказывает долг именно за праздники или сверхурочные: на неё могут влиять другие премии и удержания.`;
  const uncertain = forecast.reserve.unpricedHours > 0 || forecast.reserve.monthly.some(m => m.rateSource === "profile");
  if (uncertain) reconciliation.textContent += " * Ставка из текущего профиля: исторического снимка нет. Оценка приближённая и может быть неполной.";
  body.append(breakdown, ledger, note, reconciliation);

  const close = () => {
    overlay.remove();
    document.body.classList.remove("modal-open");
    document.removeEventListener("keydown", onKeydown);
    previousFocus?.focus();
  };
  const onKeydown = (event) => {
    if (event.key === "Escape") close();
    if (event.key === "Tab") {
      const focusable = [closeButton, summary, ...(ledger.open ? [scroll] : [])];
      const current = focusable.indexOf(document.activeElement);
      if (event.shiftKey && current <= 0) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
      else if (!event.shiftKey && current === focusable.length - 1) { event.preventDefault(); closeButton.focus(); }
    }
  };
  closeButton.addEventListener("click", close);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener("keydown", onKeydown);
  dialog.append(header, body);
  overlay.append(dialog);
  const previousFocus = document.activeElement;
  document.body.append(overlay);
  document.body.classList.add("modal-open");
  closeButton.focus();
}

function fillYearOptions(currentYear) {
  if (!requireDom(yearSelect, "yearSelect")) return;
  const nowY = new Date().getFullYear();
  const years = [];
  for (let y = nowY - 2; y <= nowY + 1; y++) years.push(y);

  yearSelect.innerHTML = "";
  for (const y of years) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    yearSelect.appendChild(opt);
  }
  yearSelect.value = String(currentYear);
}

function ensureYearOption(y) {
  if (!yearSelect) return;
  const exists = Array.from(yearSelect.options || []).some((o) => Number(o.value) === y);
  if (exists) return;
  const opt = document.createElement("option");
  opt.value = String(y);
  opt.textContent = String(y);
  yearSelect.appendChild(opt);
}

function getOvertimeLimitForYear() {
  return OVERTIME_LIMIT_DEFAULT_YEAR;
}

function updateOvertimeLimitUi(selectedYear, limit) {
  if (overtimeLimitLabel) {
    overtimeLimitLabel.textContent = `${limit} часов в год`;
  }

  if (!overtimeLimitNote) return;

  overtimeLimitNote.textContent =
    "Используется действующий для сотрудников предприятия предел 120 ч в год.";
}

function applyOvertimeProgress(usedHoursForLimit, limit = OVERTIME_LIMIT_DEFAULT_YEAR) {
  if (!overtimeBarFill || !overtimeBarText) return;

  const used = Math.max(0, Number(usedHoursForLimit) || 0);
  const safeLimit = Math.max(1, Number(limit) || OVERTIME_LIMIT_DEFAULT_YEAR);
  const pct = Math.min(100, (used / safeLimit) * 100);

  overtimeBarText.textContent = `${used.toFixed(1)} / ${safeLimit} ч`;
  overtimeBarFill.style.width = `${pct}%`;

  overtimeBarFill.classList.remove(
    "bg-emerald-400/80",
    "bg-sky-400/80",
    "bg-amber-400/85",
    "bg-rose-400/85"
  );

  if (pct < 60) overtimeBarFill.classList.add("bg-emerald-400/80");
  else if (pct < 85) overtimeBarFill.classList.add("bg-sky-400/80");
  else if (pct < 100) overtimeBarFill.classList.add("bg-amber-400/85");
  else overtimeBarFill.classList.add("bg-rose-400/85");
}

function createTimesheetCard(row, yearEndForecast = null) {
  const y = row.year;
  const m = row.month;
  const updatedAt = row.updated_at ? new Date(row.updated_at) : null;

  const overtimeSigned = row.payload ? computeMonthOvertimeSigned(row.payload) : 0;

  const isOver = overtimeSigned > 0.0001;
  const isUnder = overtimeSigned < -0.0001;

  const actualLabel = getTimesheetActualSummaryLabel(row.payload);

  const card = document.createElement("div");
  card.className = "glass-card hover-lift rounded-3xl bg-slate-950/25 p-4 ring-1 ring-white/10";

  const top = document.createElement("div");
  top.className = "flex items-start justify-between gap-3";

  const left = document.createElement("div");
  left.className = "min-w-0";

  const title = document.createElement("div");
  title.className = "text-base font-semibold text-slate-100 truncate";
  title.textContent = `${monthNamesShort[m]} ${y}`;

  const meta = document.createElement("div");
  meta.className = "mt-1 text-xs text-slate-400/90";
  meta.textContent = updatedAt
    ? `Обновлён: ${updatedAt.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}`
    : "Обновлён: —";

  const dotClass = isOver ? "bg-amber-400/80" : isUnder ? "bg-rose-400/80" : "bg-emerald-400/80";
  const labelText = isOver ? "Переработка:" : isUnder ? "Недоработка:" : "По норме:";
  const valueClass = isUnder ? "text-rose-200" : "text-slate-100";
  const valueText = isOver ? formatHoursSigned(overtimeSigned) : isUnder ? formatHoursSigned(overtimeSigned) : "0.0 ч";

  const badges = document.createElement("div");
  badges.className = "mt-2 flex flex-wrap items-center gap-2";

  const ov = document.createElement("div");
  ov.className = "inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1 text-xs ring-1 ring-white/10";
  ov.innerHTML = `<span class="h-1.5 w-1.5 rounded-full ${dotClass}"></span>
                  <span class="text-slate-200">${labelText}</span>
                  <span class="font-semibold ${valueClass}">${valueText}</span>`;

  badges.appendChild(ov);

  if (actualLabel) {
    const badge = document.createElement("div");
    badge.className =
      actualLabel.tone === "ok"
        ? "profile-fact-confirmed inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold"
        : actualLabel.tone === "warn"
          ? "inline-flex items-center rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/20"
          : "inline-flex items-center rounded-full bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200 ring-1 ring-white/10";
    badge.textContent = actualLabel.text;
    badges.appendChild(badge);
  }

  left.appendChild(title);
  left.appendChild(meta);
  left.appendChild(badges);

  const right = document.createElement("div");
  right.className = "flex flex-col gap-2";

  const openBtn = document.createElement("a");
  openBtn.href = `table.html?year=${y}&month=${m}`;
  openBtn.className =
    "rounded-2xl bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 ring-1 ring-white/10 hover:bg-white/10 text-center";
  openBtn.textContent = "Открыть";

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className =
    "rounded-2xl bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-200 ring-1 ring-rose-500/20 hover:bg-rose-500/15 active:scale-[0.985]";
  delBtn.textContent = "Удалить";

  delBtn.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Удалить табель?",
      message: `Табель за ${monthNamesShort[m]} ${y} будет удалён из профиля.`,
      note: "Это действие нельзя отменить.",
      confirmText: "Удалить",
      cancelText: "Оставить",
      tone: "danger",
    });
    if (!ok) return;

    setStatus("Удаляю…", "busy");
    setError(null);

    try {
      await deleteMyTimesheet(y, m);
      setStatus("Удалено", "ok");
      await refreshTimesheets();
    } catch (e) {
      setStatus("Ошибка удаления", "err");
      setError(e?.message || "Не удалось удалить табель.");
    }
  });

  right.appendChild(openBtn);

  if (m === 11 && yearEndForecast) {
    const forecastBtn = document.createElement("button");
    forecastBtn.type = "button";
    forecastBtn.className = "profile-year-end-button rounded-2xl px-3 py-2 text-xs font-semibold text-center";
    forecastBtn.textContent = "Прогноз выплаты";
    forecastBtn.addEventListener("click", async () => {
      if (isMoneyProtectionEnabled(currentProfile)) {
        const allowed = await ensureProfileMoneyAccess();
        if (!allowed) return;
      }
      showYearEndForecastDialog(yearEndForecast, y);
    });
    right.appendChild(forecastBtn);
  }

  right.appendChild(delBtn);

  top.appendChild(left);
  top.appendChild(right);

  card.appendChild(top);
  return card;
}

/* ========= Avatar helpers ========= */

function setAvatarHint(text) {
  if (!avatarHint) return;
  avatarHint.textContent = text || "";
}

function setAvatarUI(url, name) {
  if (url) {
    avatarImg.src = url;
    avatarImg.classList.remove("hidden");
    avatarFallback.classList.add("hidden");
    if (avatarRemoveBtn) avatarRemoveBtn.disabled = false;
  } else {
    avatarImg.removeAttribute("src");
    avatarImg.classList.add("hidden");
    avatarFallback.classList.remove("hidden");
    avatarFallback.textContent = (name?.trim?.()[0] || "A").toUpperCase();
    if (avatarRemoveBtn) avatarRemoveBtn.disabled = true;
  }
}

function guessExt(file) {
  const t = String(file?.type || "").toLowerCase();
  if (t.includes("jpeg")) return "jpg";
  if (t.includes("png")) return "png";
  if (t.includes("webp")) return "webp";
  return "png";
}

async function getUserIdOrThrow() {
  const session = await requireSession();
  return session.user.id;
}

function extractAvatarPath(storedValue) {
  const value = String(storedValue || "").trim();
  if (!value) return null;

  if (!/^https?:\/\//i.test(value)) return value;

  try {
    const url = new URL(value);

    const signedMarker = `/storage/v1/object/sign/${AVATAR_BUCKET}/`;
    const publicMarker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;

    const signedIdx = url.pathname.indexOf(signedMarker);
    if (signedIdx !== -1) {
      return decodeURIComponent(url.pathname.slice(signedIdx + signedMarker.length));
    }

    const publicIdx = url.pathname.indexOf(publicMarker);
    if (publicIdx !== -1) {
      return decodeURIComponent(url.pathname.slice(publicIdx + publicMarker.length));
    }

    return null;
  } catch {
    return null;
  }
}

function isAvatarObjectMissingError(error) {
  const message = String(error?.message || "").toLowerCase();
  const status = Number(error?.status);

  return (
    status === 400 ||
    status === 404 ||
    message.includes("object not found") ||
    message.includes("not found")
  );
}

async function cleanupBrokenAvatarReference(storedValue) {
  const path = extractAvatarPath(storedValue);
  if (!path) return;

  try {
    await updateMyProfile({ avatarUrl: null });
  } catch (e) {
    console.warn("Не удалось очистить битую ссылку на аватар:", e);
  }
}

async function createFreshAvatarUrl(storedValue) {
  const path = extractAvatarPath(storedValue);
  if (!path) return null;

  const { data, error } = await supabase.storage
    .from(AVATAR_BUCKET)
    .createSignedUrl(path, 60 * 60);

  if (error) {
    if (isAvatarObjectMissingError(error)) {
      return null;
    }
    throw error;
  }

  return data?.signedUrl ?? null;
}

async function uploadAvatar(file) {
  if (!file) throw new Error("NO_FILE");
  if (!AVATAR_ALLOWED_TYPES.has(file.type)) throw new Error("Поддерживаются только JPG, PNG или WebP.");
  if (file.size > AVATAR_MAX_BYTES) throw new Error("Файл слишком большой. Максимум 2 MB.");

  const uid = await getUserIdOrThrow();
  const ext = guessExt(file);
  const path = `${uid}/avatar.${ext}`;

  const { data: existingFiles, error: listErr } = await supabase.storage
    .from(AVATAR_BUCKET)
    .list(uid, { limit: 100 });

  if (listErr) throw listErr;

  const filesToRemove = (existingFiles || []).map((f) => `${uid}/${f.name}`);
  if (filesToRemove.length) {
    const { error: rmErr } = await supabase.storage
      .from(AVATAR_BUCKET)
      .remove(filesToRemove);

    if (rmErr) throw rmErr;
  }

  const { error: upErr } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, file, {
      upsert: true,
      contentType: file.type,
      cacheControl: "3600",
    });

  if (upErr) throw upErr;

  await updateMyProfile({ avatarUrl: path });

  const freshUrl = await createFreshAvatarUrl(path);
  if (!freshUrl) throw new Error("Не удалось получить ссылку на аватар.");

  return freshUrl;
}

async function removeAvatar() {
  const uid = await getUserIdOrThrow();

  const { data: list, error: listErr } = await supabase.storage.from(AVATAR_BUCKET).list(uid, { limit: 100 });
  if (listErr) throw listErr;

  const files = (list || []).map((f) => `${uid}/${f.name}`);
  if (files.length) {
    const { error: rmErr } = await supabase.storage.from(AVATAR_BUCKET).remove(files);
    if (rmErr) throw rmErr;
  }

  await updateMyProfile({ avatarUrl: null });
}

avatarImg?.addEventListener("error", () => {
  const src = String(avatarImg?.src || "");
  if (src.startsWith("blob:")) return;

  setError("Аватар не загрузился по ссылке. Проверь доступ к Storage.");
  const name = displayNameEl?.textContent || "A";
  setAvatarUI(null, name);
});

/* ========= Profile load ========= */

async function refreshProfile() {
  setStatus("Загружаю профиль…", "busy");
  setError(null);

  const [profile, catalog] = await Promise.all([
    getMyProfile(),
    getProfilePositionOptions().catch(() => null),
  ]);
  currentProfile = profile ?? null;
  positionCatalog = catalog;
  window.dispatchEvent(new CustomEvent("alvisa:profile-updated", {
    detail: { profile: currentProfile },
  }));

  const effectiveProfile = profile ?? {
    display_name: "",
    position: "",
    gender: "",
    branch: "",
    weekly_hours: DEFAULT_WEEKLY_HOURS,
    employment_date: "",
    oklad: null,
    role: "user",
    avatar_url: null,
    hide_money: false,
    position_locked: false,
  };

  if (effectiveProfile.role === "owner") {
    ownerLink?.classList.remove("hidden");
  } else {
    ownerLink?.classList.add("hidden");
  }

  const name = effectiveProfile.display_name || "Пользователь";

  if (!requireDom(displayNameEl, "displayName")) return;
  if (!requireDom(displayNamePrimaryEl, "displayNamePrimary")) return;
  if (!requireDom(displayNamePatronymicEl, "displayNamePatronymic")) return;
  if (!requireDom(displayNameInput, "displayNameInput")) return;
  if (!requireDom(branchSelect, "branchSelect")) return;
  if (!requireDom(weeklyHoursSelect, "weeklyHoursSelect")) return;
  if (!requireDom(employmentDateInput, "employmentDateInput")) return;
  if (!requireDom(okladInput, "okladInput")) return;
  if (!requireDom(positionSelect, "positionSelect")) return;

  const positionLocked = effectiveProfile.position_locked === true || positionCatalog?.locked === true;
  positionSelect.disabled = positionLocked || !positionCatalog;
  positionSelect.setAttribute("aria-disabled", String(positionSelect.disabled));
  positionLockHint?.classList.toggle("hidden", !positionLocked);
  renderPositionCatalog(effectiveProfile.position);

  const hideMoney = isMoneyProtectionEnabled(effectiveProfile);

  const nameParts = String(name).trim().split(/\s+/);
  displayNamePrimaryEl.textContent = nameParts.slice(0, 2).join(" ");
  displayNamePatronymicEl.textContent = nameParts.slice(2).join(" ");
  displayNamePatronymicEl.hidden = nameParts.length < 3;
  displayNameEl.setAttribute("aria-label", name);
  displayNameEl.title = name;
  profileFieldsTouched = false;
  applyExpectedProfileFieldValues(getExpectedProfileFieldValues(effectiveProfile));

  ensureProfileMoneyAccess = createMoneyAccessGuard(effectiveProfile, {
    title: "Показать скрытые суммы",
    description: "Введите 4-значный PIN-код, чтобы показать оклад и годовые итоги.",
    confirmText: "Показать",
  });

  okladVisible = !hideMoney;
  yearMoneyVisible = !hideMoney;
  syncProfileMoneyUi();
  guardProfileFieldsAgainstLateAutofill(effectiveProfile);

  BASE_DAY_HOURS = getBaseDayHoursByProfile(effectiveProfile);

  let avatarUrl = null;
  try {
    avatarUrl = await createFreshAvatarUrl(effectiveProfile.avatar_url || null);

    if (!avatarUrl && effectiveProfile.avatar_url) {
      await cleanupBrokenAvatarReference(effectiveProfile.avatar_url);
      effectiveProfile.avatar_url = null;
      if (currentProfile) currentProfile.avatar_url = null;
    }
  } catch (e) {
    console.warn("Не удалось получить свежую ссылку на аватар:", e);
  }

  setAvatarUI(avatarUrl, name);

  setAvatarUI(avatarUrl, name);

  const missingLabels = renderProfileRequiredNotice(effectiveProfile);
  applyRequiredFieldHighlights(effectiveProfile);

  if (missingLabels.length) {
    if (mustCompleteProfile) {
      setError(`Чтобы открыть табель, заполните обязательные поля: ${missingLabels.join(", ")}.`);
      setStatus("Табель пока недоступен", "err");
      focusFirstMissingRequiredField(effectiveProfile);
      return;
    }

    setStatus("Профиль загружен", "ok");
    return;
  }

  setError(null);
  setStatus("Профиль загружен", "ok");
}

/* ========= Vacation planner ========= */

function isVacationPlannerSchemaMissing(error) {
  return /vacation_balance_snapshots|get_my_vacation_balance|save_my_vacation_balance|list_department_vacation_overlaps|list_department_vacation_calendar|schema cache|PGRST202|42P01/i
    .test(String(error?.message || error || ""));
}

function normalizeVacationSnapshot(value) {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row) return null;
  const balance = Number(row.balance_days);
  const annualDays = Number(row.annual_days);
  if (!Number.isFinite(balance) || !Number.isFinite(annualDays)) return null;
  return {
    balance_days:balance,
    annual_days:annualDays,
    as_of_date:String(row.as_of_date || ""),
    updated_at:row.updated_at || null,
  };
}

function parseLocalDate(value) {
  const [year, month, day] = String(value || "").split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) &&
    date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date : null;
}

function formatVacationDate(value) {
  const date = parseLocalDate(value);
  return date ? date.toLocaleDateString("ru-RU", { day:"numeric", month:"long", year:"numeric" }) : "—";
}

function renderVacationBalance() {
  if (!vacationBalanceStatus) return;
  vacationBalanceStatus.classList.remove("is-error");
  if (!vacationBalanceSnapshot) {
    vacationBalanceStatus.textContent = "Остаток ещё не указан.";
    return;
  }
  if (vacationBalanceInput) vacationBalanceInput.value = String(vacationBalanceSnapshot.balance_days);
  if (vacationAnnualDaysInput) vacationAnnualDaysInput.value = String(vacationBalanceSnapshot.annual_days);
  const today = formatLocalDate(new Date());
  const projected = projectVacationBalance({
    balance:vacationBalanceSnapshot.balance_days,
    annualDays:vacationBalanceSnapshot.annual_days,
    asOfDate:vacationBalanceSnapshot.as_of_date,
    targetDate:today,
  });
  vacationBalanceStatus.textContent = `Сверено ${formatVacationDate(vacationBalanceSnapshot.as_of_date)} · сейчас ориентировочно ${projected?.balance.toFixed(2) ?? "—"} дн. · +${(vacationBalanceSnapshot.annual_days / 12).toFixed(2)} дн. в месяц.`;
}

async function refreshVacationBalance() {
  try {
    vacationBalanceSnapshot = normalizeVacationSnapshot(await getMyVacationBalance());
    renderVacationBalance();
  } catch (error) {
    vacationBalanceSnapshot = null;
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = isVacationPlannerSchemaMissing(error)
        ? "Для планировщика запустите SQL 060, затем SQL 061."
        : "Не удалось загрузить остаток отпуска.";
    }
  }
}

async function holidayDatesForVacation(startDate, vacationDays) {
  const start = parseLocalDate(startDate);
  if (!start) return [];
  const horizon = new Date(start);
  horizon.setDate(horizon.getDate() + Number(vacationDays) + 24);
  const cursor = new Date(start.getFullYear(), start.getMonth(), 1, 12);
  const result = [];
  while (cursor <= horizon) {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const calendar = await getProductionCalendarMonth(year, month, { branch:currentProfile?.branch });
    (calendar.isHoliday || []).forEach((isHoliday, index) => {
      if (isHoliday) result.push(formatLocalDate(new Date(year, month, index + 1, 12)));
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return result;
}

function renderVacationOverlaps(rows) {
  if (!vacationOverlapsList) return;
  vacationOverlapsList.innerHTML = "";
  if (!rows.length) {
    const clear = document.createElement("div");
    clear.className = "vacation-overlap-clear";
    clear.textContent = "По сохранённым табелям пересечений с коллегами нет.";
    vacationOverlapsList.append(clear);
    return;
  }
  rows.forEach((row) => {
    const dates = Array.isArray(row?.overlap_dates) ? row.overlap_dates : [];
    const item = document.createElement("div");
    item.className = "vacation-overlap-row";
    item.textContent = `${row?.display_name || "Сотрудник"}: ${dates.map(formatVacationDate).join(", ")}`;
    vacationOverlapsList.append(item);
  });
}

function setVacationCalendarStatus(message, isError = false) {
  if (!vacationCalendarStatus) return;
  vacationCalendarStatus.textContent = message;
  vacationCalendarStatus.classList.toggle("is-error", isError);
}

function renderVacationCalendarDetail(day) {
  if (!vacationCalendarDetail) return;
  vacationCalendarDetail.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = formatVacationDate(day.iso);
  vacationCalendarDetail.append(title, document.createElement("br"));
  vacationCalendarDetail.append(document.createTextNode(day.people.join(", ")));
}

function renderVacationCalendar(model, densityLevel) {
  if (!vacationCalendarGrid) return;
  vacationCalendarGrid.replaceChildren();
  const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

  for (const month of model.months) {
    const section = document.createElement("section");
    section.className = "vacation-calendar-month";
    const heading = document.createElement("h3");
    heading.textContent = month.name;
    const weekdayRow = document.createElement("div");
    weekdayRow.className = "vacation-calendar-weekdays";
    weekdays.forEach((label) => {
      const item = document.createElement("span");
      item.textContent = label;
      weekdayRow.append(item);
    });
    const days = document.createElement("div");
    days.className = "vacation-calendar-days";
    for (let index = 0; index < month.firstWeekday; index += 1) {
      const blank = document.createElement("span");
      blank.setAttribute("aria-hidden", "true");
      days.append(blank);
    }
    month.days.forEach((day) => {
      const button = document.createElement("button");
      const weekday = (month.firstWeekday + day.day - 1) % 7;
      const level = densityLevel(day.count);
      button.type = "button";
      button.className = `vacation-calendar-day level-${level}${weekday >= 5 ? " is-weekend" : ""}`;
      button.textContent = String(day.day);
      button.disabled = day.count === 0;
      if (day.count) {
        button.title = `${formatVacationDate(day.iso)}: ${day.people.join(", ")}`;
        button.setAttribute("aria-label", `${formatVacationDate(day.iso)}, в отпуске: ${day.people.join(", ")}`);
        button.addEventListener("click", () => {
          vacationCalendarGrid.querySelector(".is-selected")?.classList.remove("is-selected");
          button.classList.add("is-selected");
          renderVacationCalendarDetail(day);
        });
      }
      days.append(button);
    });
    section.append(heading, weekdayRow, days);
    vacationCalendarGrid.append(section);
  }
}

async function loadVacationCalendar(year) {
  const normalizedYear = Math.min(2100, Math.max(2020, Number(year) || new Date().getFullYear()));
  const requestId = ++vacationCalendarRequestId;
  vacationCalendarActiveYear = normalizedYear;
  if (vacationCalendarYear) vacationCalendarYear.textContent = String(normalizedYear);
  if (vacationCalendarGrid) vacationCalendarGrid.replaceChildren();
  if (vacationCalendarDetail) vacationCalendarDetail.textContent = "Нажмите на отмеченный день, чтобы увидеть сотрудников.";
  setVacationCalendarStatus("Загружаю отпуска отдела…");
  try {
    vacationCalendarModulePromise ??= import("./vacationCalendar.js?v=20261002-1").catch((error) => {
      vacationCalendarModulePromise = null;
      throw error;
    });
    const [rows, { buildDepartmentVacationCalendar, vacationDensityLevel }] = await Promise.all([
      listDepartmentVacationCalendar(normalizedYear),
      vacationCalendarModulePromise,
    ]);
    if (requestId !== vacationCalendarRequestId) return;
    renderVacationCalendar(
      buildDepartmentVacationCalendar(rows, normalizedYear),
      vacationDensityLevel
    );
    const employees = rows.length;
    setVacationCalendarStatus(employees
      ? `Отпуска найдены у ${employees} ${employees === 1 ? "сотрудника" : "сотрудников"}. Нажмите на цветной день для подробностей.`
      : "В сохранённых табелях отдела за этот год отпусков пока нет.");
  } catch (error) {
    if (requestId !== vacationCalendarRequestId) return;
    setVacationCalendarStatus(isVacationPlannerSchemaMissing(error)
      ? "Для карты отпусков запустите SQL 062 в Supabase."
      : "Не удалось загрузить карту отпусков отдела.", true);
  }
}

function openVacationCalendar() {
  if (!vacationCalendarOverlay) return;
  if (vacationCalendarOverlay.parentElement !== document.body) {
    document.body.append(vacationCalendarOverlay);
  }
  vacationCalendarOverlay.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  vacationCalendarCloseBtn?.focus();
  void loadVacationCalendar(new Date().getFullYear());
}

function closeVacationCalendar() {
  if (!vacationCalendarOverlay) return;
  vacationCalendarOverlay.classList.add("hidden");
  document.body.style.overflow = "";
  vacationCalendarBtn?.focus();
}

async function saveVacationBalanceSnapshot() {
  const balance = Number(String(vacationBalanceInput?.value || "").replace(",", "."));
  const annualDays = Number(String(vacationAnnualDaysInput?.value || "").replace(",", "."));
  if (!Number.isFinite(balance) || balance < 0 || balance > 999) {
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = "Укажите остаток от 0 до 999 дней.";
    }
    return;
  }
  if (!Number.isFinite(annualDays) || annualDays < 1 || annualDays > 365) {
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = "Укажите количество дней отпуска за рабочий год.";
    }
    return;
  }
  if (vacationBalanceSaveBtn) vacationBalanceSaveBtn.disabled = true;
  if (vacationBalanceStatus) vacationBalanceStatus.textContent = "Сохраняю…";
  try {
    vacationBalanceSnapshot = normalizeVacationSnapshot(await saveMyVacationBalance(balance, annualDays));
    renderVacationBalance();
  } catch (error) {
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = isVacationPlannerSchemaMissing(error)
        ? "Сначала запустите SQL 060, затем SQL 061."
        : "Не удалось сохранить остаток отпуска.";
    }
  } finally {
    if (vacationBalanceSaveBtn) vacationBalanceSaveBtn.disabled = false;
  }
}

async function calculateVacationPlan() {
  const startDate = String(vacationStartInput?.value || "");
  const vacationDays = Number(vacationDaysInput?.value);
  if (!parseLocalDate(startDate) || !Number.isInteger(vacationDays) || vacationDays < 1 || vacationDays > 60) {
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = "Выберите первый день и укажите от 1 до 60 дней отпуска.";
    }
    return;
  }

  if (vacationCalculateBtn) {
    vacationCalculateBtn.disabled = true;
    vacationCalculateBtn.textContent = "Считаю…";
  }
  try {
    const holidayDates = await holidayDatesForVacation(startDate, vacationDays);
    const plan = buildVacationPlan({ startDate, vacationDays, holidayDates });
    if (!plan) throw new Error("Не удалось построить период отпуска.");

    const start = parseLocalDate(plan.startDate);
    const [overlapsResult, historyResult] = await Promise.allSettled([
      listDepartmentVacationOverlaps(plan.startDate, plan.endDate),
      listMyTimesheetsBefore(start.getFullYear(), start.getMonth(), { withPayload:true }),
    ]);

    if (vacationPeriodResult) {
      vacationPeriodResult.textContent = `${formatVacationDate(plan.startDate)} — ${formatVacationDate(plan.endDate)} · ${plan.vacationDays} дней`;
    }
    if (vacationReturnResult) {
      vacationReturnResult.textContent = `${formatVacationDate(plan.nextCalendarDate)} · фактический выход по графику`;
    }
    if (vacationHolidaysResult) {
      vacationHolidaysResult.textContent = plan.excludedHolidays.length
        ? plan.excludedHolidays.map(formatVacationDate).join(", ")
        : "Нет";
    }

    const projected = vacationBalanceSnapshot ? projectVacationBalance({
      balance:vacationBalanceSnapshot.balance_days,
      annualDays:vacationBalanceSnapshot.annual_days,
      asOfDate:vacationBalanceSnapshot.as_of_date,
      targetDate:plan.startDate,
    }) : null;
    if (vacationRemainingResult) {
      vacationRemainingResult.textContent = projected
        ? `${(projected.balance - plan.vacationDays).toFixed(2)} дн. (до отпуска ~${projected.balance.toFixed(2)})`
        : "Сначала сохраните остаток";
    }

    if (historyResult.status === "fulfilled" && yearMoneyVisible) {
      const { calculateVacationPayFromHistory, vacationPayUnavailableHint } = await import("./vacationPay.js?v=20261218-1");
      const estimate = calculateVacationPayFromHistory({
        baseYear:start.getFullYear(),
        baseMonth:start.getMonth(),
        vacationDays:plan.vacationDays,
        rows:historyResult.value,
        employmentDate:currentProfile?.employment_date,
      });
      if (vacationPayResult) {
        vacationPayResult.textContent = estimate.ok
          ? `${formatMoney(estimate.amount)}${estimate.fallback ? " · неполный расчётный период" : estimate.shortEmployment ? " · с даты приёма" : ""}`
          : vacationPayUnavailableHint(estimate);
      }
    } else if (vacationPayResult) {
      vacationPayResult.textContent = yearMoneyVisible ? "Не удалось загрузить историю" : "Скрыто настройкой выплат";
    }

    if (overlapsResult.status === "fulfilled") renderVacationOverlaps(overlapsResult.value);
    else if (vacationOverlapsList) {
      vacationOverlapsList.textContent = isVacationPlannerSchemaMissing(overlapsResult.reason)
        ? "Проверка станет доступна после запуска SQL 060."
        : "Не удалось проверить графики коллег.";
    }
    vacationResult?.classList.remove("hidden");
    if (vacationBalanceStatus) vacationBalanceStatus.classList.remove("is-error");
  } catch (error) {
    if (vacationBalanceStatus) {
      vacationBalanceStatus.classList.add("is-error");
      vacationBalanceStatus.textContent = error?.message || "Не удалось рассчитать отпуск.";
    }
  } finally {
    if (vacationCalculateBtn) {
      vacationCalculateBtn.disabled = false;
      vacationCalculateBtn.textContent = "Рассчитать отпуск";
    }
  }
}

let timesheetsLoadRevision = 0;

async function refreshTimesheets() {
  if (!requireDom(yearSelect, "yearSelect")) return false;
  if (!requireDom(timesheetsList, "timesheetsList")) return false;
  if (!requireDom(overtimeYearEl, "overtimeYear")) return false;
  if (!requireDom(overtimeRemainingEl, "overtimeRemaining")) return false;
  if (!requireDom(yearNetIncomeEl, "yearNetIncome")) return false;
  if (!requireDom(yearTaxPaidEl, "yearTaxPaid")) return false;

  const y = Number(yearSelect.value);
  const revision = ++timesheetsLoadRevision;

  setStatus("Загружаю табели…", "busy");
  setError(null);

  let rows;
  try {
    rows = await listMyTimesheetsByYear(y, { withPayload: true });
  } catch (error) {
    if (revision !== timesheetsLoadRevision) return false;
    setStatus("Ошибка загрузки", "err");
    setError(error?.message || "Не удалось загрузить итоги года.");
    return false;
  }
  if (revision !== timesheetsLoadRevision) return false;
  const hired = parseProfileDate(currentProfile?.employment_date);
  if (hired) {
    const firstMonth = hired.getFullYear() * 12 + hired.getMonth();
    // An entire pre-hire month can be saved as НТ by the timesheet.
    // Keep the month of hire, including its pre-hire days, and leave stored rows untouched.
    rows = rows.filter((row) => Number(row?.year) * 12 + Number(row?.month) >= firstMonth);
  }
  if (currentProfile?.branch === CHATEAU_ALVISA_BRANCH && y === 2026) {
    rows = await Promise.all(rows.map(async (row) => {
      if (!row?.payload || !Number.isInteger(row.month) || hasDatedPay(row.payload)) return row;
      const calendar = await getProductionCalendarMonth(y, row.month, { branch: currentProfile.branch });
      return { ...row, payload: mergeProductionCalendarDefaults(row.payload, calendar) };
    }));
    if (revision !== timesheetsLoadRevision) return false;
  }
  rows = await Promise.all(rows.map(async row => {
    if (!hasDatedPay(row.payload)) return row;
    const payload = await hydrateDatedPay(row.payload, row.year, row.month);
    const calculated = calculateDatedPay(payload, currentProfile);
    return { ...row, payload: { ...payload, paySummary: { ...payload.paySummary, calculated } } };
  }));
  if (revision !== timesheetsLoadRevision) return false;
  loadedYear = y;
  const startedRows = rows.filter((row) => isTimesheetMonthStarted(row?.year, row?.month));

  payloadByMonth = new Map();
  for (const r of startedRows) {
    if (r && typeof r.month === "number" && r.payload) payloadByMonth.set(r.month, r.payload);
  }

  timesheetsList.innerHTML = "";

  let yearBalanceSigned = 0;
  let yearNetIncome = 0;
  let yearTaxPaid = 0;

  for (const r of startedRows) {
    if (!r?.payload) continue;

    yearBalanceSigned += computeMonthOvertimeSigned(r.payload);

    const money = resolveMoneySummaryFromPayload(r.payload, currentProfile);
    yearNetIncome += Number(money.net) || 0;
    yearTaxPaid += Number(money.tax) || 0;
  }

  const adjustedYearBalance = yearBalanceSigned;

  const usedForLimit = Math.max(0, adjustedYearBalance);
  const overtimeLimit = getOvertimeLimitForYear(y);
  const remaining = Math.max(0, overtimeLimit - usedForLimit);

  overtimeYearEl.textContent = formatHoursSigned(adjustedYearBalance);
  overtimeRemainingEl.textContent = formatHoursPlain(remaining);
  yearNetIncomeText = formatMoney(yearNetIncome);
  yearTaxPaidText = formatMoney(yearTaxPaid);
  applyProfileYearVisibility();

  if (overtimeAdjustmentEl) {
    overtimeAdjustmentEl.textContent = "Отпуска и больничные уже учтены в личной норме. Повторного вычитания часов нет.";
    overtimeAdjustmentEl.classList.remove("hidden");
  }

  updateOvertimeLimitUi(y, overtimeLimit);
  applyOvertimeProgress(usedForLimit, overtimeLimit);

  if (!startedRows.length) {
    const empty = document.createElement("div");
    empty.className = "rounded-3xl bg-slate-950/25 p-4 ring-1 ring-white/10 text-sm text-slate-300/90";
    empty.textContent = rows.length
      ? "Будущие табели появятся здесь и попадут в итоги после начала своего месяца."
      : hired && y < hired.getFullYear()
        ? "Табели за годы до трудоустройства не отображаются."
        : "Пока нет сохранённых табелей за этот год.";
    timesheetsList.appendChild(empty);
    setStatus(rows.length ? "Будущие табели пока не учитываются" : "Нечего показывать", "neutral");
    return true;
  }

  startedRows.sort((a, b) => (a.month ?? 0) - (b.month ?? 0));
  const yearEndForecast = buildYearEndForecast(startedRows);
  for (const row of startedRows) timesheetsList.appendChild(createTimesheetCard(row, yearEndForecast));

  setStatus("Готово", "ok");

  return true;
}

async function saveProfile() {
  if (!requireDom(displayNameInput, "displayNameInput")) return;
  if (!requireDom(branchSelect, "branchSelect")) return;
  if (!requireDom(employmentDateInput, "employmentDateInput")) return;
  if (!requireDom(okladInput, "okladInput")) return;

  const displayName = displayNameInput.value.trim();
  const branch = branchSelect ? String(branchSelect.value || "") : "";
  const weeklyHours = normalizeWeeklyHours(weeklyHoursSelect?.value);
  const employmentDate = normalizeEmploymentDateInput(employmentDateInput.value);
  const oklad = parseNumber(okladInput.value);
  const taxPercentText = String(taxRateInput?.value ?? "13").trim();
  const taxPercent = taxPercentText ? parseNumber(taxPercentText) : 13;
  if (!Number.isFinite(taxPercent) || taxPercent < 0 || taxPercent > 100) {
    setError("Налог должен быть числом от 0 до 100%.");
    taxRateInput?.focus();
    return;
  }
  const position = positionSelect ? String(positionSelect.value || "") : "";
  const positionChanged = positionSelect && !positionSelect.disabled && position !== (currentProfile?.position ?? "");
  const gender = genderSelect ? String(genderSelect.value || "") : "";

  if (displayName && displayName.length < 2) {
    setError("Имя слишком короткое (минимум 2 символа).");
    return;
  }
  if (displayName.length > 120) {
    setError("ФИО слишком длинное (максимум 120 символов).");
    return;
  }
  if (okladInput.value.trim() && (!Number.isFinite(oklad) || oklad < 0 || oklad > 1000000000)) {
    setError("Оклад должен быть числом от 0 до 1 000 000 000.");
    return;
  }
  if (positionChanged && (position ? !positionCatalog?.positions?.some((item) => item.value === position) : positionCatalog?.department_key)) {
    setError("Выберите должность из доступного списка.");
    return;
  }
  if (gender && gender !== "male" && gender !== "female") {
    setError("Пол должен быть: мужской или женский.");
    return;
  }
  if (!BRANCH_VALUES.has(branch)) {
    setError("Некорректный филиал.");
    return;
  }
  if (!weeklyHours) {
    setError("Некорректная норма недели.");
    return;
  }
  if (employmentDateInput.value.trim() && !employmentDate) {
    setError("Введите дату трудоустройства в формате ДД.ММ.ГГГГ.");
    return;
  }
  if (employmentDate) {
    const parsedEmploymentDate = parseProfileDate(employmentDate);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (parsedEmploymentDate < new Date(1950, 0, 1) || parsedEmploymentDate > today) {
      setError("Дата трудоустройства должна быть между 01.01.1950 и сегодняшним днём.");
      return;
    }
  }

  setStatus("Сохраняю…", "busy");
  setError(null);

  const needsHistoryRefresh = positionChanged || gender !== (currentProfile?.gender ?? '') || branch !== (currentProfile?.branch ?? '') ||
    weeklyHours !== normalizeWeeklyHours(currentProfile?.weekly_hours) || employmentDate !== (currentProfile?.employment_date ?? null) ||
    oklad !== Number(currentProfile?.oklad) || taxPercent / 100 !== normalizeTaxRate(currentProfile?.tax_rate);
  const previousProfile = { ...currentProfile };
  try {
    await updateMyProfile({
      displayName: displayName || null,
      branch: branch || null,
      weeklyHours,
      taxRate: taxPercent / 100,
      employmentDate: employmentDate || null,
      oklad: okladInput.value.trim() ? oklad : null,
      position: positionChanged ? position || null : undefined,
      gender: gender || null,
    });

    BASE_DAY_HOURS = getBaseDayHoursByProfile({ gender, branch, weekly_hours: weeklyHours });

    await refreshProfile();
    if (needsHistoryRefresh) await refreshTimesheets();

    if (profileJustCompleted(previousProfile, currentProfile)) {
      setStatus("Профиль заполнен", "ok");
      try {
        const { offerInstallAfterProfile } = await import('./features/installOnboarding.js');
        if (await offerInstallAfterProfile(currentProfile) === 'aborted') return;
      } catch { /* Optional installation must not turn a saved profile into an error. */ }
    }

    if (mustCompleteProfile) {
      if (isProfileCompleteForTimesheet(currentProfile)) {
        setStatus("Профиль заполнен", "ok");
        location.href = nextAfterProfile;
        return;
      }

      const missingLabels = getMissingRequiredProfileLabels(currentProfile);
      applyRequiredFieldHighlights(currentProfile);
      renderProfileRequiredNotice(currentProfile);
      focusFirstMissingRequiredField(currentProfile);
      setError(`Профиль ещё не заполнен. Обязательные поля: ${missingLabels.join(", ")}.`);
      setStatus("Заполните обязательные поля", "err");
      return;
    }

    setStatus("Сохранено", "ok");
  } catch (e) {
    setStatus("Ошибка сохранения", "err");
    const message = String(e?.message || "");
    setError(message.includes("DEPARTMENT_LEADER_POSITION_RESERVED")
      ? "Эта должность закреплена за подтвержденным руководителем отдела. Выберите другую должность."
      : message.includes("POSITION_CHANGE_LOCKED")
        ? "Овнер запретил изменение должности для этого профиля."
        : message.includes("POSITION_NOT_ALLOWED")
          ? "Эта должность недоступна для вашего отдела. Обновите профиль и выберите должность из списка."
          : message || "Не удалось сохранить профиль.");
  }
}

/* ========= events ========= */

bindLogoutConfirmation({
  button: logoutBtn,
  confirmDialog,
  signOut,
  redirect: () => {
    location.href = "login.html?next=profile.html";
  },
});

saveProfileBtn?.addEventListener("click", async (e) => {
  e.preventDefault();
  await saveProfile();
});

refreshBtn?.addEventListener("click", async () => {
  if (syncUnsavedProfileFields() && !await confirmDialog({title:'Обновить профиль?',message:'Несохранённые изменения полей будут заменены данными с сервера.',confirmText:'Обновить',cancelText:'Оставить изменения'})) return;
  try {
    await refreshProfile();
    await Promise.all([refreshTimesheets(), refreshVacationBalance()]);
  } catch (e) {
    setStatus("Ошибка", "err");
    setError(e?.message || "Не удалось обновить данные.");
  }
});

for (const field of [displayNameInput, positionSelect, genderSelect, branchSelect, weeklyHoursSelect, employmentDateInput, okladInput, taxRateInput]) {
  field?.addEventListener('input', syncUnsavedProfileFields);
  field?.addEventListener('change', syncUnsavedProfileFields);
}

yearSelect?.addEventListener("change", async () => {
  await refreshTimesheets();
});

vacationBalanceSaveBtn?.addEventListener("click", () => void saveVacationBalanceSnapshot());
vacationCalculateBtn?.addEventListener("click", () => void calculateVacationPlan());
vacationCalendarBtn?.addEventListener("click", openVacationCalendar);
vacationCalendarCloseBtn?.addEventListener("click", closeVacationCalendar);
vacationCalendarPrevBtn?.addEventListener("click", () => void loadVacationCalendar(vacationCalendarActiveYear - 1));
vacationCalendarNextBtn?.addEventListener("click", () => void loadVacationCalendar(vacationCalendarActiveYear + 1));
vacationCalendarOverlay?.addEventListener("click", (event) => {
  if (event.target === vacationCalendarOverlay) closeVacationCalendar();
});

/* ===== Avatar events ===== */

avatarUploadBtn?.addEventListener("click", () => {
  setError(null);
  setAvatarHint("");
  avatarFileInput?.click();
});

avatarFileInput?.addEventListener("change", async () => {
  const file = avatarFileInput?.files?.[0];
  if (!file) return;

  try {
    setError(null);
    setStatus("Загружаю аватар…", "busy");
    setAvatarHint("Загрузка…");

    try {
      const localUrl = URL.createObjectURL(file);
      setAvatarUI(localUrl, displayNameEl?.textContent || "A");
    } catch {}

    const url = await uploadAvatar(file);
    setAvatarUI(url, displayNameEl?.textContent || "A");

    setAvatarHint("Готово");
    setStatus("Профиль обновлён", "ok");
  } catch (e) {
    setAvatarHint("");
    setStatus("Ошибка", "err");
    setError(e?.message || "Не удалось загрузить аватар.");
    try {
      await refreshProfile();
    } catch {}
  } finally {
    if (avatarFileInput) avatarFileInput.value = "";
  }
});

avatarRemoveBtn?.addEventListener("click", async () => {
  const ok = await confirmDialog({
    title: "Удалить аватар?",
    message: "Фото профиля будет удалено из личного кабинета.",
    confirmText: "Удалить",
    cancelText: "Оставить",
    tone: "danger",
  });
  if (!ok) return;

  try {
    setError(null);
    setStatus("Удаляю аватар…", "busy");
    setAvatarHint("Удаление…");

    await removeAvatar();

    const name = displayNameEl?.textContent || "A";
    setAvatarUI(null, name);

    setAvatarHint("Удалено");
    setStatus("Профиль обновлён", "ok");
  } catch (e) {
    setAvatarHint("");
    setStatus("Ошибка", "err");
    setError(e?.message || "Не удалось удалить аватар.");
    try {
      await refreshProfile();
    } catch {}
  }
});

suggestPositionBtn?.addEventListener("click", openCustomPositionModal);

customPositionCloseBtn?.addEventListener("click", () => closeCustomPositionModal());
customPositionSaveBtn?.addEventListener("click", saveCustomPosition);
customPositionInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    saveCustomPosition();
  }
});
customPositionOverlay?.addEventListener("click", (event) => {
  if (event.target === customPositionOverlay) closeCustomPositionModal();
});
missingDepartmentBtn?.addEventListener("click", () => {
  closeCustomPositionModal();
  openIdeaDialog({
    prefill: "Предлагаю добавить новый отдел: ",
    openSiteForm: true,
  });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !vacationCalendarOverlay?.classList.contains("hidden")) {
    closeVacationCalendar();
    return;
  }
  if (event.key === "Escape" && !customPositionOverlay?.classList.contains("hidden")) {
    closeCustomPositionModal();
  }
});

hardenProfileAutofill();
bindEmploymentDateCalendar(employmentDateInput, document.getElementById("employmentCalendarBtn"), document.getElementById("employmentCalendar"));
for (const field of [displayNameInput, okladInput, taxRateInput].filter(Boolean)) {
  field.addEventListener("beforeinput", markProfileTextInputTouched);
  field.addEventListener("keydown", markProfileFieldsTouched);
  field.addEventListener("paste", markProfileFieldsTouched);
  field.addEventListener("drop", markProfileFieldsTouched);
  field.addEventListener("compositionstart", markProfileFieldsTouched);
}
for (const field of [positionSelect, genderSelect, branchSelect, weeklyHoursSelect, employmentDateInput].filter(Boolean)) {
  field.addEventListener("pointerdown", markProfileFieldsTouched);
  field.addEventListener("keydown", markProfileFieldsTouched);
  field.addEventListener("change", markProfileFieldsTouched);
  field.addEventListener('change', updateEffectiveWeeklyNorm);
}

employmentDateInput?.addEventListener("mouseenter", updateEmploymentDateHint);
employmentDateInput?.addEventListener("focus", updateEmploymentDateHint);
employmentDateInput?.addEventListener("input", updateEmploymentDateHint);
employmentDateInput?.addEventListener("change", () => {
  markProfileFieldsTouched();
  updateEmploymentDateHint();
});

setupProfileMoneyControls();

/* ========= boot ========= */

const profilePageLoadToken = beginPageDataRequest({
  label: "Загружаем личный кабинет…",
  critical: true,
});

(async () => {
  let session;
  try {
    session = await requireSession();
  } catch {
    finishPageDataRequest(profilePageLoadToken);
    location.href = "login.html?next=profile.html";
    return;
  }

  startPresenceHeartbeat("Профиль");

  const now = new Date();
  if (vacationStartInput) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    vacationStartInput.min = formatLocalDate(now);
    vacationStartInput.value = formatLocalDate(tomorrow);
  }

  fillYearOptions(now.getFullYear());

  try {
    await refreshProfile();
    const [timesheetsReady] = await Promise.all([
      refreshTimesheets(),
      refreshVacationBalance(),
    ]);
    if (!timesheetsReady) {
      throw new Error("Не удалось загрузить данные личного кабинета.");
    }
    finishPageDataRequest(profilePageLoadToken);
  } catch (e) {
    setStatus("Ошибка загрузки", "err");
    setError(e?.message || "Не удалось загрузить данные кабинета.");
    finishPageDataRequest(profilePageLoadToken, { failed: true });
  }
})();

// ===== Кнопки обучения =====
const tourCalcBtn = document.getElementById("tourCalcBtn");
const tourTableBtn = document.getElementById("tourTableBtn");
const tourProfileBtn = document.getElementById("tourProfileBtn");

if (tourCalcBtn) {
  tourCalcBtn.addEventListener("click", () => {
    window.location.href = "calculator.html?tour=calculator";
  });
}
if (tourTableBtn) {
  tourTableBtn.addEventListener("click", () => {
    window.location.href = "table.html?tour=table";
  });
}
if (tourProfileBtn) {
  tourProfileBtn.addEventListener("click", () => {
    window.location.href = "profile.html?tour=profile";
  });
}
