import { supabase } from "./supabaseClient.js";
import {mergeTimesheet,TimesheetConflictError} from './features/timesheetMerge.js';

export async function staffAwardsContext() {
  const { data, error } = await supabase.rpc('staff_awards_context'); if (error) throw error; return data;
}
export async function staffAwardsCandidates() {
  const { data, error } = await supabase.rpc('staff_awards_candidates'); if (error) throw error; return data ?? [];
}
export async function staffAwardsProposalContext() {
  const { data, error } = await supabase.rpc('staff_awards_proposal_context'); if (error) throw error; return data;
}
export async function staffAwardsPropose(name, departmentKey, requestId) {
  const { data, error } = await supabase.rpc('staff_awards_propose', { p_name: name, p_department_key: departmentKey, p_request_id: requestId });
  if (error) throw error; return data;
}
export async function ownerStaffAwardProposals() {
  const { data, error } = await supabase.rpc('owner_staff_award_proposals'); if (error) throw error; return data ?? [];
}
export async function ownerReviewStaffAwardProposal({ id, decision, name, departmentKey, nomineeId = null, note = '' }) {
  const { data, error } = await supabase.rpc('owner_review_staff_award_proposal', {
    p_id: id, p_decision: decision, p_name: name, p_department_key: departmentKey, p_nominee_id: nomineeId, p_note: note,
  });
  if (error) throw error; return data;
}
export async function staffAwardsVote(kind, start, nominee, reason, requestId) {
  const { data, error } = await supabase.rpc('staff_awards_vote_v3', { p_kind:kind,p_period_start:start,p_nominee_id:nominee,p_reason:reason,p_request_id:requestId });
  if (error) throw error;
  return data;
}

export async function staffAwardsMonthMessages(start) {
  const { data, error } = await supabase.rpc('staff_awards_month_messages', { p_period_start:start });
  if (error) throw error;
  return data ?? [];
}
export async function staffAwardsMessages(kind,start) {
  const { data, error } = await supabase.rpc('staff_awards_messages', { p_kind:kind,p_period_start:start });
  if (error) throw error;
  return data ?? [];
}

export async function ownerPagePerformance() {
  const { data, error } = await supabase.rpc("owner_page_performance", { p_days: 7 });
  if (error) throw error;
  return data ?? [];
}

export async function ownerListEmployeeTransfers(userId) {
  const { data, error } = await supabase.rpc('owner_list_employee_transfers', { p_user_id: userId });
  if (error) throw error;
  return data ?? [];
}
export async function ownerEmployeeTransferOptions() {
  const { data, error } = await supabase.rpc('owner_employee_transfer_options');
  if (error) throw error;
  return data;
}
export async function ownerScheduleEmployeeTransfer(userId, terms) {
  const { data, error } = await supabase.rpc('owner_schedule_employee_transfer', {
    p_user_id: userId, p_effective_on: terms.date, p_department_key: terms.department,
    p_position: terms.position, p_branch: terms.branch, p_oklad: terms.oklad, p_weekly_hours: terms.weeklyHours,
  });
  if (error) throw error;
  return data;
}
export async function ownerCancelEmployeeTransfer(id) {
  const { error } = await supabase.rpc('owner_cancel_employee_transfer', { p_id: id });
  if (error) throw error;
}

export async function reportPagePerformance(batch) {
  await requireUserId();
  const { error } = await supabase.rpc("report_page_performance", batch);
  if (error) throw error;
}

export async function listManagedDepartmentCandidates(departmentKey, query = '') {
  const { data, error } = await supabase.rpc('managed_list_department_candidates', { p_department_key: departmentKey, p_query: query });
  if (error) throw error;
  return data ?? [];
}
export async function addManagedDepartmentCandidate(departmentKey, userId) {
  const { error } = await supabase.rpc('managed_add_department_candidate', { p_department_key: departmentKey, p_user_id: userId });
  if (error) throw error;
  managedTimesheetPromises.clear();
  managedTimesheetsBeforePromises.clear();
}

export async function saveDepartmentTimesheetSnapshot({ departmentKey, scope, year, month, name, payload }) {
  const { error } = await supabase.from('department_timesheet_snapshots').insert({
    department_key: departmentKey, scope, year, month, name, payload,
  });
  if (error) throw error;
}

export async function listDepartmentTimesheetSnapshots({ departmentKey, scope, year, month }) {
  const { data, error } = await supabase.from('department_timesheet_snapshots')
    .select('id,name,created_at,expires_at').eq('department_key', departmentKey).eq('scope', scope)
    .eq('year', year).eq('month', month).order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function loadDepartmentTimesheetSnapshot(id) {
  const { data, error } = await supabase.from('department_timesheet_snapshots')
    .select('id,department_key,scope,year,month,name,payload').eq('id', id).single();
  if (error) throw error;
  return data;
}

export async function deleteDepartmentTimesheetSnapshot(id) {
  const { error } = await supabase.from('department_timesheet_snapshots').delete().eq('id', id);
  if (error) throw error;
}
import { getSession } from "./auth.js";

export class BudgetConflict extends Error {}

export async function loadMyBudget() {
  const userId = await requireUserId();
  const { data, error } = await supabase.from("finance_budgets")
    .select("state, revision").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function saveMyBudget(state, revision) {
  const userId = await requireUserId();
  const query = revision === null
    ? supabase.from("finance_budgets").insert({ user_id: userId, state })
    : supabase.from("finance_budgets").update({ state, revision: revision + 1 })
      .eq("user_id", userId).eq("revision", revision);
  const { data, error } = await query.select("revision").maybeSingle();
  if (error?.code === "23505") throw new BudgetConflict("Бюджет уже изменён в другой вкладке.");
  if (error) throw error;
  if (!data) throw new BudgetConflict("Бюджет изменён в другой вкладке. Загружены свежие данные; повторите действие.");
  return data;
}

export async function listMyBudgetTimesheets(months) {
  const userId = await requireUserId();
  const refs = months.map(({ year, month }) => assertValidYearMonth(year, month));
  const { data, error } = await supabase.from("timesheets")
    .select("year, month, payload").eq("user_id", userId)
    .or(refs.map(({ year, month }) => `and(year.eq.${year},month.eq.${month})`).join(","));
  if (error) throw error;
  return data ?? [];
}

export async function leaderListDepartmentUsers() {
  const { data, error } = await supabase.rpc("leader_list_department_users");
  if (error) throw error;
  return data;
}
export async function leaderUpdateDepartmentUser(userId, patch) {
  const { error } = await supabase.rpc("leader_update_department_user", { p_user_id: userId, p_patch: patch });
  if (error) throw error;
}
export async function leaderSetDepartmentUserFlag(userId, flag, enabled) {
  const { error } = await supabase.rpc("leader_set_department_user_flag", { p_user_id: userId, p_flag: flag, p_enabled: enabled });
  if (error) throw error;
}
export async function leaderGetUserTimesheet(userId, year, month) {
  const { data, error } = await supabase.rpc("leader_get_user_timesheet", { p_user_id: userId, p_year: year, p_month: month });
  if (error) throw error;
  return data;
}

const PROFILE_SELECT =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number, branch, employment_date, weekly_hours, egais_file_reminders_enabled, hide_calculator_nav";

const PROFILE_SELECT_WITHOUT_HIDE_CALCULATOR_NAV =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number, branch, employment_date, weekly_hours, egais_file_reminders_enabled";

const PROFILE_SELECT_WITHOUT_EGAIS_REMINDERS =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number, branch, employment_date, weekly_hours, hide_calculator_nav";

const PROFILE_SELECT_WITHOUT_EGAIS_REMINDERS_AND_HIDE_CALCULATOR_NAV =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number, branch, employment_date, weekly_hours";

const PROFILE_SELECT_WITH_BRANCH =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number, branch, weekly_hours";

const PROFILE_SELECT_LEGACY =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, money_pin_hash, money_pin_salt, auto_collapse_table_panels, tab_number";

const PROFILE_SELECT_CANDIDATES = [
  [PROFILE_SELECT + ", tax_rate", {}],
  [PROFILE_SELECT, {}],
  [PROFILE_SELECT_WITHOUT_HIDE_CALCULATOR_NAV, { hide_calculator_nav: false }],
  [PROFILE_SELECT_WITHOUT_EGAIS_REMINDERS, { egais_file_reminders_enabled: false }],
  [PROFILE_SELECT_WITHOUT_EGAIS_REMINDERS_AND_HIDE_CALCULATOR_NAV, {
    egais_file_reminders_enabled: false,
    hide_calculator_nav: false,
  }],
  [PROFILE_SELECT_WITH_BRANCH, {
    employment_date: null,
    egais_file_reminders_enabled: false,
    hide_calculator_nav: false,
  }],
  [PROFILE_SELECT_LEGACY, {
    branch: null,
    employment_date: null,
    egais_file_reminders_enabled: false,
    hide_calculator_nav: false,
  }],
];

const ADMIN_PROFILE_SELECT =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, created_at, tab_number, branch, employment_date, weekly_hours";

const ADMIN_PROFILE_SELECT_WITHOUT_EMPLOYMENT =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, created_at, tab_number, branch, weekly_hours";

const ADMIN_PROFILE_SELECT_LEGACY =
  "user_id, role, oklad, gender, position, display_name, avatar_url, hide_money, created_at, tab_number";

const NOTIFICATION_SELECT =
  "id, type, title, body, url, created_at, expires_at, department_key, read_at";

const NOTIFICATION_SELECT_LEGACY =
  "id, type, title, body, url, created_at, expires_at, department_key";

const MY_PROFILE_MUTABLE_FIELDS = new Set([
  "hide_money",
  "money_pin_hash",
  "money_pin_salt",
  "auto_collapse_table_panels",
  "hide_calculator_nav",
  "egais_file_reminders_enabled",
]);

let currentUserIdPromise = null;
let myAppContextPromise = null;
let allDepartmentsPromise = null;
const departmentByKeyPromises = new Map();
const timesheetPayloadPromises = new Map();
const myTimesheetsBeforePromises = new Map();
const managedTimesheetPromises = new Map();
const managedTimesheetsBeforePromises = new Map();
const egaisTimesheetViewPromises = new Map();
const READ_CACHE_TTL_MS = 60_000;

let readCacheUserId;
function resetSessionReadCaches(userId) {
  if (readCacheUserId === userId) return;
  readCacheUserId = userId;
  currentUserIdPromise = null;
  myAppContextPromise = null;
  allDepartmentsPromise = null;
  for (const cache of [departmentByKeyPromises, timesheetPayloadPromises,
    myTimesheetsBeforePromises, managedTimesheetPromises,
    managedTimesheetsBeforePromises, egaisTimesheetViewPromises]) cache.clear();
}

// Keep token refreshes cheap, but never reuse another account's profile or read results.
supabase.auth.onAuthStateChange((_event, session) => {
  resetSessionReadCaches(session?.user?.id ?? null);
});

function memoizeRead(cache, key, loader) {
  if (cache.has(key)) return cache.get(key);

  const request = Promise.resolve()
    .then(loader)
    .catch((error) => {
      if (cache.get(key) === request) cache.delete(key);
      throw error;
    });

  cache.set(key, request);
  setTimeout(() => {
    if (cache.get(key) === request) cache.delete(key);
  }, READ_CACHE_TTL_MS);
  return request;
}

function clearManagedMonthReadCache(year, month) {
  const prefix = `${year}:${month}:`;
  for (const key of managedTimesheetPromises.keys()) {
    if (key.startsWith(prefix)) managedTimesheetPromises.delete(key);
  }
  for (const key of managedTimesheetsBeforePromises.keys()) {
    if (key.startsWith(prefix)) managedTimesheetsBeforePromises.delete(key);
  }
  egaisTimesheetViewPromises.delete(`${year}:${month}`);
}

export function clearDepartmentTimesheetMonthCache(year, month) {
  const normalized = assertValidYearMonth(year, month);
  clearManagedMonthReadCache(normalized.year, normalized.month);
}

function clearTimesheetHistoryReadCaches() {
  myTimesheetsBeforePromises.clear();
  managedTimesheetsBeforePromises.clear();
}

function invalidateMyDepartmentAccessCache() {
  myAppContextPromise = null;
}

async function invalidateMyDepartmentAccessCacheFor(userId) {
  const uid = String(userId ?? "").trim();
  if (uid && uid === await requireUserId()) invalidateMyDepartmentAccessCache();
}

function invalidateMyProfileCache() {
  myAppContextPromise = null;
}

function isNotFoundError(error) {
  return (
    error &&
    (error.code === "PGRST116" ||
      error.status === 406 ||
      /0 rows/i.test(error.message ?? ""))
  );
}

function isMissingBranchColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /branch/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

function isMissingEmploymentDateColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /employment_date/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

function isMissingEgaisFileRemindersColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /egais_file_reminders_enabled/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

function isMissingHideCalculatorNavColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /hide_calculator_nav/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

function isMissingWeeklyHoursColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /weekly_hours/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

function assertValidYearMonth(year, month) {
  const y = Number(year);
  const m = Number(month);

  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    throw new Error("Некорректный год.");
  }

  if (!Number.isInteger(m) || m < 0 || m > 11) {
    throw new Error("Некорректный месяц.");
  }

  return { year: y, month: m };
}

async function requireUserId() {
  if (!currentUserIdPromise) {
    currentUserIdPromise = (async () => {
      const session = await getSession();
      const userId = session?.user?.id;
      if (!userId) throw new Error("NO_SESSION");
      return userId;
    })().catch((error) => {
      currentUserIdPromise = null;
      throw error;
    });
  }

  return currentUserIdPromise;
}

async function loadMyProfile() {
  const userId = await requireUserId();
  let lastError = null;

  for (const [select, defaults] of PROFILE_SELECT_CANDIDATES) {
    const { data, error } = await supabase
      .from("profiles")
      .select(select)
      .eq("user_id", userId)
      .maybeSingle();

    if (!error) return data ? attachWeeklyHours({ ...defaults, ...data }, userId) : null;
    if (isNotFoundError(error)) return null;
    const schemaMismatch = isMissingBranchColumnError(error) ||
      isMissingEmploymentDateColumnError(error) ||
      isMissingEgaisFileRemindersColumnError(error) ||
      isMissingHideCalculatorNavColumnError(error) ||
      isMissingWeeklyHoursColumnError(error) || /tax_rate/i.test([error.message, error.details].join(" "));
    if (!schemaMismatch) throw error;
    lastError = error;
  }

  throw lastError;
}

async function loadMyAppContextFallback() {
  const [profile, membershipDepartmentKey, editorDepartmentKey] = await Promise.all([
    loadMyProfile(),
    loadMyDepartmentMembershipKey(),
    loadMyEditorDepartmentKey(),
  ]);
  const managedDepartment = editorDepartmentKey
    ? await getDepartmentByKey(editorDepartmentKey)
    : null;

  return {
    profile,
    membershipDepartmentKey,
    editorDepartmentKey,
    managedDepartment: managedDepartment ?? (editorDepartmentKey
      ? { key: editorDepartmentKey, name: editorDepartmentKey }
      : null),
  };
}

async function loadMyAppContext() {
  const userId = await requireUserId();
  const { data, error } = await supabase.rpc("get_my_app_context");

  if (error) {
    const details = [error.message, error.details, error.hint, error.code].filter(Boolean).join(" ");
    if (/get_my_app_context|PGRST202|schema cache|could not find/i.test(details)) {
      return loadMyAppContextFallback();
    }
    throw error;
  }

  const source = data ?? {};
  const editorDepartmentKey = source.editor_department_key ?? null;

  return {
    profile: source.profile ? await attachWeeklyHours(source.profile, userId) : null,
    membershipDepartmentKey: source.membership_department_key ?? null,
    editorDepartmentKey,
    managedDepartment: source.managed_department ?? (editorDepartmentKey
      ? { key: editorDepartmentKey, name: editorDepartmentKey }
      : null),
  };
}

function getMyAppContext({ fresh = false } = {}) {
  if (fresh) myAppContextPromise = null;

  if (!myAppContextPromise) {
    myAppContextPromise = loadMyAppContext().catch((error) => {
      myAppContextPromise = null;
      throw error;
    });
  }
  return myAppContextPromise;
}

export function getMyProfile({ fresh = false } = {}) {
  return getMyAppContext({ fresh }).then((context) => context.profile);
}

export async function updateMyOklad(oklad) {
  const userId = await requireUserId();

  const { error } = await supabase
    .from("profiles")
    .update({ oklad })
    .eq("user_id", userId);

  if (error) throw error;
  invalidateMyProfileCache();
}

export async function updateMyProfile({
  displayName,
  oklad,
  gender,
  position,
  avatarUrl,
  tabNumber,
  branch,
  employmentDate,
  weeklyHours,
  taxRate,
}) {
  const userId = await requireUserId();

  const patch = { user_id: userId };

  if (displayName !== undefined) patch.display_name = displayName;
  if (oklad !== undefined) patch.oklad = oklad;
  if (gender !== undefined) patch.gender = gender;
  if (position !== undefined) patch.position = position;
  if (avatarUrl !== undefined) patch.avatar_url = avatarUrl;
  if (tabNumber !== undefined) patch.tab_number = tabNumber;
  if (branch !== undefined) patch.branch = branch;
  if (employmentDate !== undefined) patch.employment_date = employmentDate;
  if (weeklyHours !== undefined) patch.weekly_hours = normalizeWeeklyHours(weeklyHours);
  if (taxRate !== undefined) {
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 1) throw new Error("Налог должен быть от 0 до 100%.");
    patch.tax_rate = taxRate;
  }

  const { error } = await supabase
    .from("profiles")
    .upsert(patch, { onConflict: "user_id" });

  if (error) {
    if (taxRate !== undefined && /tax_rate/i.test([error.message, error.details].join(" "))) {
      throw new Error("Для сохранения налога примените SQL 073_profile_tax_rate.sql в Supabase SQL Editor.");
    }
    if (employmentDate !== undefined && isMissingEmploymentDateColumnError(error)) {
      throw new Error("В базе пока нет поля даты трудоустройства. Запусти supabase-sql/007_profile_employment_date.sql в Supabase SQL Editor.");
    }

    if (branch !== undefined && isMissingBranchColumnError(error)) {
      throw new Error("В базе пока нет поля филиала. Запусти supabase-sql/004_profile_branch.sql в Supabase SQL Editor.");
    }

    if (weeklyHours !== undefined && isMissingWeeklyHoursColumnError(error)) {
      throw new Error("В базе пока нет поля нормы недели. Запусти supabase-sql/021_weekly_hours.sql в Supabase SQL Editor.");
    }

    throw error;
  }

  invalidateMyProfileCache();
}

export async function updateMyProfileFields(fields) {
  const userId = await requireUserId();
  const source = fields && typeof fields === "object" && !Array.isArray(fields) ? fields : {};
  const unknownFields = Object.keys(source).filter((key) => !MY_PROFILE_MUTABLE_FIELDS.has(key));
  if (unknownFields.length) {
    throw new Error(`Запрещённые поля профиля: ${unknownFields.join(", ")}`);
  }

  const patch = { user_id: userId, ...source };

  const { error } = await supabase
    .from("profiles")
    .upsert(patch, { onConflict: "user_id" });

  if (error) {
    if (
      Object.prototype.hasOwnProperty.call(patch, "hide_calculator_nav") &&
      isMissingHideCalculatorNavColumnError(error)
    ) {
      throw new Error("В базе пока нет поля скрытия калькулятора. Запусти supabase-sql/020_hide_calculator_nav.sql в Supabase SQL Editor.");
    }

    throw error;
  }

  invalidateMyProfileCache();
}

function normalizeWeeklyHours(value) {
  const n = Number(value);
  if (n === 35) return 35;
  if (n === 36) return 36;
  if (n === 40) return 40;
  return null;
}

async function fetchWeeklyHoursMap(userIds = []) {
  const ids = [...new Set(
    (Array.isArray(userIds) ? userIds : [])
      .map((id) => String(id || "").trim())
      .filter(Boolean)
  )];
  if (!ids.length) return new Map();

  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, weekly_hours")
    .in("user_id", ids);

  if (error) {
    if (isMissingWeeklyHoursColumnError(error)) return new Map();
    throw error;
  }

  return new Map((data ?? []).map((row) => [row.user_id, normalizeWeeklyHours(row.weekly_hours)]));
}

async function attachWeeklyHours(profile, userId) {
  if (!profile) return profile;
  if (Object.prototype.hasOwnProperty.call(profile, "weekly_hours")) {
    return { ...profile, weekly_hours: normalizeWeeklyHours(profile.weekly_hours) };
  }
  const weeklyMap = await fetchWeeklyHoursMap([userId ?? profile.user_id]);
  return { ...profile, weekly_hours: weeklyMap.get(userId ?? profile.user_id) ?? null };
}

export async function updateMyMoneyPin({
  hideMoney = true,
  moneyPinHash,
  moneyPinSalt,
}) {
  const userId = await requireUserId();

  const patch = {
    user_id: userId,
    hide_money: Boolean(hideMoney),
    money_pin_hash: moneyPinHash ?? null,
    money_pin_salt: moneyPinSalt ?? null,
  };

  const { error } = await supabase
    .from("profiles")
    .upsert(patch, { onConflict: "user_id" });

  if (error) throw error;
  invalidateMyProfileCache();
}

async function loadTimesheetPayload(userId, normalized) {
  const cacheKey = `${userId}:${normalized.year}:${normalized.month}`;
  return memoizeRead(timesheetPayloadPromises, cacheKey, async () => {
    const { data, error } = await supabase
      .from("timesheets")
      .select("payload")
      .eq("user_id", userId)
      .eq("year", normalized.year)
      .eq("month", normalized.month)
      .maybeSingle();

    if (error) {
      if (isNotFoundError(error)) return null;
      throw error;
    }

    const payload = data?.payload ?? null;
    const profile = await getMyProfile();
    if (!profile?.has_salary_periods) return payload;
    const { data: periods, error: periodsError } = await supabase.rpc('get_my_timesheet_pay_periods', {
      p_year: normalized.year, p_month: normalized.month,
    });
    if (periodsError) throw periodsError;
    return periods?.length ? { ...payload, year: normalized.year, month: normalized.month, payPeriods: periods } : payload;
  });
}

export async function loadTimesheet(year, month) {
  const userId = await requireUserId();
  const normalized = assertValidYearMonth(year, month);
  return loadTimesheetPayload(userId, normalized);
}

export async function saveTimesheet(year, month, payload, basePayload) {
  const userId = await requireUserId();
  const normalized = assertValidYearMonth(year, month);
  if (basePayload === undefined) throw new Error('Сначала загрузите табель перед сохранением.');
  const saved = await savePersonalTimesheetSafely(userId, normalized, payload, basePayload);
  timesheetPayloadPromises.delete(`${userId}:${normalized.year}:${normalized.month}`);
  clearManagedMonthReadCache(normalized.year, normalized.month);
  clearTimesheetHistoryReadCaches();
  return saved;
}

async function savePersonalTimesheetSafely(userId, normalized, payload, basePayload, actualOnly = false) {
  for (let attempt=0;attempt<4;attempt++) {
    const {data:row,error:readError}=await supabase.from('timesheets').select('payload, updated_at')
      .eq('user_id',userId).eq('year',normalized.year).eq('month',normalized.month).maybeSingle();
    if(readError)throw readError;
    if(basePayload!==null&&!row)throw new TimesheetConflictError([{field:'табель удалён'}]);
    const result=mergeTimesheet(basePayload,payload,row?.payload,{actualOnly});
    if(result.conflicts.length)throw new TimesheetConflictError(result.conflicts);
    if(await requireUserId()!==userId)throw new Error('NO_SESSION');
    const {data,error}=await supabase.rpc(actualOnly?'save_my_timesheet_actual_v2':'save_my_timesheet_v2',{
      p_year:normalized.year,p_month:normalized.month,p_payload:result.payload,p_expected_payload:row?.payload??null,
    });
    if(error?.message?.includes('TIMESHEET_CONFLICT'))continue;
    if(error)throw error;
    if(!data?.payload||typeof data.payload!=='object')throw new Error('Не получено подтверждение сохранения табеля. Обновите страницу перед повторной попыткой.');
    return {...data,merged:result.merged};
  }
  throw new TimesheetConflictError([{field:'табель продолжает изменяться; повторите сохранение'}]);
}

export async function listMyTimesheets(limit = 24) {
  const userId = await requireUserId();

  const { data, error } = await supabase
    .from("timesheets")
    .select("year, month, updated_at")
    .eq("user_id", userId)
    .order("year", { ascending: false })
    .order("month", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return data ?? [];
}

export async function listMyTimesheetsByYear(year, options = {}) {
  const userId = await requireUserId();
  const y = Number(year);

  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    throw new Error("Некорректный год.");
  }

  const withPayload = Boolean(options.withPayload);
  const select = withPayload
    ? "year, month, payload, updated_at"
    : "year, month, updated_at";

  const { data, error } = await supabase
    .from("timesheets")
    .select(select)
    .eq("user_id", userId)
    .eq("year", y)
    .order("month", { ascending: true });

  if (error) throw error;
  return data ?? [];
}

export async function listMyTimesheetsBefore(year, month, options = {}) {
  const userId = await requireUserId();
  const normalized = assertValidYearMonth(year, month);
  const withPayload = Boolean(options.withPayload);
  const select = withPayload
    ? "year, month, payload, updated_at"
    : "year, month, updated_at";
  const cacheKey = `${userId}:${normalized.year}:${normalized.month}:${withPayload ? "payload" : "meta"}`;

  return memoizeRead(myTimesheetsBeforePromises, cacheKey, async () => {
    const { data, error } = await supabase
      .from("timesheets")
      .select(select)
      .eq("user_id", userId)
      .or(`year.lt.${normalized.year},and(year.eq.${normalized.year},month.lt.${normalized.month})`)
      .order("year", { ascending: false })
      .order("month", { ascending: false })
      .limit(240);

    if (error) throw error;
    return data ?? [];
  });
}

export async function deleteMyTimesheet(year, month) {
  const userId = await requireUserId();
  const normalized = assertValidYearMonth(year, month);

  const { error } = await supabase
    .from("timesheets")
    .delete()
    .eq("user_id", userId)
    .eq("year", normalized.year)
    .eq("month", normalized.month);

  if (error) throw error;
  timesheetPayloadPromises.delete(`${userId}:${normalized.year}:${normalized.month}`);
  clearManagedMonthReadCache(normalized.year, normalized.month);
  clearTimesheetHistoryReadCaches();
}

export async function getTimesheetMeta(year, month) {
  const userId = await requireUserId();
  const normalized = assertValidYearMonth(year, month);

  const { data, error } = await supabase
    .from("timesheets")
    .select("year, month, updated_at")
    .eq("user_id", userId)
    .eq("year", normalized.year)
    .eq("month", normalized.month)
    .maybeSingle();

  if (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }

  return data ?? null;
}

async function loadMyEditorDepartmentKey() {
  const userId = await requireUserId();
  const { data: editorRow, error: editorError } = await supabase
    .from("department_editors")
    .select("department_key")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (editorError) {
    if (isNotFoundError(editorError)) return null;
    throw editorError;
  }

  return editorRow?.department_key ?? null;
}

function getMyEditorDepartmentKey() {
  return getMyAppContext().then((context) => context.editorDepartmentKey);
}

export async function reportMyShiftUnavailable(year, month, day) {
  const normalized = assertValidYearMonth(year, month);
  const normalizedDay = Number(day);
  if (!Number.isInteger(normalizedDay) || normalizedDay < 1 || normalizedDay > 31) {
    throw new Error("Некорректная дата смены.");
  }

  const { data, error } = await supabase.rpc("report_my_shift_unavailable", {
    p_year: normalized.year,
    p_month: normalized.month,
    p_day: normalizedDay,
  });

  if (error) throw error;
  return data ?? null;
}

export async function findMyShiftReplacementCandidates(year, month, day) {
  const normalized = assertValidYearMonth(year, month);
  const normalizedDay = Number(day);
  if (!Number.isInteger(normalizedDay) || normalizedDay < 1 || normalizedDay > 31) {
    throw new Error("Некорректная дата смены.");
  }

  const { data, error } = await supabase.rpc("find_my_shift_replacement_candidates", {
    p_year: normalized.year,
    p_month: normalized.month,
    p_day: normalizedDay,
  });

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export function getMyManagedDepartment({ fresh = false } = {}) {
  return getMyAppContext({ fresh }).then((context) => context.managedDepartment);
}

export async function getDepartmentByKey(departmentKey) {
  const key = String(departmentKey ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");

  if (allDepartmentsPromise) {
    const departments = await allDepartmentsPromise;
    return departments.find((department) => department.key === key) ?? null;
  }

  if (!departmentByKeyPromises.has(key)) {
    const request = (async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("key, name")
        .eq("key", key)
        .maybeSingle();

      if (error) {
        if (isNotFoundError(error)) return null;
        throw error;
      }

      return data ?? null;
    })().catch((error) => {
      departmentByKeyPromises.delete(key);
      throw error;
    });
    departmentByKeyPromises.set(key, request);
  }

  return departmentByKeyPromises.get(key);
}

export function listAllDepartments({ fresh = false } = {}) {
  if (fresh) {
    allDepartmentsPromise = null;
    departmentByKeyPromises.clear();
  }

  if (!allDepartmentsPromise) {
    allDepartmentsPromise = (async () => {
      const { data, error } = await supabase
        .from("departments")
        .select("key, name, created_at")
        .order("name", { ascending: true });

      if (error) throw error;
      return data ?? [];
    })().catch((error) => {
      allDepartmentsPromise = null;
      throw error;
    });
  }

  return allDepartmentsPromise;
}


export async function listManagedDepartmentMembers(departmentKey) {
  const key = String(departmentKey ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");

  const secured = await supabase.rpc("list_managed_department_members", { p_department_key: key });
  if (!secured.error) {
    return (secured.data ?? [])
      .map((row) => ({ ...row, weekly_hours: normalizeWeeklyHours(row.weekly_hours) }));
  }
  const securedError = [secured.error.code, secured.error.message, secured.error.details].filter(Boolean).join(" ");
  // Compatibility before 066 is deployed; never fall back after an access denial.
  if (!/PGRST202|42883/.test(securedError)) throw secured.error;

  let { data: memberRows, error: membersError } = await supabase
    .from("department_members")
    .select("user_id, sort_order, created_at")
    .eq("department_key", key)
    .order("sort_order", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });

  if (membersError && isMissingDepartmentMemberOrderColumnError(membersError)) {
    const fallback = await supabase
      .from("department_members")
      .select("user_id, created_at")
      .eq("department_key", key)
      .order("created_at", { ascending: true });

    memberRows = fallback.data;
    membersError = fallback.error;
  }

  if (membersError) throw membersError;

  const userIds = (memberRows ?? [])
    .map((row) => String(row.user_id || "").trim())
    .filter(Boolean);

  if (!userIds.length) return [];

  let { data: profiles, error: profilesError } = await supabase
    .from("profiles")
    .select(ADMIN_PROFILE_SELECT)
    .in("user_id", userIds);

  if (
    profilesError &&
    (isMissingEmploymentDateColumnError(profilesError) || isMissingBranchColumnError(profilesError))
  ) {
    const fallback = await supabase
      .from("profiles")
      .select(ADMIN_PROFILE_SELECT_WITHOUT_EMPLOYMENT)
      .in("user_id", userIds);

    profiles = fallback.data;
    profilesError = fallback.error;
  }

  if (profilesError && isMissingBranchColumnError(profilesError)) {
    const fallback = await supabase
      .from("profiles")
      .select(ADMIN_PROFILE_SELECT_LEGACY)
      .in("user_id", userIds);

    profiles = fallback.data;
    profilesError = fallback.error;
  }

  if (profilesError) throw profilesError;

  const profileMap = new Map((profiles ?? []).map((row) => [row.user_id, row]));

 return userIds.map((userId) => {
    const profile = profileMap.get(userId) ?? null;
    return {
      user_id: userId,
      display_name:
        profile?.display_name ||
        profile?.position ||
        `Сотрудник ${userId.slice(0, 8)}`,
      role: profile?.role ?? "user",
      oklad: profile?.oklad ?? null,
      gender: profile?.gender ?? null,
      weekly_hours: normalizeWeeklyHours(profile?.weekly_hours),
      branch: profile?.branch ?? null,
      position: profile?.position ?? "",
      tab_number: profile?.tab_number ?? "",
      employment_date: profile?.employment_date ?? null,
      avatar_url: profile?.avatar_url ?? null,
      hide_money: profile?.hide_money ?? false,
      created_at: profile?.created_at ?? null,
      sort_order: memberRows?.find((row) => row.user_id === userId)?.sort_order ?? null,
    };
  });
}

export async function listEgaisDepartmentTimesheetView(year, month) {
  const normalized = assertValidYearMonth(year, month);
  const cacheKey = `${normalized.year}:${normalized.month}`;

  return memoizeRead(egaisTimesheetViewPromises, cacheKey, async () => {
    const { data, error } = await supabase.rpc("list_egais_department_timesheet_view", {
      p_year: normalized.year,
      p_month: normalized.month,
    });

    if (error) throw error;
    return data ?? [];
  });
}

function isMissingDepartmentMemberOrderColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /sort_order/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

export async function setDepartmentMemberOrder(departmentKey, userIds) {
  const key = String(departmentKey ?? "").trim();
  const ids = (Array.isArray(userIds) ? userIds : [])
    .map((id) => String(id ?? "").trim())
    .filter(Boolean);

  if (!key) throw new Error("Не указан отдел.");
  if (!ids.length) throw new Error("Не указан порядок сотрудников.");

  const { error } = await supabase.rpc("set_department_member_order", {
    p_department_key: key,
    p_user_ids: ids,
  });

  if (error) throw error;
}

export async function saveMyTimesheetActual(year, month, actual, status = "draft", basePayload) {
  const normalized = assertValidYearMonth(year, month);
  const userId = await requireUserId();

  if (basePayload === undefined) throw new Error('Сначала загрузите табель перед сохранением факта.');
  const payload={...basePayload,...normalized,paySummary:{...basePayload?.paySummary,actual:actual??{},status:String(status||'draft')}};
  const saved=await savePersonalTimesheetSafely(userId,normalized,payload,basePayload,true);
  timesheetPayloadPromises.delete(`${userId}:${normalized.year}:${normalized.month}`);
  clearManagedMonthReadCache(normalized.year, normalized.month);
  clearTimesheetHistoryReadCaches();
  return saved;
}

export async function managedLoadTimesheets(userIds, year, month) {
  const ids = [...new Set(
    (Array.isArray(userIds) ? userIds : [])
      .map((id) => String(id ?? "").trim())
      .filter(Boolean)
  )];
  if (!ids.length) return [];

  const normalized = assertValidYearMonth(year, month);
  ids.sort();
  const cacheKey = `${normalized.year}:${normalized.month}:${ids.join(",")}`;

  return memoizeRead(managedTimesheetPromises, cacheKey, async () => {
    const { data, error } = await supabase
      .from("timesheets")
      .select("user_id, payload, updated_at")
      .in("user_id", ids)
      .eq("year", normalized.year)
      .eq("month", normalized.month);

    if (error) throw error;
    return data ?? [];
  });
}

export async function managedListTimesheetsBefore(userIds, year, month) {
  const ids = [...new Set(
    (Array.isArray(userIds) ? userIds : [])
      .map((id) => String(id ?? "").trim())
      .filter(Boolean)
  )];

  if (!ids.length) return [];

  const normalized = assertValidYearMonth(year, month);
  ids.sort();
  const cacheKey = `${normalized.year}:${normalized.month}:${ids.join(",")}`;

  return memoizeRead(managedTimesheetsBeforePromises, cacheKey, async () => {
    const { data, error } = await supabase
      .from("timesheets")
      .select("user_id, year, month, payload")
      .in("user_id", ids)
      .or(`year.lt.${normalized.year},and(year.eq.${normalized.year},month.lt.${normalized.month})`)
      .order("year", { ascending: false })
      .order("month", { ascending: false })
      .limit(5000);

    if (error) throw error;
    return data ?? [];
  });
}

export async function managedSaveManyTimesheets(departmentKey, items) {
  const actor = await requireUserId();
  const key = String(departmentKey ?? "").trim();
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return;
  if (!key) throw new Error("Не указан отдел.");

  const normalizedRows = rows.map((item) => {
    const normalized = assertValidYearMonth(item?.year, item?.month);

    return {
      user_id: item?.user_id,
      year: normalized.year,
      month: normalized.month,
      payload: item?.payload ?? null,
      expected_updated_at: item?.expected_updated_at ?? null,
      base_payload: item?.base_payload,
    };
  });

  if(normalizedRows.some(row=>row.base_payload===undefined))throw new Error('Сначала загрузите табели перед сохранением.');
  if(normalizedRows.some(row=>row.year!==normalizedRows[0].year||row.month!==normalizedRows[0].month))throw new Error('MIXED_TIMESHEET_PERIODS');
  let savedVersions=null;
  for(let attempt=0;attempt<4;attempt++){
    const {data:latest,error:readError}=await supabase.from('timesheets').select('user_id, year, month, payload, updated_at')
      .in('user_id',normalizedRows.map(r=>r.user_id)).eq('year',normalizedRows[0].year).eq('month',normalizedRows[0].month);
    if(readError)throw readError;
    const byId=new Map((latest??[]).map(row=>[String(row.user_id),row])),conflicts=[];
    const mergedRows=normalizedRows.map(row=>{
      const current=byId.get(String(row.user_id));
      if(row.base_payload!==null&&!current)conflicts.push({name:row.user_id,field:'табель удалён'});
      const result=mergeTimesheet(row.base_payload,row.payload,current?.payload,{department:true,name:rows.find(r=>r.user_id===row.user_id)?.name??''});
      conflicts.push(...result.conflicts);
      return {user_id:row.user_id,year:row.year,month:row.month,payload:result.payload,expected_updated_at:current?.updated_at??null,expected_payload:current?.payload??null};
    });
    if(conflicts.length)throw new TimesheetConflictError(conflicts);
    if(await requireUserId()!==actor)throw new Error('NO_SESSION');
    const {data,error}=await supabase.rpc('managed_save_department_timesheets_v2',{p_department_key:key,p_items:mergedRows});
    if(error?.message?.includes('TIMESHEET_CONFLICT'))continue;
    if(error)throw error;
    if(!Array.isArray(data?.versions)||data.versions.length!==mergedRows.length)throw new Error('Не получено подтверждение сохранения всех табелей. Обновите страницу перед повторной попыткой.');
    savedVersions=data.versions.map(version=>({...version,payload:version.payload??mergedRows.find(row=>String(row.user_id)===String(version.user_id))?.payload}));
    break;
  }
  if(!savedVersions)throw new TimesheetConflictError([{field:'табели продолжают изменяться; повторите сохранение'}]);
  for (const row of normalizedRows) {
    clearManagedMonthReadCache(row.year, row.month);
    timesheetPayloadPromises.delete(`${row.user_id}:${row.year}:${row.month}`);
  }
  clearTimesheetHistoryReadCaches();
  return savedVersions;
}

export async function ownerListDepartmentTimesheetAudit({
  departmentKey,
  year,
  month,
  limit = 50,
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const normalized = assertValidYearMonth(year, month);
  if (!key) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.rpc("owner_list_department_timesheet_audit", {
    p_department_key: key,
    p_year: normalized.year,
    p_month: normalized.month,
    p_limit: Math.min(Math.max(Number(limit) || 50, 1), 200),
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerSearchDepartmentTimesheetAudit({
  departmentKey,
  year,
  month,
  query,
  limit = 200,
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const searchQuery = String(query ?? "").trim();
  const normalized = assertValidYearMonth(year, month);
  if (!key) throw new Error("Не указан отдел.");
  if (!searchQuery) return ownerListDepartmentTimesheetAudit({ departmentKey: key, year, month, limit });

  const { data, error } = await supabase.rpc("owner_search_department_timesheet_audit", {
    p_department_key: key,
    p_year: normalized.year,
    p_month: normalized.month,
    p_query: searchQuery,
    p_limit: Math.min(Math.max(Number(limit) || 200, 1), 200),
  });

  if (error) throw error;
  return data ?? [];
}

function isMissingNotificationReadAtColumnError(error) {
  const text = [
    error?.message,
    error?.details,
    error?.hint,
    error?.code,
  ].filter(Boolean).join(" ");

  return (
    /read_at/i.test(text) &&
    /(column|schema cache|does not exist|could not find|42703|PGRST204)/i.test(text)
  );
}

export async function notifyDepartmentTimesheetSaved({ departmentKey, year, month } = {}) {
  const key = String(departmentKey ?? "").trim();
  const normalized = assertValidYearMonth(year, month);

  if (!key) throw new Error("Не указан отдел.");

  const { error } = await supabase.rpc("notify_department_timesheet_saved", {
    p_department_key: key,
    p_year: normalized.year,
    p_month: normalized.month,
  });

  if (error) throw error;
}

export async function notifyPersonalTimesheetChanges({
  departmentKey,
  year,
  month,
  changes = [],
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const normalized = assertValidYearMonth(year, month);
  const normalizedChanges = (Array.isArray(changes) ? changes : [])
    .map((item) => ({
      user_id: String(item?.userId ?? "").trim(),
      summary: String(item?.summary ?? "").trim().slice(0, 900),
    }))
    .filter((item) => item.user_id);

  if (!key) throw new Error("Не указан отдел.");
  if (!normalizedChanges.length) return 0;

  const { data, error } = await supabase.rpc("notify_personal_timesheet_changes", {
    p_department_key: key,
    p_year: normalized.year,
    p_month: normalized.month,
    p_changes: normalizedChanges,
  });

  if (error) throw error;
  return Number(data) || 0;
}

export async function sendPushNotifications({
  departmentKey,
  type = "department_timesheet_saved",
  allUsers = false,
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const typeWithoutDepartment = type === "push_test" || type === "project_idea_submitted";
  if (!key && !allUsers && !typeWithoutDepartment) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.functions.invoke("send-push-notifications", {
    body: {
      departmentKey: key || null,
      type,
      allUsers: Boolean(allUsers),
    },
  });

  if (error) throw error;
  return data ?? null;
}

export async function ownerBroadcastProductUpdate() {
  const { data, error } = await supabase.rpc("owner_broadcast_product_update");
  if (error) throw error;
  return Number(data) || 0;
}

export async function removeManagedDepartmentMember(departmentKey, userId) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("remove_managed_department_member", {
    p_department_key: key,
    p_user_id: uid,
  });
  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function sendDepartmentAnnouncement({
  departmentKey = null,
  title,
  body,
} = {}) {
  await requireUserId();

  const key = String(departmentKey ?? "").trim();
  const normalizedTitle = String(title ?? "").trim();
  const normalizedBody = String(body ?? "").trim();

  if (!normalizedTitle) throw new Error("Укажите заголовок объявления.");
  if (!normalizedBody) throw new Error("Напишите текст объявления.");

  const { data, error } = await supabase.rpc("send_department_announcement", {
    p_department_key: key || null,
    p_title: normalizedTitle,
    p_body: normalizedBody,
  });

  if (error) throw error;
  return data ?? { recipient_count: 0, is_global: !key };
}

export async function listMyNotifications() {
  await requireUserId();

  let { data, error } = await supabase
    .from("user_notifications")
    .select(NOTIFICATION_SELECT)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(20);

  if (error && isMissingNotificationReadAtColumnError(error)) {
    const fallback = await supabase
      .from("user_notifications")
      .select(NOTIFICATION_SELECT_LEGACY)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(20);

    data = fallback.data?.map((item) => ({ ...item, read_at: null }));
    error = fallback.error;
  }

  if (error) throw error;
  return data ?? [];
}

export async function markMyNotificationsRead(notificationIds = []) {
  await requireUserId();

  const ids = [...new Set(
    (Array.isArray(notificationIds) ? notificationIds : [])
      .map((id) => Number(id))
      .filter((id) => Number.isFinite(id))
  )];

  if (!ids.length) return;

  const { error } = await supabase.rpc("mark_my_notifications_read", {
    p_notification_ids: ids,
  });

  if (error) throw error;
}

export async function deleteMyNotification(notificationId) {
  await requireUserId();

  const id = Number(notificationId);
  if (!Number.isFinite(id)) throw new Error("Некорректное уведомление.");

  const { error } = await supabase
    .from("user_notifications")
    .delete()
    .eq("id", id);

  if (error) throw error;
}

export async function deleteAllMyNotifications() {
  const userId = await requireUserId();

  const { error } = await supabase
    .from("user_notifications")
    .delete()
    .eq("user_id", userId);

  if (error) throw error;
}

export async function upsertMyPushSubscription({
  endpoint,
  p256dh,
  auth,
  userAgent = "",
  platform = "",
} = {}) {
  await requireUserId();

  const { data, error } = await supabase.rpc("upsert_my_push_subscription", {
    p_endpoint: String(endpoint ?? "").trim(),
    p_p256dh: String(p256dh ?? "").trim(),
    p_auth: String(auth ?? "").trim(),
    p_user_agent: String(userAgent ?? "").trim(),
    p_platform: String(platform ?? "").trim(),
  });

  if (error) throw error;
  return data ?? null;
}

export async function disableMyPushSubscription(endpoint) {
  await requireUserId();

  const { error } = await supabase.rpc("disable_my_push_subscription", {
    p_endpoint: String(endpoint ?? "").trim(),
  });

  if (error) throw error;
}

export function getMyDepartmentMembershipKey({ fresh = false } = {}) {
  return getMyAppContext({ fresh }).then((context) => context.membershipDepartmentKey);
}

async function loadMyDepartmentMembershipKey() {
  const userId = await requireUserId();

  const { data: memberRow, error: memberError } = await supabase
    .from("department_members")
    .select("department_key")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();

  if (memberError && !isNotFoundError(memberError)) throw memberError;
  return memberRow?.department_key ?? null;
}

export async function getMyDepartmentKey() {
  const memberDepartmentKey = await getMyDepartmentMembershipKey();
  if (memberDepartmentKey) return memberDepartmentKey;
  return getMyEditorDepartmentKey();
}

export async function getMyShiftChecklistState() {
  await requireUserId();

  const { data, error } = await supabase.rpc("get_my_shift_checklist_state");
  if (error) throw error;
  return data ?? { active: null, latest_completed: null };
}

export async function getMyShiftChecklistHistory() {
  await requireUserId();

  const { data, error } = await supabase.rpc("get_my_shift_checklist_history");
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function getMyShiftHandovers() {
  await requireUserId();
  const { data, error } = await supabase.rpc("get_my_shift_handovers");
  if (error) throw error;
  return data ?? { can_send: false, incoming: [] };
}

export async function getMyOutgoingShiftHandovers() {
  await requireUserId();
  const { data, error } = await supabase.rpc('get_my_outgoing_shift_handovers');
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function sendMyShiftHandover({ requestId, tasks, note }) {
  await requireUserId();
  const { data, error } = await supabase.rpc("send_my_shift_handover", {
    p_request_id: requestId, p_tasks: tasks, p_note: note,
  });
  if (error) throw error;
  return data;
}

export async function acceptMyShiftHandover(receiptId) {
  await requireUserId();
  const { data, error } = await supabase.rpc("accept_my_shift_handover", { p_receipt_id: receiptId });
  if (error) throw error;
  return data;
}

export async function listDepartmentActiveChecklists() {
  await requireUserId();
  const { data, error } = await supabase.rpc("list_department_active_checklists");
  if (error) throw error;
  return data ?? [];
}

export async function startMyShiftChecklist({ items, remindersEnabled = true } = {}) {
  await requireUserId();

  const { data, error } = await supabase.rpc("start_my_shift_checklist", {
    p_items: Array.isArray(items) ? items : [],
    p_reminders_enabled: remindersEnabled === true,
  });

  if (error) throw error;
  return data ?? null;
}

export async function updateMyShiftChecklist(checklistId, { items, remindersEnabled } = {}) {
  await requireUserId();
  const id = Number(checklistId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Некорректный чек-лист.");

  const { data, error } = await supabase.rpc("update_my_shift_checklist", {
    p_checklist_id: id,
    p_items: Array.isArray(items) ? items : [],
    p_reminders_enabled: remindersEnabled === true,
  });

  if (error) throw error;
  return data ?? null;
}

export async function finishMyShiftChecklist(checklistId) {
  await requireUserId();
  const id = Number(checklistId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Некорректный чек-лист.");

  const { data, error } = await supabase.rpc("finish_my_shift_checklist", {
    p_checklist_id: id,
  });

  if (error) throw error;
  return data ?? null;
}

export async function submitProjectIdea(ideaText) {
  await requireUserId();
  const text = String(ideaText ?? "").trim();
  const { data, error } = await supabase.rpc("submit_project_idea", {
    p_idea_text: text,
  });
  if (error) throw error;
  return Number(data) || null;
}

export async function ownerListProjectIdeas(status = null) {
  await requireUserId();
  const normalizedStatus = ["new", "reviewed", "archived"].includes(status) ? status : null;
  const args = { p_status: normalizedStatus };
  let { data, error } = await supabase.rpc("owner_list_project_ideas_with_positions", args);
  if (error?.code === "PGRST202") {
    ({ data, error } = await supabase.rpc("owner_list_project_ideas", args));
  }
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function listMyProjectIdeas(beforeId = null) {
  await requireUserId();
  const { data, error } = await supabase.rpc('get_my_project_ideas', { p_before_id: beforeId, p_limit: 30 });
  if (error) throw error;
  return data ?? [];
}

export async function getMyProjectIdea(ideaId) {
  await requireUserId();
  const { data, error } = await supabase.rpc('get_my_project_idea', { p_idea_id: ideaId });
  if (error) throw error;
  return data;
}

export async function ownerReplyProjectIdea(ideaId, text, requestId) {
  await requireUserId();
  const { data, error } = await supabase.rpc('owner_reply_project_idea', {
    p_idea_id: ideaId, p_reply_text: String(text ?? '').trim(), p_request_id: requestId,
  });
  if (error) throw error;
  return data;
}

export async function getProfilePositionOptions(userId = null) {
  await requireUserId();
  const { data, error } = await supabase.rpc("get_profile_position_options", { p_user_id: userId });
  if (error) throw error;
  return data;
}

export async function submitDepartmentPositionProposal(departmentKey, positionName) {
  await requireUserId();
  const { error } = await supabase.rpc("submit_department_position_proposal", {
    p_department_key: departmentKey,
    p_position_name: positionName,
  });
  if (error) throw error;
}

export async function ownerApproveDepartmentPosition(ideaId) {
  await requireUserId();
  const { error } = await supabase.rpc("owner_approve_department_position", { p_idea_id: ideaId });
  if (error) throw error;
}

export async function ownerSetProjectIdeaStatus(ideaId, status) {
  await requireUserId();
  const id = Number(ideaId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Некорректная идея.");
  if (!["new", "reviewed", "archived"].includes(status)) throw new Error("Некорректный статус идеи.");

  const { error } = await supabase.rpc("owner_set_project_idea_status", {
    p_idea_id: id,
    p_status: status,
  });
  if (error) throw error;
}

export async function ownerDeleteProjectIdea(ideaId) {
  await requireUserId();
  const id = Number(ideaId);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Некорректная идея.");

  const { error } = await supabase.rpc("owner_delete_project_idea", {
    p_idea_id: id,
  });
  if (error) throw error;
}

export async function listDepartmentShiftOverview({
  departmentKey = null,
  startDate = null,
  days = 2,
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const date = String(startDate ?? "").trim();
  const normalizedDays = Number(days);

  const args = {
    p_department_key: key || null,
    p_start_date: date || null,
    p_days: Number.isInteger(normalizedDays) ? normalizedDays : 2,
  };
  let { data, error } = await supabase.rpc("list_department_shift_overview_v2", args);
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    ({ data, error } = await supabase.rpc('list_department_shift_overview', args));
  }

  if (error) throw error;
  return data ?? [];
}

export async function listEnterpriseLiveMap() {
  const { data, error } = await supabase.rpc("list_enterprise_live_map");
  if (error) throw error;
  return data ?? [];
}

export async function listEnterpriseLiveWorkers(building) {
  const key = String(building ?? "").trim();
  if (!key) return [];
  const { data, error } = await supabase.rpc("list_enterprise_live_workers", {
    p_building: key,
  });
  if (error) throw error;
  return data ?? [];
}

export async function getMyVacationBalance() {
  await requireUserId();
  const { data, error } = await supabase.rpc("get_my_vacation_balance");
  if (error) throw error;
  return data ?? null;
}

export async function saveMyVacationBalance(balanceDays, annualDays = 28) {
  const { data, error } = await supabase.rpc("save_my_vacation_balance", {
    p_balance_days:Number(balanceDays),
    p_annual_days:Number(annualDays),
  });
  if (error) throw error;
  return data ?? null;
}

export async function listDepartmentVacationOverlaps(startDate, endDate) {
  const { data, error } = await supabase.rpc("list_department_vacation_overlaps", {
    p_start:String(startDate || ""),
    p_end:String(endDate || ""),
  });
  if (error) throw error;
  return data ?? [];
}

export async function listDepartmentVacationCalendar(year) {
  const { data, error } = await supabase.rpc("list_department_vacation_calendar", {
    p_year:Number(year),
  });
  if (error) throw error;
  return data ?? [];
}

export async function upsertMyPresence(pageName = "") {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  const page = String(pageName ?? "").trim().slice(0, 80) || null;

  const { error } = await supabase
    .from("user_presence")
    .upsert(
      {
        user_id: userId,
        last_seen: now,
        page,
        updated_at: now,
      },
      { onConflict: "user_id" }
    );

  if (error) throw error;
}

export async function ownerListUsers() {
  const newest = await supabase.rpc("owner_list_users_v3");

  if (!newest.error) return newest.data ?? [];

  const newestErrorText = [
    newest.error?.message,
    newest.error?.details,
    newest.error?.hint,
    newest.error?.code,
  ].filter(Boolean).join(" ");

  if (!/owner_list_users_v3|PGRST202|schema cache|could not find/i.test(newestErrorText)) {
    throw newest.error;
  }

  const modern = await supabase.rpc("owner_list_users_v2");

  if (!modern.error) return modern.data ?? [];

  const modernErrorText = [
    modern.error?.message,
    modern.error?.details,
    modern.error?.hint,
    modern.error?.code,
  ].filter(Boolean).join(" ");

  if (!/owner_list_users_v2|PGRST202|schema cache|could not find/i.test(modernErrorText)) {
    throw modern.error;
  }

  const { data, error } = await supabase.rpc("owner_list_users");

  if (error) throw error;
  return data ?? [];
}

export async function ownerUpdateUserProfile({
  userId,
  displayName = null,
  position = null,
  gender = null,
  tabNumber = null,
  branch = null,
  employmentDate = null,
  weeklyHours = null,
  oklad = null,
} = {}) {
  const uid = String(userId ?? "").trim();
  if (!uid) throw new Error("Не указан пользователь.");

  const weekly = normalizeWeeklyHours(weeklyHours);
  const next = await supabase.rpc("owner_update_user_profile_v2", {
    p_user_id: uid,
    p_display_name: displayName || null,
    p_position: position || null,
    p_gender: gender || null,
    p_tab_number: tabNumber || null,
    p_branch: branch || null,
    p_employment_date: employmentDate || null,
    p_weekly_hours: weekly,
    p_oklad: oklad === "" || oklad == null ? null : Number(oklad),
  });

  if (!next.error) return;

  const nextErrorText = [
    next.error?.message,
    next.error?.details,
    next.error?.hint,
    next.error?.code,
  ].filter(Boolean).join(" ");

  if (!/owner_update_user_profile_v2|PGRST202|schema cache|could not find/i.test(nextErrorText)) {
    throw next.error;
  }

  if (weekly === 35 || weekly === 36) {
    throw new Error("В базе пока нет поля нормы недели. Запусти supabase-sql/021_weekly_hours.sql в Supabase SQL Editor.");
  }

  const { error } = await supabase.rpc("owner_update_user_profile", {
    p_user_id: uid,
    p_display_name: displayName || null,
    p_position: position || null,
    p_gender: gender || null,
    p_tab_number: tabNumber || null,
    p_branch: branch || null,
    p_employment_date: employmentDate || null,
    p_oklad: oklad === "" || oklad == null ? null : Number(oklad),
  });

  if (error) throw error;
}

export async function ownerListUserTimesheets(userId, limit = 36) {
  const uid = String(userId ?? "").trim();
  if (!uid) throw new Error("Не указан пользователь.");

  const { data, error } = await supabase.rpc("owner_list_user_timesheets", {
    p_user_id: uid,
    p_limit: Math.min(120, Math.max(1, Number(limit) || 36)),
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerListUserAudit(userId = null, limit = 100) {
  const uid = String(userId ?? "").trim();
  const { data, error } = await supabase.rpc("owner_list_user_audit", {
    p_user_id: uid || null,
    p_limit: Math.min(500, Math.max(1, Number(limit) || 100)),
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerRunAccountAction({
  action,
  userId,
  redirectTo = "",
} = {}) {
  const normalizedAction = String(action ?? "").trim();
  const uid = String(userId ?? "").trim();
  if (!normalizedAction) throw new Error("Не указано действие.");
  if (!uid) throw new Error("Не указан пользователь.");

  const { data, error } = await supabase.functions.invoke("owner-account-admin", {
    body: {
      action: normalizedAction,
      userId: uid,
      redirectTo: String(redirectTo ?? "").trim(),
    },
  });

  if (error) {
    let serverMessage = "";
    try {
      const response = typeof error?.context?.clone === "function"
        ? error.context.clone()
        : error?.context;
      const payload = await response?.json?.();
      serverMessage = String(payload?.error || "").trim();
    } catch {
      serverMessage = "";
    }
    throw new Error(serverMessage || error.message || "Не удалось выполнить действие с аккаунтом.");
  }

  if (data?.error) throw new Error(String(data.error));
  return data ? attachWeeklyHours(data, userId) : null;
}

export async function ownerListPayrollAnalytics({ year = null, departmentKey = null } = {}) {
  const y = Number(year);
  const normalizedYear = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : null;
  const key = String(departmentKey ?? "").trim();

  const { data, error } = await supabase.rpc("owner_list_payroll_analytics", {
    p_year: normalizedYear,
    p_department_key: key || null,
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerSetUserDepartment(userId, departmentKey = null) {
  const uid = String(userId ?? "").trim();
  const key = String(departmentKey ?? "").trim();

  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_set_user_department", {
    p_user_id: uid,
    p_department_key: key || null,
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function ownerSetDepartmentEditor(departmentKey, userId, isEditor) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();

  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_set_department_editor", {
    p_department_key: key,
    p_user_id: uid,
    p_is_editor: Boolean(isEditor),
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function ownerCreateDepartmentInvite({
  departmentKey,
  expiresInDays = 14,
  maxUses = null,
} = {}) {
  const key = String(departmentKey ?? "").trim();
  const days = Number(expiresInDays);
  const uses = Number(maxUses);

  if (!key) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.rpc("owner_create_department_invite", {
    p_department_key: key,
    p_expires_in_days: Number.isInteger(days) ? days : 14,
    p_max_uses: Number.isInteger(uses) && uses > 0 ? uses : null,
  });

  if (error) throw error;
  return Array.isArray(data) ? data[0] ?? null : data ?? null;
}

export async function ownerListDepartmentInvites() {
  const { data, error } = await supabase.rpc("owner_list_department_invites");

  if (error) throw error;
  return data ?? [];
}

export async function ownerRevokeDepartmentInvite(token) {
  const value = String(token ?? "").trim();
  if (!value) throw new Error("Не указан токен приглашения.");

  const { error } = await supabase.rpc("owner_revoke_department_invite", {
    p_token: value,
  });

  if (error) throw error;
}

export async function ownerSetDepartmentLeader(departmentKey, userId, isLeader) {
  const { error } = await supabase.rpc("owner_set_department_leader", {
    p_department_key: String(departmentKey ?? "").trim(),
    p_user_id: userId,
    p_is_leader: Boolean(isLeader),
  });
  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(userId);
}

export async function ownerListDepartmentLeaders() {
  const { data, error } = await supabase.rpc("owner_list_department_leaders");
  if (error) throw error;
  return data ?? [];
}

export async function ownerSetUserNightShiftRestriction(userId, forbidden) {
  const { error } = await supabase.rpc("owner_set_user_night_shift_restriction", {
    p_user_id: String(userId ?? "").trim(),
    p_forbidden: Boolean(forbidden),
  });
  if (error) throw error;
}

export async function ownerListUserNightShiftRestrictions() {
  const { data, error } = await supabase.rpc("owner_list_user_night_shift_restrictions");
  if (error) throw error;
  return data ?? [];
}

export async function ownerSetUserPositionLock(userId, locked) {
  const { error } = await supabase.rpc("owner_set_user_position_lock", {
    p_user_id: String(userId ?? "").trim(),
    p_locked: Boolean(locked),
  });
  if (error) throw error;
}

export async function ownerListUserPositionLocks() {
  const { data, error } = await supabase.rpc("owner_list_user_position_locks");
  if (error) throw error;
  return data ?? [];
}

export async function listManagedDepartmentNightShiftRestrictions(departmentKey) {
  const { data, error } = await supabase.rpc("list_managed_department_night_shift_restrictions", {
    p_department_key: String(departmentKey ?? "").trim(),
  });
  if (error) throw error;
  return data ?? [];
}

export async function listDepartmentLeader(departmentKey) {
  const { data, error } = await supabase.rpc("list_department_leader", {
    p_department_key: String(departmentKey ?? "").trim(),
  });
  if (error) throw error;
  return data?.[0]?.user_id ?? null;
}

export async function listReservedLeaderPositions() {
  const { data, error } = await supabase.rpc("list_reserved_leader_positions");
  if (error) throw error;
  return (data ?? []).map((row) => row.position);
}

export async function ownerListClientErrors(limit = 20) {
  const normalizedLimit = Math.min(1000, Math.max(1, Number(limit) || 20));
  const { data, error } = await supabase.rpc("owner_list_client_errors", {
    p_limit: normalizedLimit,
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerGetDatabaseHealth() {
  const { data, error } = await supabase.rpc("owner_get_database_health");
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("База не вернула сведения о размере.");

  return {
    usedBytes: Number(row.used_bytes) || 0,
    limitBytes: Number(row.limit_bytes) || 0,
    usedPercent: Number(row.used_percent) || 0,
  };
}

export async function ownerGetDatabaseTables() {
  const {data,error} = await supabase.rpc('owner_get_database_tables');
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export async function ownerDeleteDepartmentInvite(token) {
  const value = String(token ?? "").trim();
  if (!value) throw new Error("Не указан токен приглашения.");

  const { error } = await supabase.rpc("owner_delete_department_invite", {
    p_token: value,
  });

  if (error) throw error;
}

export async function previewDepartmentInvite(token) {
  const { data, error } = await supabase.rpc("preview_department_invite", { p_token: String(token ?? "").trim() });
  if (error) throw error;
  return Array.isArray(data) ? data[0] ?? null : data ?? null;
}

export async function acceptDepartmentInvite(token) {
  const value = String(token ?? "").trim();
  if (!value) throw new Error("Не указан токен приглашения.");

  const { data, error } = await supabase.rpc("accept_department_invite", {
    p_token: value,
  });

  if (error) throw error;
  invalidateMyDepartmentAccessCache();
  return Array.isArray(data) ? data[0] ?? null : data ?? null;
}

export async function ownerListDepartmentMembers(departmentKey) {
  const key = String(departmentKey ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.rpc("owner_list_department_members", {
    p_department_key: key,
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerListAvailableProfiles(departmentKey) {
  const key = String(departmentKey ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.rpc("owner_list_available_profiles", {
    p_department_key: key,
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerAddDepartmentMember(departmentKey, userId) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();

  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_add_department_member", {
    p_department_key: key,
    p_user_id: uid,
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function ownerRemoveDepartmentMember(departmentKey, userId) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();

  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_remove_department_member", {
    p_department_key: key,
    p_user_id: uid,
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function ownerListDepartmentEditors(departmentKey) {
  const key = String(departmentKey ?? "").trim();
  if (!key) throw new Error("Не указан отдел.");

  const { data, error } = await supabase.rpc("owner_list_department_editors", {
    p_department_key: key,
  });

  if (error) throw error;
  return data ?? [];
}

export async function ownerAddDepartmentEditor(departmentKey, userId) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();

  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_add_department_editor", {
    p_department_key: key,
    p_user_id: uid,
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}

export async function ownerRemoveDepartmentEditor(departmentKey, userId) {
  const key = String(departmentKey ?? "").trim();
  const uid = String(userId ?? "").trim();

  if (!key) throw new Error("Не указан отдел.");
  if (!uid) throw new Error("Не указан сотрудник.");

  const { error } = await supabase.rpc("owner_remove_department_editor", {
    p_department_key: key,
    p_user_id: uid,
  });

  if (error) throw error;
  await invalidateMyDepartmentAccessCacheFor(uid);
}
