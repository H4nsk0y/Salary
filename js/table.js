
import { parseNumber, BONUS_RATE, TAX_RATE, NIGHT_EXTRA_RATE, computeSalary, computePaymentSplit, normalizeTaxRate } from "./calc.js?v=20261203-1";
import { requireSession } from "./auth.js";
import { beginPageTiming } from "./performanceTelemetry.js";
import { paymentCountdown, moscowDay } from "./features/paymentTime.js";
import { hasDatedPay, hydrateDatedPay, calculateDatedPay, datedDayNorm } from './features/datedPay.js';
import { hasRecordedPaidLeavePayment, syncPaidLeavePaymentControls, bindNoPaidLeavePayment } from "./features/paidLeavePayments.js";
import { readableClientError } from "./clientErrorInsights.js";
import { saveOfflineTimesheet } from "./features/offlineTimesheets.js";
import { resolvePaymentDate as resolveCalendarPaymentDate } from "./features/paymentCalendar.js";
import { findMyShiftReplacementCandidates, getMyProfile, getMyDepartmentMembershipKey, getMyManagedDepartment, listMyTimesheetsBefore, loadTimesheet, reportMyShiftUnavailable, saveMyTimesheetActual, saveTimesheet, sendPushNotifications } from "./db.js";
import { startPresenceHeartbeat } from "./presence.js";
import { setUiStatus } from "./uiStatus.js";
import { isTimesheetAutosaveDisabled, isManualSaveWarningEnabled } from "./features/autosavePreference.js?v=20261203-1";
import { scheduleAdjacentMonthPrefetch } from "./features/monthPrefetch.js";
import { createSerialTaskQueue } from "./asyncTasks.js";
import {
  normalizeShiftComments,
  openShiftCommentDialog,
  updateShiftCommentCell,
} from "./shiftComments.js";
import {
  buildProfileCompletionUrl,
  getMissingRequiredProfileFields,
  getMissingRequiredProfileLabels,
} from "./profileCompletion.js";

import {
  createMoneyAccessGuard,
  EYE_ICON,
  EYE_OFF_ICON,
  isMoneyProtectionEnabled,
  setRevealButtonState,
} from "./moneyPrivacy.js";
import { buildPayDifferenceInsight } from "./payDifference.js";
import {
  calculateVacationPayFromHistory,
  countPaidVacationDays,
  vacationPayUnavailableHint,
} from "./vacationPay.js?v=20261218-1";
import { downloadShiftCalendar } from "./calendarExport.js";
import { getNightSequenceDisplay, isWorkDepartureDay } from "./timesheetView.js?v=20260823-2";
import {
  getProductionCalendarMonth,
  shouldApplyProductionCalendar,
} from "./productionCalendar.js";
import {
  hardenTimesheetInput,
  rejectUnexpectedTimesheetAutofill,
  restoreUnfocusedNumericInput,
} from "./timesheetInput.js?v=20261122-1";
import { confirmDialog } from "./modal.js";
import { setupPaymentExplanations } from "./features/paymentExplanations.js";
import { shouldNavigateGrid } from "./features/gridKeyboard.js";

import {
  CHATEAU_ALVISA_BRANCH,
  DEFAULT_DAY_HOURS,
  DEFAULT_WEEKLY_HOURS,
  DISMISSED_LEAVE_TYPE,
  FEMALE_DAY_HOURS,
  formatHourForInput,
  getBaseDayHoursByProfile,
  getWeeklyHoursByProfile,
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

const isDraftMode = new URL(location.href).searchParams.get("draft") === "1";
let draftSeed = null;
const draftSeedReady = isDraftMode && window.opener ? new Promise((resolve) => {
  const source = window.opener;
  const receive = (event) => {
    if (event.origin !== location.origin || event.source !== source || event.data?.type !== "alvisa-draft-seed") return;
    draftSeed = event.data.seed;
    finish();
  };
  const finish = () => {
    window.removeEventListener("message", receive);
    clearTimeout(timeout);
    window.opener = null;
    resolve();
  };
  const timeout = setTimeout(finish, 5000);
  window.addEventListener("message", receive);
  source.postMessage({ type: "alvisa-draft-ready" }, location.origin);
}) : Promise.resolve();

document.body.classList.add("is-loaded");

const prefersReducedMotion =
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
const rubFormatters = new Map();
const numberAnimationFrames = new WeakMap();

const HAZARD_POSITION_RATE = 0.04;

let BASE_DAY_HOURS = DEFAULT_DAY_HOURS;
let LEAVE_HOURS_PER_DAY = DEFAULT_DAY_HOURS;

const MAX_HOURS_PER_DAY = 24;
const ADVANCE_PAYMENT_DAY = 25;
const REMAINING_PAYMENT_DAY = 10;
const SHORT_DAY_REDUCTION_HOURS = 1;

let focusDayIndex = null;
let selectedShiftIndex = null;
let mobileSelectedIdx = 0;
let dismissedBeforeMonth = false;

const adminLink = document.getElementById("adminLink");
const saveBtn = document.getElementById("saveBtn");
const exportCalendarBtn = document.getElementById("exportCalendarBtn");
const findReplacementBtn = document.getElementById("findReplacementBtn");
const shiftUnavailableBtn = document.getElementById("shiftUnavailableBtn");
const saveStatus = document.getElementById("saveStatus");
const readOnlyNotice = document.getElementById("readOnlyNotice");

const monthSelect = document.getElementById("monthSelect");
const yearSelect = document.getElementById("yearSelect");

const monthNames = ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"];
const DOW_SHORT = ["Вс","Пн","Вт","Ср","Чт","Пт","Сб"];
const monthYearDisplay = document.getElementById("monthYearDisplay");

const okladInput = document.getElementById("okladInput");
const okladPeekBtnInitial = document.getElementById("okladInputPeekBtn");
const useProfileOkladBtn = document.getElementById("useProfileOkladBtn");
const monthStatusBadge = document.getElementById("monthStatusBadge");

const payResultsWrap = document.getElementById("payResultsWrap");
const payPeekBtnInitial = document.getElementById("payPeekBtn");
const payPeekText = document.getElementById("payPeekText");
const payPeekIcon = document.getElementById("payPeekIcon");
const payWarningsBox = document.getElementById("payWarningsBox");
const paymentCountdownCard = document.getElementById("paymentCountdownCard");
const paymentCountdownValue = document.getElementById("paymentCountdownValue");
const paymentCountdownHint = document.getElementById("paymentCountdownHint");
const actualConfirmHint = document.getElementById("actualConfirmHint");
const paidLeaveHint = document.getElementById("paidLeaveHint");

const actualNetInput = document.getElementById("actualNetInput");
const actualAdvanceInput = document.getElementById("actualAdvanceInput");
const actualRemainingInput = document.getElementById("actualRemainingInput");
const actualPaidLeaveNetInput = document.getElementById("actualPaidLeaveNetInput");
const actualPaidLeaveTaxInput = document.getElementById("actualPaidLeaveTaxInput");

const fillActualFromCalcBtn = document.getElementById("fillActualFromCalcBtn");
const recognizePayslipBtn = document.getElementById("recognizePayslipBtn");
const payslipFileInput = document.getElementById("payslipFileInput");
const confirmActualBtn = document.getElementById("confirmActualBtn");
const clearActualBtn = document.getElementById("clearActualBtn");

const normHint = document.getElementById("normHint");

const netPayEl = document.getElementById("netPay");
const moneySummaryEl = document.getElementById("moneySummary");
const hourRateNetEl = document.getElementById("hourRateNet");
const nightHourNetEl = document.getElementById("nightHourNet");
const holidayExtraGrossEl = document.getElementById("holidayExtraGross");
const baseFactGrossEl = document.getElementById("baseFactGross");
const bonusGrossEl = document.getElementById("bonusGross");
const nightExtraGrossEl = document.getElementById("nightExtraGross");
const grossPayEl = document.getElementById("grossPay");
const taxPayEl = document.getElementById("taxPay");
const advancePayEl = document.getElementById("advancePay");
const remainingPayEl = document.getElementById("remainingPay");
const vacationPayEstimateEl = document.getElementById("vacationPayEstimate");
const vacationPayEstimateHint = document.getElementById("vacationPayEstimateHint");

const totalHoursEl = document.getElementById("totalHours");
const dayNightHoursEl = document.getElementById("dayNightHours");
const normMonthEl = document.getElementById("normMonth");
const normEffectiveEl = document.getElementById("normEffective");
const overtimeEl = document.getElementById("overtime");

const normFirstHalfEl = document.getElementById("normFirstHalf");
const workedFirstHalfEl = document.getElementById("workedFirstHalf");

const headerRow = document.getElementById("headerRow");
const dayRow = document.getElementById("dayRow");
const nightRow = document.getElementById("nightRow");
const tableScrollable = document.getElementById("tableScrollable");
const classicTimesheetView = document.getElementById("classicTimesheetView");
const calendarTimesheetView = document.getElementById("calendarTimesheetView");
const agendaTimesheetView = document.getElementById("agendaTimesheetView");
const timesheetCalendarGrid = document.getElementById("timesheetCalendarGrid");
const timesheetAgendaList = document.getElementById("timesheetAgendaList");
const timesheetViewButtons = [...document.querySelectorAll("[data-timesheet-view-button]")];
const timesheetViewToolbar = document.querySelector(".timesheet-view-toolbar");
const timesheetWorkDaysOnly = document.getElementById("timesheetWorkDaysOnly");
const timesheetWorkDaysOnlyLabel = document.getElementById("timesheetWorkDaysOnlyLabel");
const timesheetGuideGrid = document.querySelector(".timesheet-guide-grid");
const timesheetSummary = document.querySelector(".timesheet-summary");

const timesheetDayEditor = document.getElementById("timesheetDayEditor");
const timesheetDayEditorTitle = document.getElementById("timesheetDayEditorTitle");
const timesheetDayEditorClose = document.getElementById("timesheetDayEditorClose");
const timesheetDayEditorDay = document.getElementById("timesheetDayEditorDay");
const timesheetDayEditorNight = document.getElementById("timesheetDayEditorNight");
const timesheetDayEditorHoliday = document.getElementById("timesheetDayEditorHoliday");
const timesheetDayEditorTransferred = document.getElementById("timesheetDayEditorTransferred");
const timesheetDayEditorShort = document.getElementById("timesheetDayEditorShort");
const timesheetDayEditorComment = document.getElementById("timesheetDayEditorComment");
const timesheetDayEditorFindReplacement = document.getElementById("timesheetDayEditorFindReplacement");
const timesheetDayEditorUnavailable = document.getElementById("timesheetDayEditorUnavailable");
const timesheetDayEditorHint = document.getElementById("timesheetDayEditorHint");

const shiftReplacementOverlay = document.getElementById("shiftReplacementOverlay");
const shiftReplacementTitle = document.getElementById("shiftReplacementTitle");
const shiftReplacementIntro = document.getElementById("shiftReplacementIntro");
const shiftReplacementList = document.getElementById("shiftReplacementList");
const shiftReplacementClose = document.getElementById("shiftReplacementClose");

const mPrevDayBtn = document.getElementById("mPrevDay");
const mNextDayBtn = document.getElementById("mNextDay");
const mTodayBtn = document.getElementById("mToday");
const mHolidayBtn = document.getElementById("mHolidayBtn");
const mTransferredBtn = document.getElementById("mTransferredBtn");
const mShortBtn = document.getElementById("mShortBtn");
const mDayLabel = document.getElementById("mDayLabel");

const okladPanel = document.getElementById("okladPanel");
const helpPanel = document.getElementById("helpPanel");

let profileCompletionGateEl = null;
let personalTimesheetReadOnly = false;
let canReportShiftUnavailable = false;
let canFindShiftReplacement = false;
const TIMESHEET_VIEW_STORAGE_KEY = "alvisa-timesheet-view-v1";
const TIMESHEET_WORK_FILTER_STORAGE_KEY = "alvisa-timesheet-work-days-only-v1";
const TIMESHEET_VIEWS = new Set(["classic", "calendar", "agenda"]);
let activeTimesheetView = "classic";
let activeDayEditorIndex = null;
let showWorkDepartureDaysOnly = false;

function applyPersonalTimesheetEditability() {
  readOnlyNotice?.classList.toggle("hidden", !personalTimesheetReadOnly);
  document.getElementById("draftNotice")?.classList.toggle("hidden", !isDraftMode);
  document.getElementById("draftBtn")?.classList.toggle("hidden", isDraftMode || profileRole === "owner");
  document.getElementById("realTimesheetLink")?.classList.toggle("hidden", !isDraftMode);
  if (isDraftMode) {
    const heading = document.querySelector(".timesheet-heading span");
    if (heading) heading.textContent = "Черновик табеля";
    document.title = "Черновик табеля — ALVISA SALARY";
  }
  document.querySelector(".actual-payments-panel")?.classList.toggle("hidden", isDraftMode);
  if (saveBtn) saveBtn.classList.toggle("hidden", isDraftMode);

  if (saveBtn) {
    saveBtn.disabled = personalTimesheetReadOnly;
    const label = personalTimesheetReadOnly ? "Только просмотр" : "Сохранить";
    saveBtn.setAttribute("aria-label", label);
    saveBtn.dataset.tooltip = label;
    const hiddenLabel = saveBtn.querySelector(".sr-only");
    if (hiddenLabel) hiddenLabel.textContent = label;
    saveBtn.classList.toggle("cursor-not-allowed", personalTimesheetReadOnly);
    saveBtn.classList.toggle("opacity-60", personalTimesheetReadOnly);
  }

  const editControls = [
    mHolidayBtn,
    mTransferredBtn,
    mShortBtn,
    okladInput,
    useProfileOkladBtn,
  ];

  for (const control of editControls) {
    if (control) control.disabled = personalTimesheetReadOnly;
  }

  for (const input of [...dayInputs, ...nightInputs]) {
    if (input) input.disabled = personalTimesheetReadOnly || input.disabled;
  }

  syncDayEditor();

  shiftUnavailableBtn?.classList.toggle("hidden", !canReportShiftUnavailable);
  findReplacementBtn?.classList.toggle("hidden", !canFindShiftReplacement);

  if (personalTimesheetReadOnly) {
    setSaveStatus("Только просмотр", "ok");
  }
}

function applyAutoCollapsedPanels(profile) {
  if (profile?.auto_collapse_table_panels !== true) return;

  okladPanel?.removeAttribute("open");
  helpPanel?.removeAttribute("open");
}

function renderProfileCompletionGate(profile) {
  if (profileCompletionGateEl) return;

  const missingKeys = getMissingRequiredProfileFields(profile);
  const missingLabels = getMissingRequiredProfileLabels(profile);
  const nextUrl = `${location.pathname}${location.search}${location.hash}`;
  const profileUrl = buildProfileCompletionUrl(nextUrl, missingKeys);

  document.body.classList.add("overflow-hidden");
  setSaveStatus("Заполните профиль", "err");
  setError(`Табель временно недоступен. Заполните профиль: ${missingLabels.join(", ")}.`);

  const gate = document.createElement("div");
  gate.id = "profileCompletionGate";
  gate.className = "fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/88 px-4 backdrop-blur-sm";

  gate.innerHTML = `
    <div class="w-full max-w-2xl rounded-3xl border border-amber-400/20 bg-slate-900/95 p-6 md:p-8 text-slate-100 shadow-2xl">
      <div class="inline-flex items-center rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/20">
        Табель временно заблокирован
      </div>

      <h2 class="mt-4 text-2xl md:text-3xl font-bold tracking-tight">
        Сначала заполните профиль
      </h2>

      <p class="mt-3 text-sm md:text-base text-slate-300">
        Чтобы табель считал часы, норму и зарплату корректно, нужно заполнить обязательные поля профиля.
      </p>

      <div class="mt-5 flex flex-wrap gap-2">
        ${missingLabels.map((label) => `
          <span class="rounded-full bg-rose-500/12 px-3 py-1.5 text-sm font-medium text-rose-200 ring-1 ring-rose-400/20">
            ${label}
          </span>
        `).join("")}
      </div>

      <div class="mt-6 rounded-2xl bg-white/5 p-4 text-sm text-slate-300 ring-1 ring-white/10">
        После сохранения профиля табель станет доступен автоматически.
      </div>

      <div class="mt-6 flex flex-col gap-3 sm:flex-row">
        <a
          href="${profileUrl}"
          class="inline-flex items-center justify-center rounded-2xl bg-indigo-500 px-5 py-3 text-sm font-semibold text-white transition-all hover:bg-indigo-400"
        >
          Заполнить профиль
        </a>

        <a
          href="index.html"
          class="inline-flex items-center justify-center rounded-2xl bg-white/5 px-5 py-3 text-sm font-semibold text-slate-200 ring-1 ring-white/10 transition-all hover:bg-white/10"
        >
          Перейти в калькулятор
        </a>
      </div>
    </div>
  `;

  document.body.appendChild(gate);
  profileCompletionGateEl = gate;
}

function ensureShortDayStyles() {
  if (document.getElementById("shortDayStyles")) return;
  const st = document.createElement("style");
  st.id = "shortDayStyles";
  st.textContent = `
    .short-col { background-color: rgba(16, 185, 129, 0.18) !important; }
    .timesheet-table th.short-col { background-color: rgba(16, 185, 129, 0.22) !important; color: rgba(167, 243, 208, 0.95) !important; }
    .focus-col { box-shadow: inset 0 0 0 2px rgba(56, 189, 248, 0.6) !important; }
    .timesheet-table th.focus-col { color: rgba(224, 231, 255, 0.95) !important; }
  `;
  document.head.appendChild(st);
}
ensureShortDayStyles();

function setSaveStatus(text, tone = "neutral") {
  setUiStatus(saveStatus, text, tone, { accent: "ring" });
}

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

function bump(el) {
  if (prefersReducedMotion || !el) return;
  el.classList.remove("pop");
  el.offsetWidth;
  el.classList.add("pop");
}

function animateNumber(el, to, formatter, durationMs = 520) {
  if (!el) return;
  const activeFrame = numberAnimationFrames.get(el);
  if (activeFrame) {
    cancelAnimationFrame(activeFrame);
    numberAnimationFrames.delete(el);
  }
  if (prefersReducedMotion || !Number.isFinite(to)) {
    el.textContent = formatter(to);
    el.dataset.value = String(to);
    return;
  }
  const from = Number.isFinite(Number(el.dataset.value)) ? Number(el.dataset.value) : 0;
  if (Math.abs(to - from) < 0.01) {
    el.textContent = formatter(to);
    el.dataset.value = String(to);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / durationMs);
    const k = easeOutCubic(t);
    el.textContent = formatter(from + (to - from) * k);
    if (t < 1) numberAnimationFrames.set(el, requestAnimationFrame(tick));
    else {
      el.textContent = formatter(to);
      el.dataset.value = String(to);
      numberAnimationFrames.delete(el);
    }
  }
  numberAnimationFrames.set(el, requestAnimationFrame(tick));
}

function formatRub(value, digits = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  if (!rubFormatters.has(digits)) {
    rubFormatters.set(digits, new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: digits,
    }));
  }
  return rubFormatters.get(digits).format(n);
}

function formatDateTime(value) {
  if (!value) return "—";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getHazardRateByPosition(position) {
  const p = String(position ?? "").trim().toLowerCase();
  if (p === "loader" || p === "грузчик") return HAZARD_POSITION_RATE;
  return 0;
}

function currentNormProfile() {
  return {
    gender: profileGender,
    branch: profileBranch,
    weekly_hours: profileWeeklyHours,
  };
}

function createNormSnapshot(profile = currentNormProfile(), baseDayHours = null) {
  const existing = normalizeNormSnapshot(currentLoadedPayload?.normSnapshot);
  const resolvedBaseDayHours = Number(baseDayHours ?? getBaseDayHoursByProfile(profile));
  if (existing && Math.abs(existing.baseDayHours - resolvedBaseDayHours) < 0.001) {
    return existing;
  }

  const weeklyHours = getWeeklyHoursByProfile(profile);
  return {
    weeklyHours,
    baseDayHours: Number(resolvedBaseDayHours.toFixed(2)),
    gender: profile?.gender ?? null,
    branch: profile?.branch ?? null,
  };
}

function applyNormContextFromPayload(payload) {
  if (normalizeWeeklyHours(profileWeeklyHours) !== null) {
    BASE_DAY_HOURS = getBaseDayHoursByProfile(currentNormProfile());
    LEAVE_HOURS_PER_DAY = BASE_DAY_HOURS;
    return;
  }

  const snapshot = normalizeNormSnapshot(payload?.normSnapshot);
  BASE_DAY_HOURS = snapshot?.baseDayHours ?? getBaseDayHoursByProfile(currentNormProfile());
  LEAVE_HOURS_PER_DAY = BASE_DAY_HOURS;
}

function setError(msg) {
  msg = readableClientError(msg);
  const box = document.getElementById("errorBox");
  if (!box) return;
  if (!msg) {
    box.classList.add("hidden");
    box.textContent = "";
    box.classList.remove("shake");
    return;
  }
  box.classList.remove("hidden");
  box.textContent = msg;
  box.classList.remove("shake");
  box.offsetWidth;
  box.classList.add("shake");
}

function isWeekendByIndex(y, m, dayIndex0) {
  const d = new Date(y, m, dayIndex0 + 1).getDay();
  return d === 0 || d === 6;
}

function parseHoursOrLeave(raw) {
  const leave = normalizeLeaveToken(raw);
  if (leave) return { kind: "leave", leave };
  const n = parseNumber(raw);
  if (!Number.isFinite(n)) return { kind: "invalid" };
  return { kind: "hours", hours: n };
}

function formatMoneyForInput(value) {
  if (value == null) return "";
  if (typeof value === "string" && value.trim() === "") return "";

  const n = Number(value);
  if (!Number.isFinite(n)) return "";

  return String(Number(n.toFixed(2))).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}

function normalizeMoneyNumber(value) {
  if (value == null) return null;
  if (typeof value === "string" && value.trim() === "") return null;

  const n = Number(value);
  if (!Number.isFinite(n)) return null;

  return Number(n.toFixed(2));
}

function normalizeEnteredMoneyNumber(value) {
  const n = normalizeMoneyNumber(value);
  if (n == null) return null;
  if (n <= 0) return null;
  return n;
}

function clampDayTotalOrRevert({ index, nextDay, nextNight, onRevert }) {
  const d = sanitizeHourNumber(nextDay);
  const n = sanitizeHourNumber(nextNight);
  if (d > MAX_HOURS_PER_DAY || n > MAX_HOURS_PER_DAY || d + n > MAX_HOURS_PER_DAY) {
    setError(`В сутки нельзя больше ${MAX_HOURS_PER_DAY} ч. Проверьте день ${index + 1}.`);
    onRevert?.();
    return false;
  }
  return true;
}

let daysInMonth = 30;
let dayInputs = [];
let nightInputs = [];
let headerCells = [];

function isFocusableInput(el) { return Boolean(el) && !el.disabled; }
function focusAndSelect(el) { if (!el) return; el.focus(); if (typeof el.select === "function") el.select(); }
function getGridInput(rowType, idx) { return rowType === "day" ? dayInputs[idx] : nightInputs[idx]; }

function focusCell(rowType, idx) {
  const primary = getGridInput(rowType, idx);
  if (isFocusableInput(primary)) { focusAndSelect(primary); return true; }
  const fallback = getGridInput("day", idx);
  if (isFocusableInput(fallback)) { focusAndSelect(fallback); return true; }
  return false;
}

function focusHorizontal(rowType, startIdx, step) {
  let i = startIdx;
  while (i >= 0 && i < daysInMonth) {
    if (focusCell(rowType, i)) return;
    i += step;
  }
}

function attachArrowNavigation(inputEl, rowType, index) {
  inputEl.dataset.row = rowType;
  inputEl.dataset.idx = String(index);
  inputEl.addEventListener("keydown", (e) => {
    if (!shouldNavigateGrid(e, inputEl)) return;
    const k = e.key;
    e.preventDefault();
    const idx = Number(inputEl.dataset.idx);
    const row = inputEl.dataset.row;
    if (k === "ArrowLeft") focusHorizontal(row, idx - 1, -1);
    else if (k === "ArrowRight") focusHorizontal(row, idx + 1, +1);
    else focusCell(row === "day" ? "night" : "day", idx);
  });
}

let year = new Date().getFullYear();
let month = new Date().getMonth();

let isHoliday = [];
let isTransferredOff = [];
let isShortDay = [];
let dayHours = [];
let nightHours = [];
let leaveType = [];
let shiftComments = [];

let profileRole = "user";
let profileOklad = null;
let profilePosition = "";
let profileGender = null;
let profileBranch = null;
let cancelAdjacentMonthPrefetch = null;
let profileWeeklyHours = null;
let profileEmploymentDate = null;
let ensureTableMoneyAccess = async () => true;
let okladVisible = true;
let payVisible = true;
let okladPeekBtn = null;
let payPeekBtn = null;
let moneyProfile = null;

let currentLoadedPayload = null;
let timesheetSaveBase = null;
let currentMoneySnapshot = null;
let currentPaySummary = createEmptyPaySummary();
let suppressActualInputSync = false;
let personalSharedMarksChanged = false;
let productionCalendarVersion = null;
let paymentCountdownTimer = null;
let nearestCountdownPayment = null;
let countdownDay = "";
let paymentCountdownRunId = 0;
const paymentMarksCache = new Map();
let vacationPayEstimateRunId = 0;
let currentVacationPayEstimate = null;
const vacationPayHistoryCache = new Map();

function replaceElementWithClone(el) {
  if (!el) return null;
  const clone = el.cloneNode(true);
  el.replaceWith(clone);
  return clone;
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

function createEmptyPaySummary() {
  return {
    calculated: null,
    actual: createEmptyActualSummary(),
    status: "draft",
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

function cloneCalculatedSummary(calculated) {
  if (!calculated || typeof calculated !== "object") return null;
  return {
    ...(Array.isArray(calculated.payPeriods) ? { payPeriods: calculated.payPeriods, baseHourlyGross: calculated.baseHourlyGross } : {}),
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
    hourRateNet: normalizeMoneyNumber(calculated.hourRateNet),
    nightHourNet: normalizeMoneyNumber(calculated.nightHourNet),
    baseFactGross: normalizeMoneyNumber(calculated.baseFactGross),
    bonusGross: normalizeMoneyNumber(calculated.bonusGross),
    nightExtraGross: normalizeMoneyNumber(calculated.nightExtraGross),
    holidayExtraGross: normalizeMoneyNumber(calculated.holidayExtraGross),
  };
}

function normalizeMoneySnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;

  const okladSnapshot = Number(raw.okladSnapshot);
  if (!(Number.isFinite(okladSnapshot) && okladSnapshot > 0)) return null;

  const hazardRateSnapshot = Number.isFinite(Number(raw.hazardRateSnapshot))
    ? Number(Number(raw.hazardRateSnapshot).toFixed(4))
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
    source: String(raw.source || "manual"),
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
  };
}

function createMoneySnapshot(baseOklad, source = "manual") {
  const oklad = Number(baseOklad);
  if (!(Number.isFinite(oklad) && oklad > 0)) return null;

  const hazardRateSnapshot = Number(getHazardRateByPosition(profilePosition).toFixed(4));
  const effectiveOkladSnapshot = Number((oklad * (1 + hazardRateSnapshot)).toFixed(2));

  return {
    okladSnapshot: Number(oklad.toFixed(2)),
    hazardRateSnapshot,
    effectiveOkladSnapshot,
    source,
    updatedAt: new Date().toISOString(),
  };
}

function resolveMoneySnapshotFromPayload(payload) {
  const direct = normalizeMoneySnapshot(payload?.moneySnapshot);
  if (direct) return direct;

  const calc = payload?.paySummary?.calculated;
  const fromNewCalculated = normalizeMoneySnapshot({
    okladSnapshot: calc?.okladSnapshot,
    hazardRateSnapshot: calc?.hazardRate,
    effectiveOkladSnapshot: calc?.effectiveOkladSnapshot,
    source: "legacy",
  });
  if (fromNewCalculated) return fromNewCalculated;

  const legacyFlat = payload?.paySummary;
  const fromLegacyFlat = normalizeMoneySnapshot({
    okladSnapshot: legacyFlat?.okladSnapshot,
    hazardRateSnapshot: legacyFlat?.hazardRate,
    effectiveOkladSnapshot: legacyFlat?.effectiveOkladSnapshot,
    source: "legacy",
  });
  if (fromLegacyFlat) return fromLegacyFlat;

  return null;
}

function normalizeStoredPaySummary(raw) {
  if (!raw || typeof raw !== "object") return createEmptyPaySummary();

  if ("calculated" in raw || "actual" in raw || "status" in raw) {
    const calculated = cloneCalculatedSummary(raw.calculated);
    const actual = cloneActualSummary(raw.actual);
    return {
      calculated,
      actual,
      status: "draft",
    };
  }

  const legacyCalculated = cloneCalculatedSummary({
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
  });

  return {
    calculated: legacyCalculated,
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
  ].some((x) => normalizeEnteredMoneyNumber(x) !== null);
}

function hasMainActualValues(actual) {
  if (!actual) return false;
  return [
    actual.net,
    actual.advance,
    actual.remaining,
  ].some((x) => normalizeEnteredMoneyNumber(x) !== null);
}

function hasPaidLeaveNetActualValue(actual) {
  return hasRecordedPaidLeavePayment(actual);
}

function hasTaxAdjustmentActualValue(actual) {
  if (!actual) return false;
  return normalizeEnteredMoneyNumber(actual.paidLeaveTax) !== null;
}


function hasConfirmedActual(actual) {
  return Boolean(actual?.confirmedAt) && hasAnyActualValues(actual);
}

function buildCurrentMonthSignature() {
  const snapshot = normalizeMoneySnapshot(currentMoneySnapshot);
  const normSnapshot = createNormSnapshot(currentNormProfile(), BASE_DAY_HOURS);
  return JSON.stringify({
    ...(normalizeTaxRate(moneyProfile?.tax_rate) !== TAX_RATE ? { taxRate: normalizeTaxRate(moneyProfile?.tax_rate) } : {}),
    year,
    month,
    isHoliday: isHoliday.map((x) => Boolean(x)),
    isTransferredOff: isTransferredOff.map((x) => Boolean(x)),
    isShortDay: isShortDay.map((x) => Boolean(x)),
    dayHours: dayHours.map((x) => Number.isFinite(Number(x)) ? Number(Number(x).toFixed(2)) : 0),
    nightHours: nightHours.map((x) => Number.isFinite(Number(x)) ? Number(Number(x).toFixed(2)) : 0),
    leaveType: leaveType.map((x) => normalizeLeaveTypeLegacy(x)),
    normSnapshot,
    moneySnapshot: snapshot
      ? {
          okladSnapshot: snapshot.okladSnapshot,
          hazardRateSnapshot: snapshot.hazardRateSnapshot,
          effectiveOkladSnapshot: snapshot.effectiveOkladSnapshot,
        }
      : null,
  });
}

function computeCurrentPaySummaryStatus() {
  if (!hasAnyActualValues(currentPaySummary.actual)) return "draft";
  if (!currentPaySummary.actual.confirmedAt) return "draft";

  const signature = buildCurrentMonthSignature();
  if (currentPaySummary.actual.confirmedCalculatedSignature === signature) {
    return "actual_confirmed";
  }
  return "changed_after_confirm";
}

function parseMoneyInputValue(inputEl, { allowZero = false } = {}) {
  const raw = String(inputEl?.value ?? "").trim();
  if (!raw) return null;
  const n = parseNumber(raw);
  return allowZero && n === 0 ? 0 : normalizeEnteredMoneyNumber(n);
}

function setMoneyInputValue(inputEl, value) {
  if (!inputEl) return;
  inputEl.value = formatMoneyForInput(value);
}

function computeActualNetFromParts(advance, remaining) {
  const hasAdvance = normalizeEnteredMoneyNumber(advance) !== null;
  const hasRemaining = normalizeEnteredMoneyNumber(remaining) !== null;

  if (!hasAdvance && !hasRemaining) return null;

  const safeAdvance = hasAdvance ? Number(advance) : 0;
  const safeRemaining = hasRemaining ? Number(remaining) : 0;

  return Number((safeAdvance + safeRemaining).toFixed(2));
}

function syncActualNetInputUi() {
  if (!actualNetInput) return;

  const advance = parseMoneyInputValue(actualAdvanceInput);
  const remaining = parseMoneyInputValue(actualRemainingInput);
  const derivedNet = computeActualNetFromParts(advance, remaining);

  suppressActualInputSync = true;
  setMoneyInputValue(actualNetInput, derivedNet);
  suppressActualInputSync = false;
}

function getActualDraftFromInputs() {
  const advance = parseMoneyInputValue(actualAdvanceInput);
  const remaining = parseMoneyInputValue(actualRemainingInput);
  const derivedNet = computeActualNetFromParts(advance, remaining);

  return {
    net: derivedNet,
    advance,
    remaining,
    paidLeaveNet: parseMoneyInputValue(actualPaidLeaveNetInput, { allowZero: true }),
    paidLeaveTax: parseMoneyInputValue(actualPaidLeaveTaxInput),
    confirmedAt: currentPaySummary.actual?.confirmedAt ?? null,
    confirmedCalculatedSignature: currentPaySummary.actual?.confirmedCalculatedSignature ?? null,
  };
}

function fillActualInputsFromState() {
  suppressActualInputSync = true;

  const advance = currentPaySummary.actual?.advance ?? null;
  const remaining = currentPaySummary.actual?.remaining ?? null;
  const derivedNet = computeActualNetFromParts(advance, remaining);

  setMoneyInputValue(actualNetInput, derivedNet);
  setMoneyInputValue(actualAdvanceInput, advance);
  setMoneyInputValue(actualRemainingInput, remaining);
  setMoneyInputValue(actualPaidLeaveNetInput, currentPaySummary.actual?.paidLeaveNet);
  setMoneyInputValue(actualPaidLeaveTaxInput, currentPaySummary.actual?.paidLeaveTax);

  suppressActualInputSync = false;
}

function syncActualStateFromInputs() {
  if (suppressActualInputSync) return false;

  const next = getActualDraftFromInputs();
  const prev = cloneActualSummary(currentPaySummary.actual);

  const valuesChanged =
    prev.net !== next.net ||
    prev.advance !== next.advance ||
    prev.remaining !== next.remaining ||
    prev.paidLeaveNet !== next.paidLeaveNet ||
    prev.paidLeaveTax !== next.paidLeaveTax;

  if (!valuesChanged) return false;

  currentPaySummary.actual = {
    ...next,
    confirmedAt: null,
    confirmedCalculatedSignature: null,
  };

  currentPaySummary.status = computeCurrentPaySummaryStatus();
  syncActualNetInputUi();
  return true;
}

function monthHasPaidLeaveCodes() {
  for (let i = 0; i < daysInMonth; i++) {
    const lt = normalizeLeaveTypeLegacy(leaveType[i]);
    if (lt === "vac_paid" || lt === "edu_paid" || lt === "sick") return true;
  }
  return false;
}

function monthHasAnyTimesheetEntries() {
  for (let i = 0; i < daysInMonth; i++) {
    if ((Number(dayHours[i]) || 0) > 0) return true;
    if ((Number(nightHours[i]) || 0) > 0) return true;
    if (normalizeLeaveTypeLegacy(leaveType[i])) return true;
  }
  return false;
}

function syncPaidLeaveControls() {
  syncPaidLeavePaymentControls({ input: actualPaidLeaveNetInput,
    checkbox: document.getElementById("noPaidLeavePayment"), hint: paidLeaveHint, actual: currentPaySummary.actual });
  if (actualPaidLeaveTaxInput) {
    actualPaidLeaveTaxInput.disabled = false;
    actualPaidLeaveTaxInput.classList.remove("opacity-60", "cursor-not-allowed");
  }

}


function applyTableOkladVisibility() {
  if (!okladInput) return;
  okladInput.type = okladVisible ? "text" : "password";

  if (!okladPeekBtn) return;
  okladPeekBtn.innerHTML = okladVisible ? EYE_OFF_ICON : EYE_ICON;
  okladPeekBtn.setAttribute("aria-label", okladVisible ? "Скрыть оклад" : "Показать оклад");
}

function applyTablePayVisibility() {
  if (payResultsWrap) {
    payResultsWrap.classList.toggle("is-hidden", !payVisible);
  }

  if (!payPeekBtn) return;

  setRevealButtonState({
    hidden: !payVisible,
    button: payPeekBtn,
    textEl: payPeekText,
    iconEl: payPeekIcon,
    showText: "Показать",
    hideText: "Скрыть",
    showAria: "Показать выплаты",
    hideAria: "Скрыть выплаты",
  });
}

function syncTableMoneyUi() {
  const protectedMoney = isMoneyProtectionEnabled(moneyProfile);

  if (!protectedMoney) {
    okladVisible = true;
    payVisible = true;
  }

  applyTableOkladVisibility();
  applyTablePayVisibility();
}

function setupTableMoneyControls() {
  okladPeekBtn = replaceElementWithClone(okladPeekBtnInitial);
  payPeekBtn = replaceElementWithClone(payPeekBtnInitial);

  okladPeekBtn?.addEventListener("click", async (e) => {
    e.preventDefault();

    if (!okladVisible && isMoneyProtectionEnabled(moneyProfile)) {
      const ok = await ensureTableMoneyAccess();
      if (!ok) return;
    }

    okladVisible = !okladVisible;
    applyTableOkladVisibility();
  });

  payPeekBtn?.addEventListener("click", async () => {
    if (!payVisible && isMoneyProtectionEnabled(moneyProfile)) {
      const ok = await ensureTableMoneyAccess();
      if (!ok) return;
    }

    payVisible = !payVisible;
    applyTablePayVisibility();
  });

  syncTableMoneyUi();
}

function setupActualMoneyControls() {
  bindNoPaidLeavePayment({ checkbox: document.getElementById("noPaidLeavePayment"), input: actualPaidLeaveNetInput,
    onChange: () => { syncActualStateFromInputs(); recalcAll(); scheduleSave(); } });
  const actualInputs = [
    actualAdvanceInput,
    actualRemainingInput,
    actualPaidLeaveNetInput,
    actualPaidLeaveTaxInput,
  ].filter(Boolean);

  for (const input of actualInputs) {
    input.addEventListener("input", () => {
      const sanitized = sanitizeNumericValue(input.value);
      if (sanitized !== input.value) input.value = sanitized;

      syncActualNetInputUi();

      const changed = syncActualStateFromInputs();
      if (!changed) return;

      recalcAll();
      scheduleSave();
    });
  }

  fillActualFromCalcBtn?.addEventListener("click", () => {
    const calc = currentPaySummary.calculated;
    if (!calc) {
      setError("Сначала нужен авторасчёт месяца.");
      return;
    }

    suppressActualInputSync = true;
    setMoneyInputValue(actualAdvanceInput, calc.advance);
    setMoneyInputValue(actualRemainingInput, calc.remaining);
    setMoneyInputValue(actualPaidLeaveNetInput, currentPaySummary.actual?.paidLeaveNet);
    setMoneyInputValue(actualPaidLeaveTaxInput, currentPaySummary.actual?.paidLeaveTax);
    suppressActualInputSync = false;

    syncActualNetInputUi();
    syncActualStateFromInputs();
    setError(null);
    recalcAll();
    scheduleSave();
  });

  recognizePayslipBtn?.addEventListener("click", () => {
    if (!payslipFileInput) return;
    payslipFileInput.value = "";
    payslipFileInput.click();
  });

  payslipFileInput?.addEventListener("change", async () => {
    const file = payslipFileInput.files?.[0];
    if (!file || !recognizePayslipBtn) return;
    const originalText = recognizePayslipBtn.textContent;
    recognizePayslipBtn.disabled = true;
    recognizePayslipBtn.textContent = "Распознаю…";

    try {
      const { parsePayrollSlipFile } = await import("./payslipImport.js?v=20260920-1");
      const parsed = await parsePayrollSlipFile(file);
      if (parsed.month !== month || parsed.year !== year) {
        const foundPeriod = parsed.month !== null && parsed.year
          ? `${monthNames[parsed.month]} ${parsed.year}`
          : "не определён";
        throw new Error(`В файле указан период «${foundPeriod}», а открыт табель «${monthNames[month]} ${year}».`);
      }
      if (parsed.errors.length) throw new Error(parsed.errors.join(" "));

      const money = (value) => Number(value || 0).toLocaleString("ru-RU", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      const optionalMoney = (value) => Number.isFinite(value) ? `${money(value)} ₽` : "Не найден";
      const approved = await confirmDialog({
        title: "Проверьте распознанные суммы",
        message: `${monthNames[month]} ${year}${parsed.employee ? ` · ${parsed.employee}` : ""}`,
        note: [
          `Аванс: ${money(parsed.advance)} ₽`,
          `Остаток: ${money(parsed.remaining)} ₽`,
          `Отпуск / межрасчёт: ${money(parsed.paidLeaveNet)} ₽`,
          `Удержано налога: ${optionalMoney(parsed.withheld)}`,
          `Контрольный итог: ${money(parsed.paidTotal)} ₽`,
          "После переноса проверьте поля и отдельно нажмите «Подтвердить факт».",
        ].join("\n"),
        confirmText: "Перенести в поля",
        cancelText: "Отмена",
        tone: "info",
      });
      if (!approved) return;

      suppressActualInputSync = true;
      setMoneyInputValue(actualAdvanceInput, parsed.advance);
      setMoneyInputValue(actualRemainingInput, parsed.remaining);
      setMoneyInputValue(actualPaidLeaveNetInput, parsed.paidLeaveNet ?? null);
      setMoneyInputValue(actualPaidLeaveTaxInput, parsed.withheld);
      suppressActualInputSync = false;
      syncActualNetInputUi();
      syncActualStateFromInputs();
      recalcAll();
      scheduleSave();
      setError(null);
    } catch (error) {
      setError(`Не удалось распознать расчётный листок. ${error?.message || "Проверьте файл и попробуйте снова."}`);
    } finally {
      recognizePayslipBtn.disabled = false;
      recognizePayslipBtn.textContent = originalText;
      payslipFileInput.value = "";
    }
  });

  confirmActualBtn?.addEventListener("click", async () => {
    const changed = syncActualStateFromInputs();
    if (changed) {
      recalcAll();
    }

    if (!hasAnyActualValues(currentPaySummary.actual)) {
      setError("Введите хотя бы одну фактическую сумму перед подтверждением.");
      return;
    }

    currentPaySummary.actual.confirmedAt = new Date().toISOString();
    currentPaySummary.actual.confirmedCalculatedSignature = buildCurrentMonthSignature();
    currentPaySummary.status = computeCurrentPaySummaryStatus();

    setError(null);
    recalcAll();
    await doSaveTimesheet();
  });

  clearActualBtn?.addEventListener("click", () => {
    currentPaySummary.actual = createEmptyActualSummary();
    currentPaySummary.status = computeCurrentPaySummaryStatus();
    fillActualInputsFromState();
    syncActualNetInputUi();
    setError(null);
    recalcAll();
    scheduleSave();
  });
}

let timesheetSaveTimer = null;
const runTimesheetTask = createSerialTaskQueue();
let monthTransitionPending = false;
let monthDataLoaded = false;
let lastSavedJSON = "";
let dirty = false;

function markDirty() {
  dirty = true;
  setSaveStatus("Есть несохранённые изменения", "neutral");
}

function sumArr(arr) { return arr.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0); }
function sumRange(arr, startIdx, endIdxInclusive) {
  let s = 0;
  for (let i = startIdx; i <= endIdxInclusive; i++) s += Number.isFinite(arr[i]) ? arr[i] : 0;
  return s;
}

function currentDatedNorm(index) {
  return datedDayNorm({ ...currentLoadedPayload, isHoliday, isTransferredOff, isShortDay,
    sharedMarksSource: personalSharedMarksChanged ? 'personal' : currentLoadedPayload.sharedMarksSource }, index) ?? 0;
}

function calendarNormHours() {
  if (hasDatedPay(currentLoadedPayload)) return Array.from({ length: daysInMonth }, (_, i) => currentDatedNorm(i)).reduce((a, b) => a + b, 0);
  let weekdays = 0;
  let holidayWeekdays = 0;
  let transferredWeekdays = 0;
  let shortWeekdays = 0;

  for (let i = 0; i < daysInMonth; i++) {
    if (isWeekendByIndex(year, month, i)) continue;
    weekdays++;

    if (isHoliday[i]) holidayWeekdays++;
    else if (isTransferredOff[i]) transferredWeekdays++;
    else if (isShortDay[i]) shortWeekdays++;
  }

  return (
    weekdays * BASE_DAY_HOURS -
    holidayWeekdays * BASE_DAY_HOURS -
    transferredWeekdays * BASE_DAY_HOURS -
    shortWeekdays * SHORT_DAY_REDUCTION_HOURS
  );
}

function normHoursForDay(index, baseDayHours = BASE_DAY_HOURS) {
  if (hasDatedPay(currentLoadedPayload)) return currentDatedNorm(index);
  if (isWeekendByIndex(year, month, index)) return 0;
  if (isHoliday[index] || isTransferredOff[index]) return 0;
  return Math.max(0, baseDayHours - (isShortDay[index] ? SHORT_DAY_REDUCTION_HOURS : 0));
}

function startOfLocalDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function paymentMonthKey(y, m) {
  return `${y}-${String(m).padStart(2, "0")}`;
}

function snapshotCurrentPaymentMarks() {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !daysInMonth) return;
  if (isHoliday.length !== daysInMonth || isTransferredOff.length !== daysInMonth) return;
  paymentMarksCache.set(paymentMonthKey(year, month), {
    isHoliday: isHoliday.map((x) => Boolean(x)),
    isTransferredOff: isTransferredOff.map((x) => Boolean(x)),
  });
}

function normalizePaymentMarks(payload, y, m) {
  const length = new Date(y, m + 1, 0).getDate();
  const holidays = Array.isArray(payload?.isHoliday) && payload.isHoliday.length === length
    ? payload.isHoliday
    : new Array(length).fill(false);
  const transferred = Array.isArray(payload?.isTransferredOff) && payload.isTransferredOff.length === length
    ? payload.isTransferredOff
    : new Array(length).fill(false);

  return {
    isHoliday: holidays.map((x) => Boolean(x)),
    isTransferredOff: transferred.map((x) => Boolean(x)),
  };
}

async function getPaymentMarksForMonth(y, m) {
  if (y === year && m === month) {
    return {
      isHoliday: isHoliday.map((x) => Boolean(x)),
      isTransferredOff: isTransferredOff.map((x) => Boolean(x)),
    };
  }

  const key = paymentMonthKey(y, m);
  if (paymentMarksCache.has(key)) return paymentMarksCache.get(key);

  try {
    const [payload, productionCalendar] = await Promise.all([
      loadTimesheet(y, m),
      getProductionCalendarMonth(y, m, { branch: profileBranch }),
    ]);
    const marks = shouldApplyProductionCalendar(payload, productionCalendar)
      ? {
          isHoliday: productionCalendar.isHoliday.map(Boolean),
          isTransferredOff: productionCalendar.isTransferredOff.map(Boolean),
        }
      : normalizePaymentMarks(payload, y, m);
    paymentMarksCache.set(key, marks);
    return marks;
  } catch {
    const marks = normalizePaymentMarks(null, y, m);
    paymentMarksCache.set(key, marks);
    return marks;
  }
}

async function isPaymentNonWorkingDate(date) {
  const d = new Date(date);
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return true;

  const marks = await getPaymentMarksForMonth(d.getFullYear(), d.getMonth());
  const idx = d.getDate() - 1;
  return Boolean(marks?.isHoliday?.[idx] || marks?.isTransferredOff?.[idx]);
}

async function resolvePaymentDate(rawDate) {
  return resolveCalendarPaymentDate(rawDate, isPaymentNonWorkingDate);
}

function formatPaymentDate(date) {
  return date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
}

function paymentTypeLabel(type) {
  return type === "advance" ? "Аванс" : "Остаток";
}

async function findNearestPayment(now = new Date()) {
  const today = moscowDay(now);
  const candidates = [];

  for (let offset = 0; offset <= 4; offset += 1) {
    const base = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    const items = [
      { type: "remaining", rawDate: new Date(base.getFullYear(), base.getMonth(), REMAINING_PAYMENT_DAY) },
      { type: "advance", rawDate: new Date(base.getFullYear(), base.getMonth(), ADVANCE_PAYMENT_DAY) },
    ];

    for (const item of items) {
      const paymentDate = await resolvePaymentDate(item.rawDate);
      if (paymentDate >= today) {
        candidates.push({ ...item, paymentDate });
      }
    }
  }

  candidates.sort((a, b) => a.paymentDate - b.paymentDate);
  return candidates[0] ?? null;
}

function renderPaymentCountdown(payment, now = new Date()) {
  if (!paymentCountdownCard || !paymentCountdownValue || !paymentCountdownHint) return;

  if (!payment) {
    paymentCountdownValue.textContent = "—";
    paymentCountdownHint.textContent = "Не удалось определить ближайшую выплату";
    paymentCountdownCard.classList.remove("is-today");
    return;
  }

  const today = moscowDay(now);
  const paymentDay = startOfLocalDay(payment.paymentDate);
  const isToday = paymentDay.getTime() === today.getTime();
  const type = paymentTypeLabel(payment.type);
  const moved = startOfLocalDay(payment.rawDate).getTime() !== paymentDay.getTime();
  const moveText = moved ? ` · перенос с ${formatPaymentDate(payment.rawDate)}` : "";

  paymentCountdownCard.classList.toggle("is-today", isToday);
  paymentCountdownHint.textContent = `${type} — ${formatPaymentDate(payment.paymentDate)}${moveText}`;

  const date = `${paymentDay.getFullYear()}-${String(paymentDay.getMonth() + 1).padStart(2, "0")}-${String(paymentDay.getDate()).padStart(2, "0")}`;
  const countdown = paymentCountdown(date, now.getTime());
  if (!countdown) return;
  paymentCountdownHint.textContent += " · ориентир 13:00 МСК";
  if (isToday && countdown.elapsed) {
    paymentCountdownValue.textContent = "Ожидайте выплату сегодня";
    return;
  }

  paymentCountdownValue.textContent = countdown.text.slice(1, -1);
}

async function updatePaymentCountdown() {
  if (!paymentCountdownCard) return;
  const runId = ++paymentCountdownRunId;
  snapshotCurrentPaymentMarks();

  const now = new Date();
  const payment = await findNearestPayment(now);
  if (runId !== paymentCountdownRunId) return;
  nearestCountdownPayment = payment;
  countdownDay = moscowDay(now).toDateString();
  renderPaymentCountdown(payment, now);
}

function requestPaymentCountdownUpdate() {
  void updatePaymentCountdown();
}

function startPaymentCountdownTimer() {
  if (paymentCountdownTimer) return;
  requestPaymentCountdownUpdate();
  paymentCountdownTimer = window.setInterval(() => {
    const now = new Date();
    if (countdownDay && countdownDay !== moscowDay(now).toDateString()) {
      countdownDay = moscowDay(now).toDateString();
      requestPaymentCountdownUpdate();
    }
    if (nearestCountdownPayment) renderPaymentCountdown(nearestCountdownPayment, now);
  }, 1000);
}

function monthKey(y, m) {
  return `${y}-${String(m).padStart(2, "0")}`;
}

function formatMonthShort(y, m) {
  return `${monthNames[m].slice(0, 3).toLowerCase()} ${y}`;
}

function formatVacationPayPeriod(months) {
  if (!months.length) return "";
  const first = months[0];
  const last = months[months.length - 1];
  return `${formatMonthShort(first.year, first.month)} — ${formatMonthShort(last.year, last.month)}`;
}

function buildVacationPayPeriodLabelFromRows(rows) {
  const months = (rows ?? [])
    .map((row) => ({ year: Number(row?.year), month: Number(row?.month) }))
    .filter((item) => Number.isInteger(item.year) && Number.isInteger(item.month))
    .sort((a, b) => a.year - b.year || a.month - b.month);

  return formatVacationPayPeriod(months);
}

function formatRuDays(value) {
  const n = Math.abs(Number(value));
  const lastTwo = n % 100;
  const last = n % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return "дней";
  if (last === 1) return "день";
  if (last >= 2 && last <= 4) return "дня";
  return "дней";
}

function countCurrentVacationPayDays() {
  return countPaidVacationDays(year, month, {
    leaveType,
    isHoliday,
    isTransferredOff,
  });
}

async function getVacationPayHistoryRows(baseYear, baseMonth) {
  const key = monthKey(baseYear, baseMonth);
  if (!vacationPayHistoryCache.has(key)) {
    vacationPayHistoryCache.set(
      key,
      listMyTimesheetsBefore(baseYear, baseMonth, { withPayload: true }).catch((error) => {
        vacationPayHistoryCache.delete(key);
        throw error;
      })
    );
  }

  return vacationPayHistoryCache.get(key);
}

async function calculateVacationPayEstimate(baseYear, baseMonth, vacationDays) {
  const rows = await getVacationPayHistoryRows(baseYear, baseMonth);
  const result = calculateVacationPayFromHistory({
    baseYear,
    baseMonth,
    vacationDays,
    rows,
    employmentDate: profileEmploymentDate,
  });
  const requestedPeriodText = formatVacationPayPeriod(result.requestedMonths);

  if (!result.ok) return { ...result, periodText: requestedPeriodText };

  return {
    ...result,
    periodText: buildVacationPayPeriodLabelFromRows(result.usedRows),
    requestedPeriodText,
  };
}

function renderVacationPayEstimateIdle() {
  currentVacationPayEstimate = null;
  if (vacationPayEstimateEl) {
    const frame = numberAnimationFrames.get(vacationPayEstimateEl);
    if (frame) cancelAnimationFrame(frame);
    numberAnimationFrames.delete(vacationPayEstimateEl);
    vacationPayEstimateEl.textContent = "—";
    vacationPayEstimateEl.dataset.value = "";
  }
  if (vacationPayEstimateHint) {
    vacationPayEstimateHint.textContent = "Поставьте ОТ";
  }
}

function renderVacationPayEstimateLoading(vacationDays) {
  currentVacationPayEstimate = null;
  if (vacationPayEstimateEl) {
    vacationPayEstimateEl.textContent = "Считаю...";
    vacationPayEstimateEl.dataset.value = "";
  }
  if (vacationPayEstimateHint) {
    vacationPayEstimateHint.textContent = `${vacationDays} ${formatRuDays(vacationDays)} ОТ`;
  }
}

function renderVacationPayEstimateResult(result) {
  if (!result?.ok) {
    currentVacationPayEstimate = null;
    if (vacationPayEstimateEl) {
      vacationPayEstimateEl.textContent = "Нет расчёта";
      vacationPayEstimateEl.dataset.value = "";
    }
    if (vacationPayEstimateHint) {
      vacationPayEstimateHint.textContent = vacationPayUnavailableHint(result, result?.periodText);
    }
    renderPayWarnings(currentPaySummary.calculated);
    return;
  }

  currentVacationPayEstimate = Number(result.amount);

  if (vacationPayEstimateEl) {
    animateNumber(vacationPayEstimateEl, result.amount, (v) => `~ ${formatRub(v, 0)}`, 420);
  }
  if (vacationPayEstimateHint) {
    vacationPayEstimateHint.textContent =
      result.fallback
        ? `Бета, на руки: последние 12 подтверждений, ${result.periodText}`
        : `Бета, на руки: ${result.vacationDays} ${formatRuDays(result.vacationDays)}, ${result.periodText}${result.shortEmployment ? " · с даты приёма" : ""}`;
  }
  renderPayWarnings(currentPaySummary.calculated);
}

function requestVacationPayEstimateUpdate() {
  if (!vacationPayEstimateEl) return;

  const runId = ++vacationPayEstimateRunId;
  const vacationDays = countCurrentVacationPayDays();

  if (hasPaidLeaveNetActualValue(currentPaySummary.actual) && Number(currentPaySummary.actual.paidLeaveNet) === 0) {
    renderVacationPayEstimateIdle();
    vacationPayEstimateEl.textContent = "Без выплаты";
    if (vacationPayEstimateHint) vacationPayEstimateHint.textContent = "Отмечено: отдельной выплаты за этот месяц не было.";
    return;
  }

  if (vacationDays <= 0) {
    renderVacationPayEstimateIdle();
    return;
  }

  renderVacationPayEstimateLoading(vacationDays);

  void calculateVacationPayEstimate(year, month, vacationDays)
    .then((result) => {
      if (runId !== vacationPayEstimateRunId) return;
      renderVacationPayEstimateResult(result);
    })
    .catch(() => {
      if (runId !== vacationPayEstimateRunId) return;
      currentVacationPayEstimate = null;
      if (vacationPayEstimateEl) {
        vacationPayEstimateEl.textContent = "Ошибка";
        vacationPayEstimateEl.dataset.value = "";
      }
      if (vacationPayEstimateHint) {
        vacationPayEstimateHint.textContent = "Не удалось проверить прошлые месяцы";
      }
      renderPayWarnings(currentPaySummary.calculated);
    });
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

function applyEmploymentDateDefaults() {
  const employmentDate = parseIsoDateLocal(profileEmploymentDate);
  if (!employmentDate) return;

  for (let i = 0; i < daysInMonth; i++) {
    const date = new Date(year, month, i + 1);
    date.setHours(0, 0, 0, 0);
    if (date >= employmentDate) continue;
    if (normHoursForDay(i) <= 0) continue;
    if (normalizeLeaveTypeLegacy(leaveType[i])) continue;
    if ((Number(dayHours[i]) || 0) > 0 || (Number(nightHours[i]) || 0) > 0) continue;

    leaveType[i] = NOT_EMPLOYED_LEAVE_TYPE;
  }
}

function isDismissedLeaveType(leaveTypeValue) {
  return normalizeLeaveTypeLegacy(leaveTypeValue) === DISMISSED_LEAVE_TYPE;
}

function isNormAffectingLeaveType(leaveTypeValue) {
  const leave = normalizeLeaveTypeLegacy(leaveTypeValue);
  return Boolean(leave && leave !== DISMISSED_LEAVE_TYPE);
}

function findDismissalIndex() {
  if (dismissedBeforeMonth) return -1;
  return leaveType.findIndex((leave) => isDismissedLeaveType(leave));
}

function payloadHasDismissal(payload) {
  if (!payload || !Array.isArray(payload.leaveType)) return false;
  return payload.leaveType.some((leave) => isDismissedLeaveType(leave));
}

function personalNormHours(monthNorm) {
  let otTotal = 0, sickTotal = 0, unpaidTotal = 0, eduTotal = 0, notEmployedTotal = 0, effectiveLeaveHours = 0;
  for (let i = 0; i < daysInMonth; i++) {
    const lt = normalizeLeaveTypeLegacy(leaveType[i]);
    if (!lt) continue;
    if (lt === "vac_paid") otTotal++;
    else if (lt === "sick") sickTotal++;
    else if (lt === "vac_unpaid" || lt === "vac_unpaid_required") unpaidTotal++;
    else if (lt === "edu_paid" || lt === "edu_unpaid") eduTotal++;
    else if (lt === NOT_EMPLOYED_LEAVE_TYPE) notEmployedTotal++;
    if (lt !== DISMISSED_LEAVE_TYPE) effectiveLeaveHours += normHoursForDay(i, LEAVE_HOURS_PER_DAY);
  }
  const personalNorm = Math.max(0, monthNorm - effectiveLeaveHours);
  return { otTotal, sickTotal, unpaidTotal, eduTotal, notEmployedTotal, personalNorm };
}

function holidayWorkedTotals() {
  let hDay = 0, hNight = 0;
  for (let i = 0; i < daysInMonth; i++) {
    if (!isHoliday[i] || leaveType[i]) continue;
    hDay += dayHours[i] || 0;
    hNight += nightHours[i] || 0;
  }
  return { hDay, hNight };
}

function firstHalfStats() {
  const endIdx = Math.min(14, daysInMonth - 1);
  let weekdays = 0;
  let holidayWD = 0;
  let transferredWD = 0;
  let shortWD = 0;
  let leaveEffectiveHours = 0;

  for (let i = 0; i <= endIdx; i++) {
    if (isWeekendByIndex(year, month, i)) continue;
    weekdays++;

    if (isHoliday[i]) holidayWD++;
    else if (isTransferredOff[i]) transferredWD++;
    else if (isShortDay[i]) shortWD++;

    if (isNormAffectingLeaveType(leaveType[i])) {
      leaveEffectiveHours += normHoursForDay(i, LEAVE_HOURS_PER_DAY);
    }
  }

  const monthHalfNorm =
    weekdays * BASE_DAY_HOURS -
    holidayWD * BASE_DAY_HOURS -
    transferredWD * BASE_DAY_HOURS -
    shortWD * SHORT_DAY_REDUCTION_HOURS;

  const personalHalfNorm = Math.max(0, monthHalfNorm - leaveEffectiveHours);
  const workedFH = sumRange(dayHours, 0, endIdx) + sumRange(nightHours, 0, endIdx);

  return { personalHalfNorm, workedFH };
}

function setBadgeState(el, tone, text) {
  if (!el) return;
  el.textContent = text;
  el.classList.remove(
    "bg-white/5","text-slate-300","ring-white/10",
    "bg-emerald-500/10","text-emerald-200","ring-emerald-400/20",
    "bg-amber-500/10","text-amber-200","ring-amber-400/20",
    "bg-rose-500/10","text-rose-200","ring-rose-400/20"
  );

  if (tone === "ok") {
    el.classList.add("bg-emerald-500/10","text-emerald-200","ring-emerald-400/20");
    return;
  }
  if (tone === "warn") {
    el.classList.add("bg-amber-500/10","text-amber-200","ring-amber-400/20");
    return;
  }
  if (tone === "err") {
    el.classList.add("bg-rose-500/10","text-rose-200","ring-rose-400/20");
    return;
  }

  el.classList.add("bg-white/5","text-slate-300","ring-white/10");
}

function renderMonthStatusUi() {
  const hasActual = hasAnyActualValues(currentPaySummary.actual);
  const status = currentPaySummary.status;

  if (!hasActual) {
    setBadgeState(monthStatusBadge, "neutral", "Черновик");
    return;
  }
  if (status === "actual_confirmed") {
    setBadgeState(monthStatusBadge, "ok", "Факт подтверждён");
    return;
  }
  if (status === "changed_after_confirm") {
    setBadgeState(monthStatusBadge, "warn", "Изменён после факта");
    return;
  }
  setBadgeState(monthStatusBadge, "neutral", "Факт не подтверждён");
}

function renderActualHintUi() {
  if (!actualConfirmHint) return;

  if (!hasAnyActualValues(currentPaySummary.actual)) {
    actualConfirmHint.textContent =
      "Можно вручную ввести реальные суммы после получения зарплаты, аванса, отпускных или больничного, а затем нажать «Подтвердить факт».";
    return;
  }

  if (!currentPaySummary.actual.confirmedAt) {
    actualConfirmHint.textContent =
      "Фактические суммы сейчас сохранены как черновик. Пока вы не нажмёте «Подтвердить факт», в годовых итогах будет использоваться авторасчёт, а не введённые вами суммы.";
    return;
  }

  if (currentPaySummary.status === "changed_after_confirm") {
    actualConfirmHint.textContent =
      `Фактические суммы были подтверждены ${formatDateTime(currentPaySummary.actual.confirmedAt)}, но после этого табель изменили. Если введённые суммы всё ещё верны, нажмите «Подтвердить факт» ещё раз.`;
    return;
  }

  actualConfirmHint.textContent =
    `Фактические суммы подтверждены: ${formatDateTime(currentPaySummary.actual.confirmedAt)}. Именно они будут использоваться в итогах.`;
}

function renderPayWarnings(calculated) {
  if (!payWarningsBox) return;

  const warnings = [];
  const actual = currentPaySummary.actual;
  const confirmed = hasConfirmedActual(actual);

  const hasMainFact = hasMainActualValues(actual);
  const hasPaidLeaveCode = monthHasPaidLeaveCodes();
  const hasPaidLeaveNetFact = hasPaidLeaveNetActualValue(actual);

  if (hasMainFact && !actual.confirmedAt) {
    warnings.push({
      tone: "neutral",
      text: "Фактические суммы заполнены как черновик. Пока вы не нажмёте «Подтвердить факт», в годовых итогах используется авторасчёт.",
    });
  }

  if (currentPaySummary.status === "changed_after_confirm") {
    warnings.push({
      tone: "warn",
      text: "После подтверждения фактических сумм табель был изменён. Проверьте месяц и, если нужно, подтвердите факт заново.",
    });
  }

  if (hasAnyActualValues(actual) && !monthHasAnyTimesheetEntries()) {
    warnings.push({
      tone: "warn",
      text: "В месяце почти нет данных табеля, но фактические суммы уже указаны.",
    });
  }

  if (hasPaidLeaveCode && !hasPaidLeaveNetFact) {
    warnings.push({
      tone: "neutral",
      text: "Дни ОТ, У или Б не означают выплату в этом месяце. Укажите только полученную здесь сумму либо отметьте, что отдельной выплаты не было.",
    });
  }

  if (confirmed && calculated) {
    const insight = buildPayDifferenceInsight({
      actual,
      calculated,
      paidLeaveEstimate: hasPaidLeaveNetFact && Number(actual.paidLeaveNet) === 0 ? null : currentVacationPayEstimate,
    });

    if (insight?.amount >= 1) {
      const direction = insight.direction === "more" ? "больше" : "меньше";
      let text = `По факту пришло ${direction} на ${formatRub(insight.amount, 0)}.`;

      if (insight.largest) {
        const largestDirection = insight.largest.direction === "more" ? "больше" : "меньше";
        text += ` Самое большое расхождение — в ${insight.largest.label}: по факту ${largestDirection} на ${formatRub(insight.largest.amount, 0)}.`;
      }

      warnings.push({ tone: insight.direction === "more" ? "positive" : "warn", text });
    } else if (insight) {
      let text = "Общая фактическая выплата совпала с авторасчётом.";
      if (insight.largest) {
        const largestDirection = insight.largest.direction === "more" ? "больше" : "меньше";
        text += ` При этом самое большое расхождение — в ${insight.largest.label}: по факту ${largestDirection} на ${formatRub(insight.largest.amount, 0)}.`;
      }
      warnings.push({ tone: "positive", text });
    }
  }

  if (!warnings.length) {
    payWarningsBox.classList.add("hidden");
    payWarningsBox.innerHTML = "";
    return;
  }

  payWarningsBox.classList.remove("hidden");
  payWarningsBox.innerHTML = warnings.map((item) => {
    const cls =
      item.tone === "warn"
        ? "border-amber-400/20 bg-amber-500/10 text-amber-100"
        : item.tone === "err"
          ? "border-rose-400/20 bg-rose-500/10 text-rose-100"
          : item.tone === "positive"
            ? "border-sky-400/20 bg-sky-500/10 text-sky-100"
          : "border-white/10 bg-white/5 text-slate-200";
    return `<div class="rounded-2xl border px-4 py-3 text-sm ${cls}">${item.text}</div>`;
  }).join("");
}


function setTextValue(el, value) {
  if (!el) return;
  el.textContent = value;
}

function grossToNet(value, taxRate = normalizeTaxRate(moneyProfile?.tax_rate)) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n * (1 - normalizeTaxRate(taxRate));
}

function clearCalculatedMoneyUi() {
  for (const el of [
    hourRateNetEl,
    nightHourNetEl,
    holidayExtraGrossEl,
    baseFactGrossEl,
    bonusGrossEl,
    nightExtraGrossEl,
    grossPayEl,
  ]) {
    if (el) el.textContent = "—";
  }
}

function renderMoneyUi(calculated) {
  const taxRate = normalizeTaxRate(calculated?.taxRate ?? moneyProfile?.tax_rate);
  const taxLabel = document.querySelector("[data-tax-label]");
  if (taxLabel) taxLabel.textContent = "Налог";
  const actual = currentPaySummary.actual;
  const confirmed = hasConfirmedActual(actual);

  const confirmedNet = confirmed ? normalizeMoneyNumber(actual.net) : null;
  const confirmedAdvance = confirmed ? normalizeMoneyNumber(actual.advance) : null;
  const confirmedRemaining = confirmed ? normalizeMoneyNumber(actual.remaining) : null;
  const confirmedPaidLeaveNet = confirmed ? (normalizeMoneyNumber(actual.paidLeaveNet) ?? 0) : 0;
const confirmedTaxOverride = confirmed ? normalizeMoneyNumber(actual.paidLeaveTax) : null;

const displayNetBase =
  Number.isFinite(confirmedNet)
    ? confirmedNet
    : Number.isFinite(calculated?.net)
      ? calculated.net
      : null;

const displayNet =
  Number.isFinite(displayNetBase)
    ? Number((displayNetBase + confirmedPaidLeaveNet).toFixed(2))
    : confirmedPaidLeaveNet > 0
      ? confirmedPaidLeaveNet
      : null;

const displayAdvance =
  Number.isFinite(confirmedAdvance)
    ? confirmedAdvance
    : Number.isFinite(calculated?.advance)
      ? calculated.advance
      : null;

const displayRemaining =
  Number.isFinite(confirmedRemaining)
    ? confirmedRemaining
    : Number.isFinite(calculated?.remaining)
      ? calculated.remaining
      : null;

const displayTax =
  confirmedTaxOverride !== null
    ? confirmedTaxOverride
    : Number.isFinite(calculated?.tax)
      ? calculated.tax
      : null;

  if (Number.isFinite(displayNet)) {
    animateNumber(netPayEl, displayNet, (v) => formatRub(v, 0), 520);
    bump(netPayEl);
  } else if (netPayEl) {
    netPayEl.textContent = "—";
    netPayEl.dataset.value = "";
  }

  if (Number.isFinite(displayTax)) {
    animateNumber(taxPayEl, displayTax, (v) => formatRub(v, 0), 360);
  } else if (taxPayEl) {
    taxPayEl.textContent = "—";
  }

  if (Number.isFinite(displayAdvance)) {
    const prefix = Number.isFinite(confirmedAdvance) ? "" : "~ ";
    advancePayEl.textContent = `${prefix}${formatRub(displayAdvance, 0)}`;
  } else if (advancePayEl) {
    advancePayEl.textContent = "—";
  }

  if (Number.isFinite(displayRemaining)) {
    const prefix = Number.isFinite(confirmedRemaining) ? "" : "~ ";
    remainingPayEl.textContent = `${prefix}${formatRub(displayRemaining, 0)}`;
  } else if (remainingPayEl) {
    remainingPayEl.textContent = "—";
  }

  if (Number.isFinite(calculated?.hourRateNet)) {
    if (calculated.payPeriods?.length > 1) setTextValue(hourRateNetEl, 'По периодам');
    else animateNumber(hourRateNetEl, calculated.hourRateNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(hourRateNetEl, "—");
  }

  if (Number.isFinite(calculated?.nightHourNet)) {
    if (calculated.payPeriods?.length > 1) setTextValue(nightHourNetEl, 'По периодам');
    else animateNumber(nightHourNetEl, calculated.nightHourNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(nightHourNetEl, "—");
  }

  if (taxLabel && confirmedTaxOverride === null) taxLabel.textContent = `Налог ${Number((taxRate * 100).toFixed(4))}%`;
  const baseFactNet = grossToNet(calculated?.baseFactGross, taxRate);
  const bonusNet = grossToNet(calculated?.bonusGross, taxRate);
  const nightExtraNet = grossToNet(calculated?.nightExtraGross, taxRate);
  const holidayExtraNet = grossToNet(calculated?.holidayExtraGross, taxRate);

  if (Number.isFinite(baseFactNet)) {
    animateNumber(baseFactGrossEl, baseFactNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(baseFactGrossEl, "—");
  }

  if (Number.isFinite(bonusNet)) {
    animateNumber(bonusGrossEl, bonusNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(bonusGrossEl, "—");
  }

  if (Number.isFinite(nightExtraNet)) {
    animateNumber(nightExtraGrossEl, nightExtraNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(nightExtraGrossEl, "—");
  }

  if (Number.isFinite(holidayExtraNet)) {
    animateNumber(holidayExtraGrossEl, holidayExtraNet, (v) => formatRub(v, 0), 360);
  } else {
    setTextValue(holidayExtraGrossEl, "—");
  }

  if (Number.isFinite(calculated?.net)) {
    animateNumber(grossPayEl, calculated.net, (v) => formatRub(v, 0), 360);
  } else {
    clearCalculatedMoneyUi();
    setTextValue(grossPayEl, "—");
  }

  const parts = [];

  if (confirmed) {
    parts.push(
      currentPaySummary.status === "changed_after_confirm"
        ? "Показаны подтверждённые фактические суммы, но табель позже менялся."
        : "Показаны подтверждённые фактические суммы."
    );

    if (confirmedPaidLeaveNet > 0) {
      parts.push(`Отпуск / учёба / больничный: ${formatRub(confirmedPaidLeaveNet, 0)}.`);
    }
  } else if (calculated) {
    const hazardText =
      calculated.hazardRate > 0
        ? ` • Вредность: +${(calculated.hazardRate * 100).toFixed(0)}%`
        : "";

    parts.push(
      `Авторасчёт на руки: ${formatRub(calculated.net, 0)} • Налог: ${formatRub(calculated.tax, 0)} • Праздничные x2 на руки: ${formatRub(holidayExtraNet, 0)}${hazardText}`
    );
  }

  if (!parts.length && confirmedPaidLeaveNet > 0) {
    parts.push(`Подтверждены только выплаты за отпуск / учёбу / больничный: ${formatRub(confirmedPaidLeaveNet, 0)}.`);
  }

  moneySummaryEl.textContent = parts.join(" ");
}

function getResolvedBaseOklad() {
  const snapshotOklad = Number(currentMoneySnapshot?.okladSnapshot);
  if (Number.isFinite(snapshotOklad) && snapshotOklad > 0) return snapshotOklad;

  const inputOklad = parseNumber(okladInput?.value);
  if (Number.isFinite(inputOklad) && inputOklad > 0) return inputOklad;

  return null;
}

function getResolvedHazardRate() {
  const snap = Number(currentMoneySnapshot?.hazardRateSnapshot);
  if (Number.isFinite(snap)) return snap;
  return getHazardRateByPosition(profilePosition);
}

function getStoredTimesheetView() {
  try {
    const stored = localStorage.getItem(TIMESHEET_VIEW_STORAGE_KEY);
    return TIMESHEET_VIEWS.has(stored) ? stored : "classic";
  } catch {
    return "classic";
  }
}

function getStoredWorkDepartureFilter() {
  try { return localStorage.getItem(TIMESHEET_WORK_FILTER_STORAGE_KEY) === "1"; }
  catch { return false; }
}

function setWorkDepartureFilter(enabled, { persist = true } = {}) {
  showWorkDepartureDaysOnly = Boolean(enabled);
  if (timesheetWorkDaysOnly) timesheetWorkDaysOnly.checked = showWorkDepartureDaysOnly;
  if (persist) {
    try { localStorage.setItem(TIMESHEET_WORK_FILTER_STORAGE_KEY, showWorkDepartureDaysOnly ? "1" : "0"); } catch {}
  }
  syncClassicFilterState();
  renderAlternativeTimesheetViews();
}

function setTimesheetView(view, { persist = true } = {}) {
  activeTimesheetView = TIMESHEET_VIEWS.has(view) ? view : "classic";
  document.body.dataset.timesheetView = activeTimesheetView;

  if (classicTimesheetView) classicTimesheetView.hidden = activeTimesheetView !== "classic";
  if (calendarTimesheetView) calendarTimesheetView.hidden = activeTimesheetView !== "calendar";
  if (agendaTimesheetView) agendaTimesheetView.hidden = activeTimesheetView !== "agenda";
  if (timesheetWorkDaysOnlyLabel) {
    timesheetWorkDaysOnlyLabel.textContent = activeTimesheetView === "classic"
      ? "Только дни с часами"
      : activeTimesheetView === "calendar"
        ? "Выделить дни выхода на работу"
        : "Только дни выхода на работу";
  }

  for (const button of timesheetViewButtons) {
    const selected = button.dataset.timesheetViewButton === activeTimesheetView;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  }

  if (persist) {
    try { localStorage.setItem(TIMESHEET_VIEW_STORAGE_KEY, activeTimesheetView); } catch {}
  }

  if (activeTimesheetView !== "classic") renderAlternativeTimesheetViews();
  syncClassicFilterState();
}

function setupTimesheetViews() {
  if (timesheetGuideGrid) {
    timesheetGuideGrid.before(
      ...[timesheetViewToolbar, classicTimesheetView, calendarTimesheetView, agendaTimesheetView, timesheetSummary].filter(Boolean)
    );
  }
  for (const button of timesheetViewButtons) {
    button.addEventListener("click", () => setTimesheetView(button.dataset.timesheetViewButton));
  }
  timesheetWorkDaysOnly?.addEventListener("change", () => setWorkDepartureFilter(timesheetWorkDaysOnly.checked));
  setWorkDepartureFilter(getStoredWorkDepartureFilter(), { persist: false });
  setTimesheetView(getStoredTimesheetView(), { persist: false });
}

function isCurrentCalendarDay(index) {
  const today = new Date();
  return today.getFullYear() === year && today.getMonth() === month && today.getDate() === index + 1;
}

function getDayMarkLabel(index) {
  if (isHoliday[index]) return "Праздник";
  if (isTransferredOff[index]) return "Выходной";
  if (isShortDay[index]) return "Сокращенный";
  if (isWeekendByIndex(year, month, index)) return "Выходной";
  return "";
}

function getLeaveLabel(leave) {
  const labels = {
    vac_paid: "Оплачиваемый отпуск",
    sick: "Больничный",
    vac_unpaid: "Отпуск без оплаты",
    vac_unpaid_required: "Отпуск без оплаты",
    edu_paid: "Учебный отпуск",
    edu_unpaid: "Учебный отпуск без оплаты",
    not_employed: "Не трудоустроен",
    dismissed: "Увольнение",
  };
  return labels[normalizeLeaveTypeLegacy(leave)] || "Код отсутствия";
}

function getDayPresentation(index) {
  const leave = normalizeLeaveTypeLegacy(leaveType[index]);
  const day = sanitizeHourNumber(dayHours[index] || 0);
  const night = sanitizeHourNumber(nightHours[index] || 0);
  const comment = String(shiftComments[index] ?? "").trim();
  const mark = getDayMarkLabel(index);

  if (leave) {
    const code = leaveTypeToCode(leave, "");
    return {
      dayText: code,
      nightText: "",
      primary: code,
      secondary: getLeaveLabel(leave),
      leave: true,
      comment,
      mark,
      hasShift: false,
    };
  }

  const nightSequence = getNightSequenceDisplay(dayHours, nightHours, index);
  if (nightSequence?.kind === "rest") {
    return {
      dayText: "",
      nightText: "",
      primary: nightSequence.label,
      compactPrimary: nightSequence.compactLabel,
      secondary: comment || "После ночной смены",
      leave: false,
      isRest: true,
      comment,
      mark,
      hasShift: false,
    };
  }

  if (nightSequence?.kind === "night") {
    return {
      dayText: "",
      nightText: String(nightSequence.hours),
      primary: nightSequence.compactLabel,
      compactPrimary: nightSequence.compactLabel,
      secondary: comment || "Ночная смена",
      leave: false,
      isRest: false,
      comment,
      mark,
      hasShift: true,
    };
  }

  const dayText = day > 0 ? formatHourForInput(day) : "";
  const nightText = night > 0 ? formatHourForInput(night) : "";
  const parts = [];
  if (dayText) parts.push(`${dayText} ч день`);
  if (nightText) parts.push(`${nightText} ч ночь`);

  return {
    dayText,
    nightText,
    primary: parts.join(" · ") || (mark || "Смена не указана"),
    secondary: comment || (!parts.length && mark ? "Рабочих часов нет" : ""),
    leave: false,
    comment,
    mark,
    hasShift: Boolean(dayText || nightText),
  };
}

function isClassicFilterDayVisible(index) {
  if (!showWorkDepartureDaysOnly) return true;
  if (normalizeLeaveTypeLegacy(leaveType[index])) return false;
  return (Number(dayHours[index]) || 0) > 0 || (Number(nightHours[index]) || 0) > 0;
}

function syncClassicFilterState() {
  const filtered = activeTimesheetView === "classic" && showWorkDepartureDaysOnly;
  document.body.classList.toggle("timesheet-classic-filtered", filtered);

  for (let index = 0; index < daysInMonth; index += 1) {
    const hidden = filtered && !isClassicFilterDayVisible(index);
    for (const element of [
      headerCells[index],
      dayInputs[index]?.closest("td"),
      nightInputs[index]?.closest("td"),
    ]) {
      element?.classList.toggle("timesheet-classic-day-hidden", hidden);
    }
  }
}

function applyAlternativeDayClasses(element, index, presentation) {
  element.classList.toggle("is-weekend", isWeekendByIndex(year, month, index));
  element.classList.toggle("is-holiday", Boolean(isHoliday[index]));
  element.classList.toggle("is-transferred", Boolean(isTransferredOff[index]));
  element.classList.toggle("is-short", Boolean(isShortDay[index]));
  element.classList.toggle("is-today", isCurrentCalendarDay(index));
  element.classList.toggle("has-comment", Boolean(presentation.comment));
  element.classList.toggle("is-rest", Boolean(presentation.isRest));
}

let calendarViewKey = "", agendaViewKey = "";
const calendarDayNodes = new Map(), agendaDayNodes = new Map();
function reconcileTimesheetNodes(parent, nodes) {
  const wanted = new Set(nodes);
  for (const child of [...parent.childNodes]) if (!wanted.has(child)) child.remove();
  nodes.forEach((node, index) => {
    if (parent.childNodes[index] !== node) parent.insertBefore(node, parent.childNodes[index] || null);
  });
}
function alternativeDayKey(index, presentation) {
  return JSON.stringify([presentation, Boolean(isShortDay[index]), Boolean(isHoliday[index]), Boolean(isTransferredOff[index]),
    isCurrentCalendarDay(index), showWorkDepartureDaysOnly, isWorkDepartureDay(dayHours, nightHours, leaveType, index)]);
}
function renderCalendarTimesheet() {
  if (!timesheetCalendarGrid) return;
  calendarTimesheetView?.classList.toggle("is-work-filtered", showWorkDepartureDaysOnly);
  const viewKey = `${year}:${month}:${daysInMonth}`;
  if (calendarViewKey !== viewKey) { calendarDayNodes.clear(); calendarViewKey = viewKey; }
  const nodes = [], spacers = timesheetCalendarGrid.querySelectorAll('.timesheet-calendar-spacer');
  const firstDayOffset = (new Date(year, month, 1).getDay() + 6) % 7;

  for (let i = 0; i < firstDayOffset; i += 1) {
    const spacer = spacers[i] || document.createElement("div");
    spacer.className = "timesheet-calendar-spacer";
    spacer.setAttribute("aria-hidden", "true");
    nodes.push(spacer);
  }

  for (let index = 0; index < daysInMonth; index += 1) {
    const presentation = getDayPresentation(index);
    const signature = alternativeDayKey(index, presentation), previous = calendarDayNodes.get(index);
    if (previous?.signature === signature) { nodes.push(previous.button); continue; }
    const button = previous?.button || document.createElement("button");
    button.replaceChildren();
    button.type = "button";
    button.className = "timesheet-calendar-day";
    button.dataset.dayIndex = String(index);
    button.setAttribute("aria-label", `${index + 1} ${monthNames[month]}: ${presentation.primary}`);
    applyAlternativeDayClasses(button, index, presentation);
    button.classList.toggle(
      "is-not-departure",
      showWorkDepartureDaysOnly && !isWorkDepartureDay(dayHours, nightHours, leaveType, index)
    );

    const heading = document.createElement("span");
    heading.className = "timesheet-calendar-number";
    const number = document.createElement("span");
    number.textContent = String(index + 1);
    const mark = document.createElement("span");
    mark.textContent = isShortDay[index] ? "−1 ч" : "";
    mark.setAttribute("aria-hidden", "true");
    heading.append(number, mark);

    const value = document.createElement("span");
    value.className = "timesheet-calendar-value";
    if (presentation.isRest) {
      const rest = document.createElement("span");
      rest.className = "rest";
      rest.textContent = presentation.compactPrimary;
      value.appendChild(rest);
    } else if (presentation.leave) {
      const leave = document.createElement("span");
      leave.className = "leave";
      leave.textContent = presentation.dayText;
      value.appendChild(leave);
    } else if (presentation.hasShift) {
      if (presentation.dayText) {
        const day = document.createElement("span");
        day.textContent = `Д ${presentation.dayText}`;
        value.appendChild(day);
      }
      if (presentation.nightText) {
        const night = document.createElement("span");
        night.className = "night";
        night.textContent = `Н ${presentation.nightText}`;
        value.appendChild(night);
      }
    } else {
      const empty = document.createElement("span");
      empty.className = "timesheet-calendar-empty";
      empty.textContent = "Нет смены";
      value.appendChild(empty);
    }

    button.append(heading, value);
    if (!previous) button.addEventListener("click", () => openDayEditor(index));
    calendarDayNodes.set(index, { signature, button });
    nodes.push(button);
  }

  reconcileTimesheetNodes(timesheetCalendarGrid, nodes);
}

function renderAgendaTimesheet() {
  if (!timesheetAgendaList) return;
  const viewKey = `${year}:${month}:${daysInMonth}`;
  if (agendaViewKey !== viewKey) { agendaDayNodes.clear(); agendaViewKey = viewKey; }
  const nodes = [];

  for (let index = 0; index < daysInMonth; index += 1) {
    if (showWorkDepartureDaysOnly && !isWorkDepartureDay(dayHours, nightHours, leaveType, index)) continue;
    const presentation = getDayPresentation(index);
    const signature = alternativeDayKey(index, presentation), previous = agendaDayNodes.get(index);
    if (previous?.signature === signature) { nodes.push(previous.button); continue; }
    const date = new Date(year, month, index + 1);
    const button = previous?.button || document.createElement("button");
    button.replaceChildren();
    button.type = "button";
    button.className = "timesheet-agenda-day";
    button.dataset.dayIndex = String(index);
    applyAlternativeDayClasses(button, index, presentation);

    const dateBlock = document.createElement("span");
    dateBlock.className = "timesheet-agenda-date";
    const dateNumber = document.createElement("strong");
    dateNumber.textContent = String(index + 1).padStart(2, "0");
    const weekday = document.createElement("span");
    weekday.textContent = DOW_SHORT[date.getDay()];
    dateBlock.append(dateNumber, weekday);

    const shift = document.createElement("span");
    shift.className = "timesheet-agenda-shift";
    const primary = document.createElement("strong");
    primary.textContent = presentation.primary;
    const secondary = document.createElement("span");
    secondary.textContent = presentation.secondary;
    shift.append(primary, secondary);

    const status = document.createElement("span");
    status.className = "timesheet-agenda-status";
    status.textContent = presentation.comment ? "Комментарий" : presentation.mark;

    button.append(dateBlock, shift, status);
    if (!previous) button.addEventListener("click", () => openDayEditor(index));
    agendaDayNodes.set(index, { signature, button });
    nodes.push(button);
  }

  if (!nodes.length) {
    const empty = timesheetAgendaList.querySelector('.timesheet-filter-empty') || document.createElement("div");
    empty.className = "timesheet-filter-empty";
    empty.textContent = "В этом месяце пока нет указанных выходов на работу.";
    nodes.push(empty);
  }

  reconcileTimesheetNodes(timesheetAgendaList, nodes);
}

function renderAlternativeTimesheetViews() {
  if (activeTimesheetView === "calendar") renderCalendarTimesheet();
  if (activeTimesheetView === "agenda") renderAgendaTimesheet();
}

function closeDayEditor() {
  if (!timesheetDayEditor) return;
  timesheetDayEditor.hidden = true;
  activeDayEditorIndex = null;
  document.body.classList.remove("overflow-hidden");
}

function syncDayEditor() {
  if (!timesheetDayEditor || timesheetDayEditor.hidden || !Number.isInteger(activeDayEditorIndex)) return;
  const index = activeDayEditorIndex;
  const sourceDay = dayInputs[index];
  const sourceNight = nightInputs[index];
  if (!sourceDay || !sourceNight) return;

  const date = new Date(year, month, index + 1);
  if (timesheetDayEditorTitle) {
    timesheetDayEditorTitle.textContent = `${index + 1} ${monthNames[month].toLowerCase()} · ${DOW_SHORT[date.getDay()]}`;
  }
  if (timesheetDayEditorDay) {
    timesheetDayEditorDay.value = sourceDay.value;
    timesheetDayEditorDay.disabled = sourceDay.disabled;
  }
  if (timesheetDayEditorNight) {
    timesheetDayEditorNight.value = sourceNight.value;
    timesheetDayEditorNight.disabled = sourceNight.disabled;
  }

  timesheetDayEditorHoliday?.classList.toggle("is-active", Boolean(isHoliday[index]));
  timesheetDayEditorTransferred?.classList.toggle("is-active", Boolean(isTransferredOff[index]));
  timesheetDayEditorShort?.classList.toggle("is-active", Boolean(isShortDay[index]));

  for (const markButton of [timesheetDayEditorHoliday, timesheetDayEditorTransferred, timesheetDayEditorShort]) {
    if (markButton) markButton.disabled = personalTimesheetReadOnly;
  }

  const comment = String(shiftComments[index] ?? "").trim();
  if (timesheetDayEditorComment) {
    timesheetDayEditorComment.hidden = !comment;
    timesheetDayEditorComment.textContent = comment;
  }
  timesheetDayEditorUnavailable?.classList.toggle(
    "hidden",
    !canReportShiftUnavailable || !isReportableShift(index)
  );
  timesheetDayEditorFindReplacement?.classList.toggle(
    "hidden",
    !canFindShiftReplacement || !isReportableShift(index)
  );
  if (timesheetDayEditorHint) {
    timesheetDayEditorHint.textContent = personalTimesheetReadOnly
      ? "Табель доступен только для просмотра."
      : "Можно вводить часы или код отсутствия. Изменения сохраняются автоматически.";
  }
}

function openDayEditor(index) {
  if (!timesheetDayEditor || index < 0 || index >= daysInMonth) return;
  selectShiftDay(index);
  activeDayEditorIndex = index;
  timesheetDayEditor.hidden = false;
  document.body.classList.add("overflow-hidden");
  syncDayEditor();
  if (!personalTimesheetReadOnly) timesheetDayEditorDay?.focus();
}

let dayEditorForwardedInput = null;
function forwardDayEditorInput(editorInput, sourceInputs) {
  if (!editorInput || !Number.isInteger(activeDayEditorIndex) || personalTimesheetReadOnly) return;
  if (document.activeElement !== editorInput || editorInput.disabled) return;
  const source = sourceInputs[activeDayEditorIndex];
  if (!source || source.disabled) return;
  source.value = editorInput.value;
  dayEditorForwardedInput = source;
  try { source.dispatchEvent(new Event("input", { bubbles: true })); }
  finally { dayEditorForwardedInput = null; }
  editorInput.value = source.value;
  syncDayEditor();
}

function toggleDayEditorMark(type) {
  if (!Number.isInteger(activeDayEditorIndex) || personalTimesheetReadOnly) return;
  const index = activeDayEditorIndex;
  const wasActive = type === "holiday"
    ? Boolean(isHoliday[index])
    : type === "transferred"
      ? Boolean(isTransferredOff[index])
      : Boolean(isShortDay[index]);

  isHoliday[index] = type === "holiday" ? !wasActive : false;
  isTransferredOff[index] = type === "transferred" ? !wasActive : false;
  isShortDay[index] = type === "short" ? !wasActive : false;
  personalSharedMarksChanged = true;
  updateDayMarkClasses(index);
  recalcAll();
  scheduleSave();
  updateMobileToolbar();
  syncDayEditor();
}

timesheetDayEditorDay?.addEventListener("input", () => forwardDayEditorInput(timesheetDayEditorDay, dayInputs));
timesheetDayEditorNight?.addEventListener("input", () => forwardDayEditorInput(timesheetDayEditorNight, nightInputs));
timesheetDayEditorHoliday?.addEventListener("click", () => toggleDayEditorMark("holiday"));
timesheetDayEditorTransferred?.addEventListener("click", () => toggleDayEditorMark("transferred"));
timesheetDayEditorShort?.addEventListener("click", () => toggleDayEditorMark("short"));
timesheetDayEditorClose?.addEventListener("click", closeDayEditor);
timesheetDayEditor?.addEventListener("click", (event) => {
  if (event.target === timesheetDayEditor) closeDayEditor();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && timesheetDayEditor && !timesheetDayEditor.hidden) closeDayEditor();
  if (event.key === "Escape" && shiftReplacementOverlay && !shiftReplacementOverlay.hidden) {
    closeShiftReplacementDialog();
  }
});

shiftReplacementClose?.addEventListener("click", closeShiftReplacementDialog);
shiftReplacementOverlay?.addEventListener("click", (event) => {
  if (event.target === shiftReplacementOverlay) closeShiftReplacementDialog();
});

function recalcAll() {
  if (monthYearDisplay) monthYearDisplay.textContent = `${monthNames[month]} ${year}`;
  requestPaymentCountdownUpdate();

  const monthNorm = calendarNormHours();
  const { personalNorm } = personalNormHours(monthNorm);
  const totalDay = sumArr(dayHours);
  const totalNight = sumArr(nightHours);
  const workedHours = totalDay + totalNight;

  animateNumber(totalHoursEl, workedHours, (v) => v.toFixed(1), 360);
  if (dayNightHoursEl) {
    dayNightHoursEl.textContent = `${totalDay.toFixed(1)} / ${totalNight.toFixed(1)}`;
    bump(dayNightHoursEl);
  }
  animateNumber(normMonthEl, monthNorm, (v) => v.toFixed(1), 360);
  animateNumber(normEffectiveEl, personalNorm, (v) => v.toFixed(1), 360);
  animateNumber(overtimeEl, workedHours - personalNorm, (v) => (v >= 0 ? "+" : "") + v.toFixed(1), 360);
  requestVacationPayEstimateUpdate();

  const { personalHalfNorm, workedFH } = firstHalfStats();
  if (normFirstHalfEl) normFirstHalfEl.textContent = personalHalfNorm.toFixed(1);
  if (workedFirstHalfEl) workedFirstHalfEl.textContent = workedFH.toFixed(1);

  syncPaidLeaveControls();
  syncClassicFilterState();
  renderAlternativeTimesheetViews();

  const baseOklad = getResolvedBaseOklad();
  let calculated = null;

  if (!(monthNorm > 0)) {
    setError("Норма месяца стала ≤ 0. Проверьте праздники/сокращённые дни.");
    if (normHint) normHint.textContent = "";
    currentPaySummary.calculated = null;
    currentPaySummary.status = computeCurrentPaySummaryStatus();
    renderMoneyUi(null);
    renderMonthStatusUi();
    renderActualHintUi();
    renderPayWarnings(null);
    return;
  }

  if (!Number.isFinite(baseOklad) || baseOklad <= 0) {
    setError(null);
    if (normHint) normHint.textContent = `Норма месяца: ${monthNorm.toFixed(1)} ч`;
    currentPaySummary.calculated = null;
    currentPaySummary.status = computeCurrentPaySummaryStatus();
    renderMoneyUi(null);
    renderMonthStatusUi();
    renderActualHintUi();
    renderPayWarnings(null);
    return;
  }

  setError(null);

  const hazardRate = getResolvedHazardRate();
  const effectiveOklad = Number(
    (
      Number(currentMoneySnapshot?.effectiveOkladSnapshot) ||
      (baseOklad * (1 + hazardRate))
    ).toFixed(2)
  );

  if (normHint) {
    normHint.textContent = hazardRate > 0
      ? `Норма месяца: ${monthNorm.toFixed(1)} ч • Оклад с вредностью +${(hazardRate * 100).toFixed(0)}%: ${formatRub(effectiveOklad, 0)}`
      : `Норма месяца: ${monthNorm.toFixed(1)} ч`;
  }

  const calc = computeSalary({
    taxRate: normalizeTaxRate(moneyProfile?.tax_rate),
    oklad: effectiveOklad,
    normHours: monthNorm,
    workedHours,
    nightHours: totalNight,
  });

  if (!calc.ok) {
    setError(calc.error);
    currentPaySummary.calculated = null;
    currentPaySummary.status = computeCurrentPaySummaryStatus();
    renderMoneyUi(null);
    renderMonthStatusUi();
    renderActualHintUi();
    renderPayWarnings(null);
    return;
  }

  const r = calc.result;
  const baseHourRateGross = effectiveOklad / monthNorm;
  const bonusPerHourGross = (effectiveOklad * BONUS_RATE) / monthNorm;
  const { hDay, hNight } = holidayWorkedTotals();
  const holidayTotal = hDay + hNight;

  const holidayExtraGross =
    (baseHourRateGross + bonusPerHourGross) * holidayTotal +
    baseHourRateGross * NIGHT_EXTRA_RATE * hNight;

  const taxRate = normalizeTaxRate(moneyProfile?.tax_rate);
  const holidayTax = holidayExtraGross * taxRate;
  const holidayNet = holidayExtraGross - holidayTax;
  const grossTotal = r.gross + holidayExtraGross;
  const taxTotal = r.tax + holidayTax;
  const netTotal = r.net + holidayNet;

  const fhDay = sumRange(dayHours, 0, Math.min(14, daysInMonth - 1));
  const fhNight = sumRange(nightHours, 0, Math.min(14, daysInMonth - 1));
  const paymentSplit = computePaymentSplit({
    taxRate,
    netTotal,
    effectiveOklad,
    monthNorm,
    firstHalfDayHours: fhDay,
    firstHalfNightHours: fhNight,
  });

  calculated = cloneCalculatedSummary({
    taxRate,
    net: netTotal,
    tax: taxTotal,
    gross: grossTotal,
    advance: paymentSplit.advance,
    remaining: paymentSplit.remaining,
    okladSnapshot: baseOklad,
    effectiveOkladSnapshot: effectiveOklad,
    hazardRate,
    monthNorm,
    personalNorm,
    workedHours,
    workedDayHours: totalDay,
    workedNightHours: totalNight,
    hourRateNet: r.hourRate,
    nightHourNet: r.hourRate + baseHourRateGross * NIGHT_EXTRA_RATE * (1 - taxRate),
    baseFactGross: r.baseFact,
    bonusGross: r.bonus,
    nightExtraGross: r.nightExtra,
    holidayExtraGross,
  });

  if (hasDatedPay(currentLoadedPayload)) {
    calculated = calculateDatedPay({ ...currentLoadedPayload, year, month, dayHours, nightHours, leaveType, isHoliday, isTransferredOff, isShortDay,
      sharedMarksSource: personalSharedMarksChanged ? 'personal' : currentLoadedPayload.sharedMarksSource }, moneyProfile);
    if (!calculated) {
      setError('Не удалось рассчитать условия оплаты по датам. Проверьте перевод сотрудника.');
      currentPaySummary.calculated = null;
      currentPaySummary.status = computeCurrentPaySummaryStatus();
      renderMoneyUi(null); renderMonthStatusUi(); renderActualHintUi(); renderPayWarnings(null);
      return;
    }
    if (normHint) normHint.textContent = calculated.payPeriods.map(p => `${p.from.slice(8)}–${p.through.slice(8)}: ${formatRub(p.oklad, 0)}${p.hazardRate ? ` + ${p.hazardRate * 100}%` : ''}`).join(' · ');
  }
  currentPaySummary.calculated = calculated;
  currentPaySummary.status = computeCurrentPaySummaryStatus();

  renderMoneyUi(calculated);
  renderMonthStatusUi();
  renderActualHintUi();
  renderPayWarnings(calculated);
}

function currentPayload() {
  const sharedMarksMeta = personalSharedMarksChanged
    ? { sharedMarksSource: "personal" }
    : currentLoadedPayload?.sharedMarksSource
      ? {
          sharedMarksSource: currentLoadedPayload.sharedMarksSource,
          sharedMarksDepartmentKey: currentLoadedPayload.sharedMarksDepartmentKey ?? null,
        }
      : {};

  return {
    v: 5,
    year,
    month,
    ...sharedMarksMeta,
    isHoliday,
    isTransferredOff,
    isShortDay,
    productionCalendarVersion,
    dayHours,
    nightHours,
    leaveType,
    shiftComments,
    normSnapshot: createNormSnapshot(currentNormProfile(), BASE_DAY_HOURS),
    moneySnapshot: normalizeMoneySnapshot(currentMoneySnapshot),
    ...(hasDatedPay(currentLoadedPayload) ? { payPeriods: currentLoadedPayload.payPeriods } : {}),
    paySummary: {
      calculated: cloneCalculatedSummary(currentPaySummary.calculated),
      actual: cloneActualSummary(currentPaySummary.actual),
      status: computeCurrentPaySummaryStatus(),
    },
  };
}

function doSaveTimesheet() {
  return runTimesheetTask(saveTimesheetNow);
}

async function saveTimesheetNow() {
  if (isDraftMode) {
    dirty = false;
    setSaveStatus("Черновик — без сохранения", "neutral");
    return true;
  }
  if (!monthDataLoaded) {
    setError("Табель еще не загружен. Выберите месяц повторно.");
    return false;
  }
  clearTimeout(timesheetSaveTimer);
  timesheetSaveTimer = null;
  if (personalTimesheetReadOnly) {
    setSaveStatus("Сохраняю факт…", "busy");

    try {
      syncActualStateFromInputs();
      const payload = structuredClone(currentPayload());

      const saved = await saveMyTimesheetActual(
        year,
        month,
        cloneActualSummary(currentPaySummary.actual),
        computeCurrentPaySummaryStatus(),
        timesheetSaveBase
      );
      const refreshed=saved?.payload?await hydrateDatedPay(saved.payload,year,month):null;
      if(refreshed&&JSON.stringify(currentPayload())===JSON.stringify(payload)){
        applyPayload(refreshed);timesheetSaveBase=structuredClone(saved.payload);recalcAll();lastSavedJSON=JSON.stringify(currentPayload());
      }else{timesheetSaveBase=payload;lastSavedJSON=JSON.stringify(payload);}
      dirty = JSON.stringify(currentPayload()) !== lastSavedJSON;
      setSaveStatus(dirty ? "Есть несохраненные изменения" : "Фактические суммы сохранены", dirty ? "neutral" : "ok");
      return true;
    } catch (e) {
      setSaveStatus("Ошибка сохранения", "err");
      setError(/save_my_timesheet_actual_v2|PGRST202/i.test(e?.message||'')?'Для безопасного сохранения нужно выполнить SQL 095_atomic_timesheet_saves.sql.':e?.message || "Не удалось сохранить фактические суммы.");
      return false;
    }
  }

  setSaveStatus("Сохраняю…", "busy");

  try {
    syncActualStateFromInputs();

    const payload = currentPayload();
    const json = JSON.stringify(payload);

    const saved=await saveTimesheet(year, month, JSON.parse(json), timesheetSaveBase);
    const refreshed=saved?.payload?await hydrateDatedPay(saved.payload,year,month):null;
    if(refreshed&&JSON.stringify(currentPayload())===json){
      applyPayload(refreshed);timesheetSaveBase=structuredClone(saved.payload);recalcAll();lastSavedJSON=JSON.stringify(currentPayload());
    }else{timesheetSaveBase=JSON.parse(json);lastSavedJSON=json;}
    cachePersonalTimesheet(saved?.payload??JSON.parse(json));
    dirty = JSON.stringify(currentPayload()) !== lastSavedJSON;

    setSaveStatus(
      dirty ? "Есть несохраненные изменения" : `Сохранено: ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`,
      dirty ? "neutral" : "ok"
    );
    return true;
  } catch (e) {
    setSaveStatus("Ошибка сохранения", "err");
    setError(/save_my_timesheet_v2|PGRST202/i.test(e?.message||'')?'Для безопасного сохранения нужно выполнить SQL 095_atomic_timesheet_saves.sql.':e?.message || "Не удалось сохранить табель.");
    return false;
  }
}

function scheduleSave() {
  if (isDraftMode) {
    setSaveStatus("Черновик — без сохранения", "neutral");
    return;
  }
  if (!monthDataLoaded) return;
  markDirty();
  if (timesheetSaveTimer) clearTimeout(timesheetSaveTimer);
  if (isTimesheetAutosaveDisabled()) {
    timesheetSaveTimer = null;
    setSaveStatus("Не сохранено — нажмите кнопку сохранения", "busy");
    return;
  }
  timesheetSaveTimer = setTimeout(async () => {
    const json = JSON.stringify(currentPayload());
    if (json === lastSavedJSON) {
      dirty = false;
      setSaveStatus("Сохранено", "ok");
      return;
    }
    await doSaveTimesheet();
  }, 900);
}

function resetTableDom() {
  headerRow.innerHTML = "";
  dayRow.innerHTML = "";
  nightRow.innerHTML = "";
  headerCells = [];
  dayInputs = [];
  nightInputs = [];
}

function makeLabelCell(text) {
  const td = document.createElement("td");
  td.textContent = text;
  td.classList.add("label-cell");
  return td;
}

function attachPrevValueTracking(inputEl) {
  inputEl.addEventListener("focus", () => { inputEl.dataset.prev = inputEl.value ?? ""; });
}
function revertToPrev(inputEl) { inputEl.value = inputEl.dataset.prev ?? ""; }

function lockNightCell(i) {
  const el = nightInputs?.[i];
  if (!el) return;
  el.value = "";
  el.dataset.prev = "";
  el.disabled = true;
  el.classList.add("opacity-50","cursor-not-allowed");
  el.title = "Недоступно для заполнения";
}

function unlockNightCell(i) {
  const el = nightInputs?.[i];
  if (!el) return;
  if (personalTimesheetReadOnly) {
    el.disabled = true;
    return;
  }
  el.disabled = false;
  el.classList.remove("opacity-50","cursor-not-allowed");
  el.title = "";
}

function lockDayCell(i) {
  const el = dayInputs?.[i];
  if (!el) return;
  el.disabled = true;
  el.classList.add("opacity-50","cursor-not-allowed");
  el.title = "После кода УВ дальнейшее заполнение заблокировано";
}

function unlockDayCell(i) {
  const el = dayInputs?.[i];
  if (!el) return;
  if (personalTimesheetReadOnly) {
    el.disabled = true;
    return;
  }
  el.disabled = false;
  el.classList.remove("opacity-50","cursor-not-allowed");
  el.title = "";
}

function clearDismissalTail(startIndex) {
  for (let i = startIndex; i < daysInMonth; i++) {
    if (!isDismissedLeaveType(leaveType[i])) continue;
    leaveType[i] = null;
    dayHours[i] = 0;
    nightHours[i] = 0;
    if (dayInputs[i]) {
      dayInputs[i].value = "";
      dayInputs[i].dataset.prev = "";
    }
    if (nightInputs[i]) {
      nightInputs[i].value = "";
      nightInputs[i].dataset.prev = "";
    }
  }
}

function applyDismissalLock({ clearFuture = true } = {}) {
  const dismissalIndex = findDismissalIndex();

  for (let i = 0; i < daysInMonth; i++) {
    const isAfterDismissal = dismissedBeforeMonth || (dismissalIndex >= 0 && i > dismissalIndex);

    if (isAfterDismissal) {
      if (clearFuture) {
        dayHours[i] = 0;
        nightHours[i] = 0;
        leaveType[i] = DISMISSED_LEAVE_TYPE;
        if (dayInputs[i]) {
          dayInputs[i].value = "УВ";
          dayInputs[i].dataset.prev = "УВ";
        }
        if (nightInputs[i]) {
          nightInputs[i].value = "";
          nightInputs[i].dataset.prev = "";
        }
      }
      lockDayCell(i);
      lockNightCell(i);
      continue;
    }

    unlockDayCell(i);

    if (normalizeLeaveTypeLegacy(leaveType[i])) lockNightCell(i);
    else unlockNightCell(i);
  }
}

function clearFocusColumn() {
  for (let i = 0; i < headerCells.length; i++) {
    headerCells[i]?.classList.remove("focus-col");
    dayInputs[i]?.closest("td")?.classList.remove("focus-col");
    nightInputs[i]?.closest("td")?.classList.remove("focus-col");
  }
}

function focusDayColumn(dayIdx0) {
  if (!Number.isInteger(dayIdx0) || dayIdx0 < 0 || dayIdx0 >= daysInMonth) return;
  clearFocusColumn();
  headerCells[dayIdx0]?.classList.add("focus-col");
  dayInputs[dayIdx0]?.closest("td")?.classList.add("focus-col");
  nightInputs[dayIdx0]?.closest("td")?.classList.add("focus-col");
}

function selectShiftDay(index, { scroll = false } = {}) {
  if (!Number.isInteger(index) || index < 0 || index >= daysInMonth) return;
  selectedShiftIndex = index;
  mobileSelectedIdx = index;
  focusDayColumn(index);
  if (scroll) scrollTableToColumn(index);
  updateMobileToolbar();
}

function isReportableShift(index) {
  if (!Number.isInteger(index) || index < 0 || index >= daysInMonth) return false;
  if (normalizeLeaveTypeLegacy(leaveType[index])) return false;
  const day = sanitizeHourNumber(Number(dayHours[index]));
  const night = sanitizeHourNumber(Number(nightHours[index]));
  return day >= 6 || (night > 0 && !(night === 5 && (day === 1 || day === 2)));
}

function isSelectedNightShift(index) {
  if (!Number.isInteger(index) || index < 0 || index >= daysInMonth) return false;
  const day = sanitizeHourNumber(Number(dayHours[index]));
  const night = sanitizeHourNumber(Number(nightHours[index]));
  return night > 0 && !(night === 5 && (day === 1 || day === 2));
}

function closeShiftReplacementDialog() {
  if (!shiftReplacementOverlay) return;
  shiftReplacementOverlay.hidden = true;
  document.body.classList.remove("overflow-hidden");
}

function renderShiftReplacementCandidates(candidates) {
  if (!shiftReplacementList) return;
  const rows = Array.isArray(candidates) ? candidates : [];
  if (!rows.length) {
    const empty = document.createElement("div");
    empty.className = "shift-replacement-empty";
    empty.textContent = "По текущему графику свободных коллег не найдено. Возможно, замену придётся согласовать с руководителем вручную.";
    shiftReplacementList.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const candidate of rows) {
    const card = document.createElement("div");
    card.className = "shift-replacement-person";

    const name = document.createElement("div");
    name.className = "shift-replacement-name";
    name.textContent = String(candidate?.display_name || "Сотрудник");

    const badge = document.createElement("span");
    const recovery = candidate?.availability === "recovery";
    badge.className = `shift-replacement-badge${recovery ? " is-recovery" : ""}`;
    badge.textContent = recovery ? "Отсыпной · крайний вариант" : "Выходной";

    card.append(name, badge);
    fragment.appendChild(card);
  }
  shiftReplacementList.replaceChildren(fragment);
}

function mapShiftReplacementError(error) {
  const message = String(error?.message || "");
  if (/SHIFT_NOT_SCHEDULED/i.test(message)) {
    return "На выбранную дату у вас нет смены.";
  }
  if (/DEPARTMENT_NOT_FOUND/i.test(message)) {
    return "Подбор доступен только сотрудникам, добавленным в отдел.";
  }
  if (/TIMESHEET_NOT_FOUND/i.test(message)) {
    return "Сохранённый табель за этот месяц не найден.";
  }
  if (/find_my_shift_replacement_candidates|schema cache|PGRST202/i.test(message)) {
    return "В базе нужно запустить supabase-sql/054_shift_replacement_candidates.sql.";
  }
  return message || "Не удалось подобрать возможную замену.";
}

async function findSelectedShiftReplacement(index = selectedShiftIndex) {
  if (!canFindShiftReplacement) {
    setError("Подбор замены доступен сотрудникам, добавленным в отдел.");
    return;
  }
  if (!Number.isInteger(index)) {
    setError("Сначала выберите рабочую смену в табеле.");
    return;
  }
  if (!isReportableShift(index)) {
    setError("На выбранную дату нет смены. Выберите день, когда вам нужно выйти на работу.");
    return;
  }

  const nightShift = isSelectedNightShift(index);
  const dateLabel = `${index + 1} ${monthNames[month].toLowerCase()} ${year}`;
  closeDayEditor();
  if (shiftReplacementTitle) shiftReplacementTitle.textContent = `Замена на ${dateLabel}`;
  if (shiftReplacementIntro) {
    shiftReplacementIntro.textContent = nightShift
      ? "Сначала показаны коллеги с полноценным выходным. Люди с отсыпным перечислены ниже только как крайний вариант для ночной смены."
      : "Показаны коллеги, у которых на эту дату в табеле стоит полноценный выходной.";
  }
  if (shiftReplacementList) {
    const loading = document.createElement("div");
    loading.className = "shift-replacement-empty";
    loading.textContent = "Проверяем график отдела…";
    shiftReplacementList.replaceChildren(loading);
  }
  if (shiftReplacementOverlay) shiftReplacementOverlay.hidden = false;
  document.body.classList.add("overflow-hidden");

  findReplacementBtn.disabled = true;
  if (timesheetDayEditorFindReplacement) timesheetDayEditorFindReplacement.disabled = true;
  setError(null);
  try {
    const candidates = await findMyShiftReplacementCandidates(year, month, index + 1);
    renderShiftReplacementCandidates(candidates);
  } catch (error) {
    if (shiftReplacementList) {
      const failure = document.createElement("div");
      failure.className = "shift-replacement-empty";
      failure.textContent = mapShiftReplacementError(error);
      shiftReplacementList.replaceChildren(failure);
    }
  } finally {
    findReplacementBtn.disabled = false;
    if (timesheetDayEditorFindReplacement) timesheetDayEditorFindReplacement.disabled = false;
  }
}

function mapShiftUnavailableError(error) {
  const message = String(error?.message || "");
  if (/SHIFT_NOT_SCHEDULED/i.test(message)) {
    return "На выбранную дату у вас нет смены. Выберите дату с дневной или ночной сменой.";
  }
  if (/DEPARTMENT_NOT_FOUND/i.test(message)) {
    return "Вы пока не состоите в отделе, поэтому сообщение некому отправить.";
  }
  if (/TIMESHEET_NOT_FOUND/i.test(message)) {
    return "Сохранённый табель за этот месяц не найден.";
  }
  if (/report_my_shift_unavailable|schema cache|PGRST202/i.test(message)) {
    return "В базе нужно запустить supabase-sql/053_shift_unavailable_reports.sql.";
  }
  return message || "Не удалось сообщить о смене.";
}

async function reportSelectedShiftUnavailable(index = selectedShiftIndex) {
  if (!canReportShiftUnavailable) {
    setError("Сообщение доступно сотрудникам, добавленным в отдел.");
    return;
  }
  if (!Number.isInteger(index)) {
    setError("Сначала выберите рабочую смену в табеле.");
    return;
  }
  if (!isReportableShift(index)) {
    setError("На выбранную дату нет смены. Выберите день, когда вам нужно выйти на работу.");
    return;
  }

  const dateLabel = `${index + 1} ${monthNames[month].toLowerCase()} ${year}`;
  const approved = await confirmDialog({
    title: "Не сможете выйти на смену?",
    message: `Сообщить руководителю и редакторам отдела о смене ${dateLabel}?`,
    note: "В табеле появится комментарий от вашего имени. Саму смену система не удалит.",
    confirmText: "Сообщить",
    cancelText: "Отмена",
    tone: "warning",
  });
  if (!approved) return;

  shiftUnavailableBtn.disabled = true;
  if (timesheetDayEditorUnavailable) timesheetDayEditorUnavailable.disabled = true;
  setSaveStatus("Отправляю сообщение…", "busy");
  setError(null);

  try {
    const result = await reportMyShiftUnavailable(year, month, index + 1);
    const nextComment = String(result?.comment || "Комментарий от сотрудника: Не смогу выйти");
    shiftComments[index] = nextComment;
    updateShiftCommentCell(dayInputs[index]?.closest("td"), nextComment);
    updateShiftCommentCell(nightInputs[index]?.closest("td"), nextComment);
    renderAlternativeTimesheetViews();
    syncDayEditor();
    if (!dirty) lastSavedJSON = JSON.stringify(currentPayload());

    if (result?.already_reported) {
      setSaveStatus("Вы уже сообщили об этой смене", "ok");
      return;
    }

    if (Number(result?.recipients) < 1) {
      setSaveStatus("Комментарий добавлен", "ok");
      setError("В отделе пока не назначен руководитель или редактор табеля. Комментарий сохранён, но адресное уведомление отправить некому.");
      return;
    }

    try {
      await sendPushNotifications({
        departmentKey: result.department_key,
        type: "shift_unavailable",
      });
      setSaveStatus("Руководитель уведомлён", "ok");
    } catch {
      setSaveStatus("Сообщение сохранено", "ok");
      setError("Комментарий и уведомление внутри сайта сохранены, но push мог не отправиться.");
    }
  } catch (error) {
    setSaveStatus("Не удалось сообщить", "err");
    setError(mapShiftUnavailableError(error));
  } finally {
    shiftUnavailableBtn.disabled = false;
    if (timesheetDayEditorUnavailable) timesheetDayEditorUnavailable.disabled = false;
  }
}

function buildTableForMonth() {
  resetTableDom();
  selectedShiftIndex = null;

  daysInMonth = new Date(year, month + 1, 0).getDate();
  isHoliday = new Array(daysInMonth).fill(false);
  isTransferredOff = new Array(daysInMonth).fill(false);
  isShortDay = new Array(daysInMonth).fill(false);
  dayHours = new Array(daysInMonth).fill(0);
  nightHours = new Array(daysInMonth).fill(0);
  leaveType = new Array(daysInMonth).fill(null);
  shiftComments = new Array(daysInMonth).fill("");

  currentLoadedPayload = null;
  productionCalendarVersion = null;
  personalSharedMarksChanged = false;
  currentPaySummary = createEmptyPaySummary();
  currentMoneySnapshot = null;
  fillActualInputsFromState();
  syncActualNetInputUi();
  renderMonthStatusUi();
  renderActualHintUi();

  const emptyTh = document.createElement("th");
  emptyTh.classList.add("label-cell");
  headerRow.appendChild(emptyTh);

  for (let i = 1; i <= daysInMonth; i++) {
    const th = document.createElement("th");
    th.dataset.dayIndex = String(i - 1);

    const weekend = isWeekendByIndex(year, month, i - 1);
    if (weekend) th.classList.add("weekend-col");

    const dowIdx = new Date(year, month, i).getDay();
    const numEl = document.createElement("span");
    numEl.style.display = "block";
    numEl.textContent = String(i);

    const dowEl = document.createElement("span");
    dowEl.className = "th-dow";
    dowEl.textContent = DOW_SHORT[dowIdx];
    if (weekend) dowEl.style.color = "rgba(252, 165, 165, 0.7)";

    th.appendChild(numEl);
    th.appendChild(dowEl);

     th.style.cursor = "pointer";
    th.title = "1 клик — праздник. 2 клика — перенесённый выходной. 3 клика — сокращённый день.";

    let clickCount = 0;
    let clickTimer = null;

    th.addEventListener("click", (e) => {
      const idx = Number(e.currentTarget.dataset.dayIndex);
      selectShiftDay(idx);
      if (personalTimesheetReadOnly) return;
      clickCount += 1;

      if (clickTimer) clearTimeout(clickTimer);

      clickTimer = setTimeout(() => {
        if (clickCount === 1) {
          isHoliday[idx] = true;
          isTransferredOff[idx] = false;
          isShortDay[idx] = false;
        } else if (clickCount === 2) {
          isHoliday[idx] = false;
          isTransferredOff[idx] = true;
          isShortDay[idx] = false;
        } else if (clickCount >= 3) {
          isHoliday[idx] = false;
          isTransferredOff[idx] = false;
          isShortDay[idx] = true;
        }

        clickCount = 0;
        clickTimer = null;

        personalSharedMarksChanged = true;
        updateDayMarkClasses(idx);
        recalcAll();
        scheduleSave();
        updateMobileToolbar();
      }, 320);
    });

    th.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (personalTimesheetReadOnly) return;
      const idx = Number(e.currentTarget.dataset.dayIndex);
      isHoliday[idx] = false;
      isTransferredOff[idx] = false;
      isShortDay[idx] = false;
      personalSharedMarksChanged = true;
      updateDayMarkClasses(idx);
      recalcAll();
      scheduleSave();
      updateMobileToolbar();
    });

    headerRow.appendChild(th);
    headerCells.push(th);
  }

  dayRow.appendChild(makeLabelCell("День"));
  nightRow.appendChild(makeLabelCell("Ночь"));

  for (let i = 0; i < daysInMonth; i++) {
    const weekend = isWeekendByIndex(year, month, i);

    const dayTd = document.createElement("td");
    dayTd.classList.add("shift-comment-cell");
    if (weekend) dayTd.classList.add("weekend-col");

    const dayInput = document.createElement("input");
    dayInput.type = "text";
    dayInput.inputMode = "text";
    dayInput.placeholder = "";
    dayInput.classList.add("input-hour","input-glass");
    dayInput.autocapitalize = "characters";
    dayInput.spellcheck = false;
    hardenTimesheetInput(dayInput, { requireEditingIntent: true });

    attachPrevValueTracking(dayInput);
    attachArrowNavigation(dayInput, "day", i);

    dayInput.addEventListener("focus", () => {
      selectShiftDay(i, { scroll: isMobileNow() });
      if (isMobileNow()) {
        updateMobileToolbar();
      }
    });

    dayTd.addEventListener("pointerdown", () => selectShiftDay(i));

    dayInput.addEventListener("blur", () => {
      const s = String(dayInput.value ?? "").trim();
      if (s === "0" || s === "0.0" || s === "0,0") {
        dayInput.value = "";
        dayHours[i] = 0;
        scheduleSave();
        recalcAll();
      }
      if (String(dayInput.value ?? "").trim().toUpperCase() === "О") {
        dayInput.value = "ОТ";
        dayInput.dataset.prev = "ОТ";
      }
    });

    dayInput.addEventListener("input", () => {
      if (dayEditorForwardedInput !== dayInput && rejectUnexpectedTimesheetAutofill(dayInput)) return;
      const sanitized = sanitizeDayCellValue(dayInput.value);
      if (sanitized !== dayInput.value) dayInput.value = sanitized;
      const raw = dayInput.value;
      const hadDismissalAtCell = isDismissedLeaveType(leaveType[i]);

      if (!raw.trim()) {
        setError(null);
        if (hadDismissalAtCell) {
          clearDismissalTail(i);
          applyDismissalLock({ clearFuture: false });
        }
        if (leaveType[i]) {
          leaveType[i] = null;
          unlockNightCell(i);
          applyDismissalLock({ clearFuture: false });
        }
        dayHours[i] = 0;
        dayInput.dataset.prev = "";
        recalcAll();
        scheduleSave();
        return;
      }

      const parsed = parseHoursOrLeave(raw);

      if (parsed.kind === "leave") {
        if (weekend && parsed.leave !== "vac_paid" && parsed.leave !== DISMISSED_LEAVE_TYPE) {
          setError("На выходные можно ставить только ОТ как календарную отметку отпуска.");
          revertToPrev(dayInput);
          return;
        }
        if (hadDismissalAtCell && parsed.leave !== DISMISSED_LEAVE_TYPE) {
          clearDismissalTail(i);
        }
        setError(null);
        leaveType[i] = parsed.leave;
        dayInput.value = sanitizeLeaveDisplayValue(raw, parsed.leave);
        dayHours[i] = 0;
        nightHours[i] = 0;
        lockNightCell(i);
        dayInput.dataset.prev = dayInput.value;
        applyDismissalLock({ clearFuture: true });
        recalcAll();
        scheduleSave();
        return;
      }

      if (parsed.kind === "hours") {
        setError(null);
        if (hadDismissalAtCell) {
          clearDismissalTail(i);
          applyDismissalLock({ clearFuture: false });
        }
        if (leaveType[i]) {
          leaveType[i] = null;
          unlockNightCell(i);
          applyDismissalLock({ clearFuture: false });
        }
        const nextDay = sanitizeHourNumber(parsed.hours);
        const nextNight = sanitizeHourNumber(nightHours[i] || 0);
        const ok = clampDayTotalOrRevert({ index: i, nextDay, nextNight, onRevert: () => revertToPrev(dayInput) });
        if (!ok) return;
        dayHours[i] = nextDay;
        dayInput.dataset.prev = dayInput.value;
        recalcAll();
        scheduleSave();
        return;
      }

      setError("Некорректное значение. Допустимы только числа или коды: ОТ, ОД, ОЗ, У, УД, Б, НТ, УВ.");
    });

    dayTd.appendChild(dayInput);
    dayRow.appendChild(dayTd);
    dayInputs.push(dayInput);

    const nightTd = document.createElement("td");
    nightTd.classList.add("night-cell", "shift-comment-cell");
    if (weekend) nightTd.classList.add("weekend-col");

    const nightInput = document.createElement("input");
    nightInput.type = "text";
    nightInput.inputMode = "decimal";
    nightInput.placeholder = "";
    nightInput.classList.add("input-hour","input-glass");
    nightInput.spellcheck = false;
    hardenTimesheetInput(nightInput, { requireEditingIntent: true });

    attachPrevValueTracking(nightInput);
    attachArrowNavigation(nightInput, "night", i);

    nightInput.addEventListener("focus", () => {
      selectShiftDay(i, { scroll: isMobileNow() });
      if (isMobileNow()) {
        updateMobileToolbar();
      }
    });

    nightTd.addEventListener("pointerdown", () => selectShiftDay(i));

    nightInput.addEventListener("blur", () => {
      const s = String(nightInput.value ?? "").trim();
      if (s === "0" || s === "0.0" || s === "0,0") {
        nightInput.value = "";
        nightHours[i] = 0;
        scheduleSave();
        recalcAll();
      }
    });

    nightInput.addEventListener("input", () => {
      if (dayEditorForwardedInput !== nightInput && rejectUnexpectedTimesheetAutofill(nightInput)) return;
      if (leaveType[i]) return;
      const sanitized = sanitizeNumericValue(nightInput.value);
      if (sanitized !== nightInput.value) nightInput.value = sanitized;
      const raw = nightInput.value;
      if (!raw.trim()) {
        setError(null);
        nightHours[i] = 0;
        nightInput.dataset.prev = "";
        recalcAll();
        scheduleSave();
        return;
      }
      const n = parseNumber(raw);
      if (!Number.isFinite(n)) {
        setError("Ночные: введите число или оставьте пусто.");
        return;
      }
      const nextNight = sanitizeHourNumber(n);
      const nextDay = sanitizeHourNumber(dayHours[i] || 0);
      const ok = clampDayTotalOrRevert({ index: i, nextDay, nextNight, onRevert: () => revertToPrev(nightInput) });
      if (!ok) return;
      setError(null);
      nightHours[i] = nextNight;
      nightInput.dataset.prev = nightInput.value;
      recalcAll();
      scheduleSave();
    });

    nightTd.appendChild(nightInput);
    nightRow.appendChild(nightTd);
    nightInputs.push(nightInput);
  }
}

function applyMonthMoneyContext(payload) {
  if (okladInput) okladInput.readOnly = hasDatedPay(payload);
  if (useProfileOkladBtn) useProfileOkladBtn.disabled = hasDatedPay(payload);
  currentMoneySnapshot = resolveMoneySnapshotFromPayload(payload);

  if (currentMoneySnapshot?.okladSnapshot > 0) {
    if (okladInput) okladInput.value = formatMoneyForInput(currentMoneySnapshot.okladSnapshot);
    return;
  }

  const fallbackProfileOklad = Number(profileOklad);
  if (Number.isFinite(fallbackProfileOklad) && fallbackProfileOklad > 0) {
    currentMoneySnapshot = createMoneySnapshot(fallbackProfileOklad, "profile");
    if (okladInput) okladInput.value = formatMoneyForInput(fallbackProfileOklad);
    return;
  }

  currentMoneySnapshot = null;
  if (okladInput) okladInput.value = "";
}

function renderInputsFromState() {
  for (let i = 0; i < daysInMonth; i++) {
    updateDayMarkClasses(i);
    const dt = normalizeLeaveTypeLegacy(leaveType[i]);
    if (dt) dayInputs[i].value = leaveTypeToCode(dt, "ОТ");
    else dayInputs[i].value = formatHourForInput(dayHours[i]);

    if (leaveType[i]) lockNightCell(i);
    else {
      unlockNightCell(i);
      nightInputs[i].value = formatHourForInput(nightHours[i]);
    }

    dayInputs[i].dataset.prev = dayInputs[i].value ?? "";
    nightInputs[i].dataset.prev = nightInputs[i].value ?? "";
    const comment = String(shiftComments[i] ?? "").trim();
    updateShiftCommentCell(dayInputs[i]?.closest("td"), comment);
    updateShiftCommentCell(nightInputs[i]?.closest("td"), comment);
  }

  applyDismissalLock({ clearFuture: true });
}

function applyPayload(payload) {
  timesheetSaveBase=structuredClone(payload??null);
  currentLoadedPayload = payload ?? null;
  personalSharedMarksChanged = false;
  applyNormContextFromPayload(payload);

  if (!payload || typeof payload !== "object") {
    currentPaySummary = createEmptyPaySummary();
    fillActualInputsFromState();
    applyMonthMoneyContext(null);
    applyEmploymentDateDefaults();
    renderInputsFromState();
    syncPaidLeaveControls();
    updateMobileToolbar();
    return;
  }

  if (Array.isArray(payload.isHoliday) && payload.isHoliday.length === daysInMonth) {
    isHoliday = payload.isHoliday;
  }
  if (Array.isArray(payload.isTransferredOff) && payload.isTransferredOff.length === daysInMonth) {
    isTransferredOff = payload.isTransferredOff;
  }
  if (Array.isArray(payload.isShortDay) && payload.isShortDay.length === daysInMonth) {
    isShortDay = payload.isShortDay;
  }
  if (Array.isArray(payload.dayHours) && payload.dayHours.length === daysInMonth) dayHours = payload.dayHours;
  if (Array.isArray(payload.nightHours) && payload.nightHours.length === daysInMonth) nightHours = payload.nightHours;
  if (Array.isArray(payload.leaveType) && payload.leaveType.length === daysInMonth) {
    leaveType = payload.leaveType.map((x) => normalizeLeaveTypeLegacy(x));
  }
  shiftComments = normalizeShiftComments(payload.shiftComments, daysInMonth);

  currentPaySummary = normalizeStoredPaySummary(payload.paySummary);
  applyMonthMoneyContext(payload);
  applyEmploymentDateDefaults();

  renderInputsFromState();

  fillActualInputsFromState();
  syncActualNetInputUi();
  syncPaidLeaveControls();
  updateMobileToolbar();

}

function openMyShiftComment(target) {
  const cell = target?.closest?.("td.shift-comment-cell");
  if (!cell?.classList.contains("has-shift-comment")) return;
  const input = cell.querySelector("input.input-hour");
  const index = Number(input?.dataset.idx);
  if (!Number.isInteger(index) || !shiftComments[index]) return;
  openShiftCommentDialog({
    anchor: cell,
    title: `${index + 1} ${monthNames[month].toLowerCase()}`,
    comment: shiftComments[index],
  });
}

let myShiftCommentLongPress = null;

function clearMyShiftCommentLongPress() {
  if (!myShiftCommentLongPress) return;
  clearTimeout(myShiftCommentLongPress.timer);
  myShiftCommentLongPress = null;
}

function handleMyShiftCommentClick(event) {
  const cell = event.target?.closest?.("td.shift-comment-cell.has-shift-comment");
  if (!cell) return;
  const rect = cell.getBoundingClientRect();
  if (event.clientX < rect.right - 24 || event.clientY > rect.top + 24) return;
  event.preventDefault();
  openMyShiftComment(cell);
}

function handleMyShiftCommentPointerDown(event) {
  if (event.pointerType === "mouse") return;
  const cell = event.target?.closest?.("td.shift-comment-cell.has-shift-comment");
  if (!cell) return;
  clearMyShiftCommentLongPress();
  myShiftCommentLongPress = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    timer: setTimeout(() => {
      openMyShiftComment(cell);
      myShiftCommentLongPress = null;
    }, 600),
  };
}

function handleMyShiftCommentPointerMove(event) {
  if (!myShiftCommentLongPress || event.pointerId !== myShiftCommentLongPress.pointerId) return;
  if (Math.hypot(event.clientX - myShiftCommentLongPress.x, event.clientY - myShiftCommentLongPress.y) > 10) {
    clearMyShiftCommentLongPress();
  }
}

function setFromQueryOrNow() {
  const u = new URL(location.href);
  const hasYear = u.searchParams.has("year");
  const hasMonth = u.searchParams.has("month");
  const qYear = Number(u.searchParams.get("year"));
  const qMonth = Number(u.searchParams.get("month"));
  const qDay = Number(u.searchParams.get("day"));

  if (!hasYear && !hasMonth) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth();
  } else {
    if (Number.isInteger(qYear) && qYear >= 2000 && qYear <= 2100) year = qYear;
    if (Number.isInteger(qMonth) && qMonth >= 0 && qMonth <= 11) month = qMonth;
  }

  focusDayIndex = (Number.isInteger(qDay) && qDay >= 1 && qDay <= 31) ? qDay - 1 : null;
  if (monthSelect) monthSelect.value = String(month);
}

function fillYearOptions() {
  const nowY = new Date().getFullYear();
  yearSelect.innerHTML = "";
  for (let y = nowY - 2; y <= nowY + 1; y++) {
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
  u.searchParams.delete("day");
  focusDayIndex = null;
  history.replaceState(null, "", u.toString());
}

function syncOkladActionState() {
  if (!useProfileOkladBtn) return;
  const canUse = Number.isFinite(Number(profileOklad)) && Number(profileOklad) > 0;
  useProfileOkladBtn.disabled = !canUse;
  useProfileOkladBtn.classList.toggle("opacity-60", !canUse);
  useProfileOkladBtn.classList.toggle("cursor-not-allowed", !canUse);
}

function queueAdjacentMonthPrefetch(targetYear, targetMonth) {
  cancelAdjacentMonthPrefetch?.();
  cancelAdjacentMonthPrefetch = scheduleAdjacentMonthPrefetch(
    targetYear,
    targetMonth,
    ({ year: adjacentYear, month: adjacentMonth }) => Promise.all([
      loadTimesheet(adjacentYear, adjacentMonth),
      listMyTimesheetsBefore(adjacentYear, adjacentMonth, { withPayload: true }),
      getProductionCalendarMonth(adjacentYear, adjacentMonth, { branch: profileBranch }),
    ])
  );
}

async function loadCurrentMonthFromDb(targetYear = year, targetMonth = month) {
  const finishDataTiming = beginPageTiming("data");
  let finishRenderTiming = () => {};
  setSaveStatus("Загружаю…", "busy");
  try {
    await draftSeedReady;
    let [payload, previousRows, productionCalendar] = await Promise.all([
      isDraftMode && draftSeed?.year === targetYear && draftSeed?.month === targetMonth
        ? Promise.resolve(structuredClone(draftSeed.payload))
        : loadTimesheet(targetYear, targetMonth),
      listMyTimesheetsBefore(targetYear, targetMonth, { withPayload: true }),
      getProductionCalendarMonth(targetYear, targetMonth, { branch: profileBranch }),
    ]);
    finishDataTiming();
    finishRenderTiming = beginPageTiming("render");
    payload = await hydrateDatedPay(payload, targetYear, targetMonth);
    year = targetYear;
    month = targetMonth;
    buildTableForMonth();
    dismissedBeforeMonth = previousRows.some((row) => payloadHasDismissal(row?.payload));
    applyPayload(payload);
    if (isDraftMode) {
      currentPaySummary.actual = createEmptyPaySummary().actual;
      fillActualInputsFromState();
      draftSeed = null;
    }
    productionCalendarVersion = productionCalendar?.version ?? null;
    if (!hasDatedPay(payload) && shouldApplyProductionCalendar(payload, productionCalendar)) {
      isHoliday = productionCalendar.isHoliday.map(Boolean);
      isTransferredOff = productionCalendar.isTransferredOff.map(Boolean);
      isShortDay = productionCalendar.isShortDay.map(Boolean);
      renderInputsFromState();
    }
    monthDataLoaded = true;

    if (payload) {
      recalcAll();
      lastSavedJSON = JSON.stringify(currentPayload());
      dirty = false;
      setSaveStatus("Сохранено", "ok");
    } else {
      recalcAll();
      lastSavedJSON = JSON.stringify(currentPayload());
      dirty = false;
      setSaveStatus("Новый табель", "neutral");
    }
    setError(null);
    if (isDraftMode) {
      setSaveStatus("Черновик — без сохранения", "neutral");
      const backLink = document.getElementById("realTimesheetLink");
      if (backLink) backLink.href = `table.html?year=${year}&month=${month}`;
    }
    queueAdjacentMonthPrefetch(targetYear, targetMonth);
    if (!isDraftMode) cachePersonalTimesheet(currentPayload());
    finishRenderTiming();
    return true;
  } catch (e) {
    finishDataTiming("failed");
    finishRenderTiming("failed");
    setSaveStatus("Ошибка загрузки", "err");
    setError(e?.message || "Не удалось загрузить табель.");
    return false;
  }
}

function cachePersonalTimesheet(payload) {
  if (isDraftMode) return;
  saveOfflineTimesheet({ userId: moneyProfile?.user_id, page: "table", title: "Личный табель", year, month,
    rows: [{ name: moneyProfile?.display_name || "Мой график", ...payload, position: profilePosition }] });
}

function isMobileNow() {
  return window.matchMedia?.("(max-width: 767px)")?.matches ?? (window.innerWidth < 768);
}

function scrollTableToColumn(idx) {
  if (!tableScrollable) return;
  const th = headerCells[idx];
  if (!th) return;
  const containerWidth = tableScrollable.clientWidth;
  const thLeft = th.offsetLeft;
  const thWidth = th.offsetWidth;
  const labelWidth = 46;
  const targetScrollLeft = thLeft - labelWidth - (containerWidth - labelWidth) / 2 + thWidth / 2;
  tableScrollable.scrollTo({
    left: Math.max(0, targetScrollLeft),
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });
}

function updateMobileToolbar() {
  if (!isMobileNow()) return;
  const idx = mobileSelectedIdx;
  if (!Number.isInteger(idx) || idx < 0 || idx >= daysInMonth) return;

  const d = new Date(year, month, idx + 1);
  if (mDayLabel) mDayLabel.textContent = `${idx + 1} · ${DOW_SHORT[d.getDay()]}`;
  if (mHolidayBtn) mHolidayBtn.classList.toggle("is-active", Boolean(isHoliday[idx]));
  if (mTransferredBtn) mTransferredBtn.classList.toggle("is-active", Boolean(isTransferredOff[idx]));
  if (mShortBtn) mShortBtn.classList.toggle("is-active", Boolean(isShortDay[idx]));
}

function setMobileDay(idx) {
  if (idx < 0) idx = 0;
  if (idx >= daysInMonth) idx = daysInMonth - 1;
  selectShiftDay(idx, { scroll: true });
}

mPrevDayBtn?.addEventListener("click", () => setMobileDay(mobileSelectedIdx - 1));
mNextDayBtn?.addEventListener("click", () => setMobileDay(mobileSelectedIdx + 1));
mTodayBtn?.addEventListener("click", () => {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() === month) setMobileDay(now.getDate() - 1);
});
mHolidayBtn?.addEventListener("click", () => {
  if (personalTimesheetReadOnly) return;
  const idx = mobileSelectedIdx;
  if (!Number.isInteger(idx)) return;

  const next = !isHoliday[idx];
  isHoliday[idx] = next;
  isTransferredOff[idx] = false;
  isShortDay[idx] = false;

  if (!next) {
    isHoliday[idx] = false;
  }
  personalSharedMarksChanged = true;
  updateDayMarkClasses(idx);
  recalcAll();
  scheduleSave();
  updateMobileToolbar();
});

mTransferredBtn?.addEventListener("click", () => {
  if (personalTimesheetReadOnly) return;
  const idx = mobileSelectedIdx;
  if (!Number.isInteger(idx)) return;

  const next = !isTransferredOff[idx];
  isHoliday[idx] = false;
  isTransferredOff[idx] = next;
  isShortDay[idx] = false;

  if (!next) {
    isTransferredOff[idx] = false;
  }

  personalSharedMarksChanged = true;
  updateDayMarkClasses(idx);
  recalcAll();
  scheduleSave();
  updateMobileToolbar();
});

mShortBtn?.addEventListener("click", () => {
  if (personalTimesheetReadOnly) return;
  const idx = mobileSelectedIdx;
  if (!Number.isInteger(idx)) return;

  const next = !isShortDay[idx];
  isHoliday[idx] = false;
  isTransferredOff[idx] = false;
  isShortDay[idx] = next;

  if (!next) {
    isShortDay[idx] = false;
  }

  personalSharedMarksChanged = true;
  updateDayMarkClasses(idx);
  recalcAll();
  scheduleSave();
  updateMobileToolbar();
});

function updateDayMarkClasses(index) {
  const col = [
    headerCells[index],
    dayInputs[index]?.closest("td"),
    nightInputs[index]?.closest("td"),
  ].filter(Boolean);

  for (const el of col) {
    el.classList.remove("holiday-col", "transferred-col", "short-col");

    if (isHoliday[index]) el.classList.add("holiday-col");
    else if (isTransferredOff[index]) el.classList.add("transferred-col");
    else if (isShortDay[index]) el.classList.add("short-col");
  }
}

saveBtn?.addEventListener("click", async () => { await doSaveTimesheet(); });

document.getElementById("draftBtn")?.addEventListener("click", () => {
  if (!monthDataLoaded || isDraftMode) return;
  const draftWindow = window.open(`table.html?year=${year}&month=${month}&draft=1`, "_blank");
  if (!draftWindow) {
    setError("Разрешите открытие новой вкладки, чтобы открыть черновик.");
    return;
  }
  const seed = { year, month, payload: structuredClone(currentPayload()) };
  const receive = (event) => {
    if (event.origin !== location.origin || event.source !== draftWindow || event.data?.type !== "alvisa-draft-ready") return;
    draftWindow.postMessage({ type: "alvisa-draft-seed", seed }, location.origin);
    window.removeEventListener("message", receive);
    clearTimeout(timeout);
  };
  const timeout = setTimeout(() => window.removeEventListener("message", receive), 30000);
  window.addEventListener("message", receive);
});

setupPaymentExplanations({
  getContext: () => ({ calculated: currentPaySummary.calculated, actual: currentPaySummary.actual,
    firstHalfDay: sumRange(dayHours, 0, Math.min(14, daysInMonth - 1)),
    firstHalfNight: sumRange(nightHours, 0, Math.min(14, daysInMonth - 1)),
    holiday: holidayWorkedTotals(), draft: isDraftMode }),
  ensureAccess: () => ensureTableMoneyAccess(),
});

findReplacementBtn?.addEventListener("click", () => {
  void findSelectedShiftReplacement(selectedShiftIndex);
});

timesheetDayEditorFindReplacement?.addEventListener("click", () => {
  void findSelectedShiftReplacement(activeDayEditorIndex);
});

shiftUnavailableBtn?.addEventListener("click", () => {
  void reportSelectedShiftUnavailable(selectedShiftIndex);
});

timesheetDayEditorUnavailable?.addEventListener("click", () => {
  void reportSelectedShiftUnavailable(activeDayEditorIndex);
});

exportCalendarBtn?.addEventListener("click", () => {
  const result = downloadShiftCalendar({
    year,
    month,
    dayHours,
    nightHours,
    shiftComments,
    calendarName: `График ALVISA SALARY — ${monthNames[month]} ${year}`,
  });

  if (!result.events.length) {
    setError("В выбранном месяце пока нет смен для экспорта.");
    return;
  }

  setError(null);
  setSaveStatus(`Календарь: ${result.events.length} событий`, "ok");
});

okladInput?.addEventListener("input", () => {
  if (restoreUnfocusedNumericInput(
    okladInput,
    currentMoneySnapshot?.okladSnapshot,
    document.activeElement
  )) {
    okladInput.value = formatMoneyForInput(currentMoneySnapshot.okladSnapshot);
    return;
  }

  const raw = String(okladInput.value ?? "").trim();
  const parsed = parseNumber(raw);

  if (!raw) {
    currentMoneySnapshot = null;
  } else if (Number.isFinite(parsed) && parsed > 0) {
    currentMoneySnapshot = createMoneySnapshot(parsed, "manual");
  } else {
    currentMoneySnapshot = null;
  }

  recalcAll();
  scheduleSave();
});

useProfileOkladBtn?.addEventListener("click", () => {
  const nextOklad = Number(profileOklad);
  if (!(Number.isFinite(nextOklad) && nextOklad > 0)) {
    setError("В профиле пока не указан оклад.");
    return;
  }

  currentMoneySnapshot = createMoneySnapshot(nextOklad, "profile");
  if (okladInput) okladInput.value = formatMoneyForInput(nextOklad);

  setError(null);
  recalcAll();
  scheduleSave();
});

async function changeTimesheetMonth() {
  if (monthTransitionPending) return;
  if (dirty && !isDraftMode && isManualSaveWarningEnabled()) {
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
  const shell = document.querySelector(".timesheet-shell");
  if (shell) shell.inert = true;
  closeDayEditor();
  clearTimeout(timesheetSaveTimer);
  try {
    await runTimesheetTask(async () => {
      if (dirty && !(await saveTimesheetNow())) return;
      if (!(await loadCurrentMonthFromDb(nextYear, nextMonth))) {
        year = previousYear;
        month = previousMonth;
        return;
      }
      updateUrlForMonth();
      applyPersonalTimesheetEditability();
      if (isMobileNow()) setMobileDay(mobileSelectedIdx < daysInMonth ? mobileSelectedIdx : 0);
    });
  } finally {
    yearSelect.value = String(year);
    monthSelect.value = String(month);
    monthTransitionPending = false;
    if (shell) shell.inert = false;
  }
}

window.addEventListener("beforeunload", (event) => {
  if (!dirty || isDraftMode || !isManualSaveWarningEnabled()) return;
  event.preventDefault();
  event.returnValue = "";
});

monthSelect?.addEventListener("change", changeTimesheetMonth);
yearSelect?.addEventListener("change", changeTimesheetMonth);

setupTimesheetViews();
setupTableMoneyControls();
setupActualMoneyControls();

tableScrollable?.addEventListener("click", handleMyShiftCommentClick);
tableScrollable?.addEventListener("contextmenu", (event) => {
  const cell = event.target?.closest?.("td.shift-comment-cell.has-shift-comment");
  if (!cell) return;
  event.preventDefault();
  openMyShiftComment(cell);
});
tableScrollable?.addEventListener("pointerdown", handleMyShiftCommentPointerDown);
tableScrollable?.addEventListener("pointerup", clearMyShiftCommentLongPress);
tableScrollable?.addEventListener("pointercancel", clearMyShiftCommentLongPress);
tableScrollable?.addEventListener("pointermove", handleMyShiftCommentPointerMove);

(async () => {
  const shell = document.querySelector(".timesheet-shell");
  if (shell) shell.inert = true;
  monthTransitionPending = true;
  try {
  try {
    await requireSession();
  } catch {
    location.href = "login.html?next=table.html";
    return;
  }

  if (!isDraftMode) startPresenceHeartbeat("Личный табель");

  let profile = null;

  try {
    profile = await getMyProfile();

    moneyProfile = profile ?? null;
    ensureTableMoneyAccess = createMoneyAccessGuard(profile, {
      title: "Показать выплаты",
      description: "Введите 4-значный PIN-код, чтобы показать оклад и расчёт выплат.",
      confirmText: "Показать",
    });
  } catch (e) {
    setSaveStatus("Ошибка профиля", "err");
    setError(e?.message || "Не удалось загрузить профиль.");
    return;
  }

  const missingProfileFields = getMissingRequiredProfileFields(profile);
if (missingProfileFields.length) {
  renderProfileCompletionGate(profile);
  return;
}

setFromQueryOrNow();
fillYearOptions();
updateUrlForMonth();
  profileRole = profile?.role ?? "user";
  profileOklad = profile?.oklad ?? null;
  profilePosition = profile?.position ?? "";
  profileGender = profile?.gender ?? null;
  profileBranch = profile?.branch ?? null;
  profileWeeklyHours = profile?.weekly_hours ?? null;
  profileEmploymentDate = profile?.employment_date ?? null;

  const [membershipDepartmentKey, managedDepartment] = await Promise.all([
    getMyDepartmentMembershipKey().catch(() => null),
    getMyManagedDepartment().catch(() => null),
  ]);

  canReportShiftUnavailable = !isDraftMode && Boolean(membershipDepartmentKey);
  canFindShiftReplacement = !isDraftMode && Boolean(membershipDepartmentKey);

  personalTimesheetReadOnly =
    !isDraftMode &&
    profileRole !== "owner" &&
    membershipDepartmentKey === "egais" &&
    managedDepartment?.key !== "egais";

  buildTableForMonth();
  applyPersonalTimesheetEditability();
  applyAutoCollapsedPanels(profile);

  const departmentTableAccess = managedDepartment ?? (
    membershipDepartmentKey === "egais"
      ? { key: "egais", name: "Отдел ЕГАИС", readOnly: true }
      : null
  );

  if (departmentTableAccess) {
  adminLink?.classList.remove("hidden");
  if (adminLink) {
    adminLink.href = `admin.html?department=${encodeURIComponent(departmentTableAccess.key)}`;
    const departmentLabel = departmentTableAccess.readOnly
      ? "График отдела ЕГАИС"
      : departmentTableAccess.name
        ? `Табель: ${departmentTableAccess.name}`
        : "Табель отдела";
    adminLink.setAttribute("aria-label", departmentLabel);
    adminLink.dataset.tooltip = departmentLabel;
    const hiddenLabel = adminLink.querySelector(".sr-only");
    if (hiddenLabel) hiddenLabel.textContent = departmentLabel;
  }
} else {
  adminLink?.classList.add("hidden");
}

  const moneyProtected = isMoneyProtectionEnabled(profile);
  okladVisible = !moneyProtected;
  payVisible = !moneyProtected;
  syncTableMoneyUi();
  syncOkladActionState();

  BASE_DAY_HOURS = getBaseDayHoursByProfile(currentNormProfile());
  LEAVE_HOURS_PER_DAY = BASE_DAY_HOURS;


  await loadCurrentMonthFromDb();
  applyPersonalTimesheetEditability();
  startPaymentCountdownTimer();

  if (isMobileNow()) {
    const now = new Date();
    const initIdx = (now.getFullYear() === year && now.getMonth() === month)
      ? now.getDate() - 1
      : 0;
    setMobileDay(Math.min(initIdx, daysInMonth - 1));
  }

  if (Number.isInteger(focusDayIndex) && focusDayIndex >= 0 && focusDayIndex < daysInMonth) {
    selectShiftDay(focusDayIndex, { scroll: true });
  }

  window.addEventListener("resize", () => {
    if (isMobileNow()) updateMobileToolbar();
  });
  } finally {
    monthTransitionPending = false;
    if (shell) shell.inert = false;
  }
})();


