import { SUPABASE_URL } from "../config.js";
import { leaveTypeToCode } from "./timesheetValues.js";

const PREFIX = "alvisa.readonly-timesheet.v1:";
const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const MAX_AGE = 14 * 86400000;
const storageKeys = () => Array.from({length:localStorage.length}, (_,index) => localStorage.key(index)).filter(Boolean);

export function offlineUserId() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY))?.user?.id || null; }
  catch { return null; }
}

export function clearOfflineTimesheets(userId) {
  if (!userId) return;
  try { for (const key of storageKeys()) if (key.startsWith(`${PREFIX}${userId}:`)) localStorage.removeItem(key); } catch { /* Optional local cache. */ }
}

export function saveOfflineTimesheet({ userId, page, departmentKey = "", title, year, month, rows }) {
  if (!userId || userId !== offlineUserId() || !["table", "admin"].includes(page)) return;
  const days = new Date(year, month + 1, 0).getDate();
  // Only shift labels are cached: no salaries, payment snapshots, tokens or editing payloads.
  const snapshot = { page, departmentKey, title, year, month, savedAt: new Date().toISOString(),
    rows: rows.map((row) => ({ name: String(row.name || "Сотрудник"), position: String(row.position || ""),
      day: Array.from({ length: days }, (_, i) => row.leaveType?.[i]
        ? leaveTypeToCode(row.leaveType[i], "") : String(row.dayHours?.[i] || "")),
      night: Array.from({ length: days }, (_, i) => String(row.nightHours?.[i] || "")),
    })) };
  try {
    const key = `${PREFIX}${userId}:${page}:${encodeURIComponent(departmentKey)}:${year}:${month}`;
    localStorage.setItem(key, JSON.stringify(snapshot));
    const keys = storageKeys().filter(name => name.startsWith(`${PREFIX}${userId}:`));
    const retained = keys.map(name => { try { return {key:name, time:Date.parse(JSON.parse(localStorage.getItem(name))?.savedAt)}; } catch { return {key:name,time:0}; } })
      .sort((a,b) => b.time - a.time || Number(b.key === key) - Number(a.key === key));
    retained.forEach((entry,index) => { if (!Number.isFinite(entry.time) || Date.now()-entry.time>MAX_AGE || index>=12) localStorage.removeItem(entry.key); });
  }
  catch { /* Full storage must never affect loading or saving the real timesheet. */ }
}

export function loadOfflineTimesheet(page, { departmentKey = "", year, month } = {}) {
  const userId = offlineUserId();
  if (!userId || !["table", "admin"].includes(page)) return null;
  try {
    const candidates = storageKeys().filter(key => key === `${PREFIX}${userId}:${page}` || key.startsWith(`${PREFIX}${userId}:${page}:`))
      .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
      .filter(snapshot => snapshot && (!departmentKey || snapshot.departmentKey === departmentKey) &&
        (year == null || snapshot.year === Number(year)) && (month == null || snapshot.month === Number(month)))
      .sort((a,b) => Date.parse(b.savedAt)-Date.parse(a.savedAt));
    const snapshot = candidates.find(row => {const age=Date.now()-Date.parse(row.savedAt);return Number.isFinite(age)&&age>=0&&age<=MAX_AGE&&Array.isArray(row.rows);});
    const age = Date.now() - Date.parse(snapshot?.savedAt);
    if (!snapshot || !Number.isFinite(age) || age < 0 || age > MAX_AGE || !Array.isArray(snapshot.rows)) return null;
    if (departmentKey && snapshot.departmentKey !== departmentKey) return null;
    if (year != null && snapshot.year !== Number(year)) return null;
    if (month != null && snapshot.month !== Number(month)) return null;
    return snapshot;
  } catch { return null; }
}

export function offerOfflineTimesheet(loader) {
  if (!loader || loader.querySelector("[data-offline-timesheet]")) return;
  const page = location.pathname.endsWith("/admin.html") ? "admin"
    : location.pathname.endsWith("/table.html") ? "table" : null;
  if (!page) return;
  const query = new URLSearchParams(location.search);
  const snapshot = loadOfflineTimesheet(page, {
    departmentKey: query.get("department") || "",
    year: query.has("year") ? query.get("year") : undefined,
    month: query.has("month") ? query.get("month") : undefined,
  });
  if (!snapshot) {
    if (!loader.querySelector("[data-offline-unavailable]")) {
      const note = document.createElement("p");
      note.dataset.offlineUnavailable = "true";
      note.style.cssText = "max-width:380px;margin:12px auto 0;font-size:13px;line-height:1.5;color:#b7b3af";
      note.textContent = "Сохранённой копии этого табеля нет. Она появится после его успешной загрузки при доступном соединении.";
      loader.querySelector(".alvisa-page-loader-inner")?.append(note);
    }
    return;
  }
  loader.querySelector("[data-offline-unavailable]")?.remove();
  const link = document.createElement("a");
  link.dataset.offlineTimesheet = "true";
  link.className = "alvisa-page-loader-retry";
  const target = new URL('offline.html', location.href);
  for (const [key,value] of Object.entries({timesheet:page,saved:snapshot.savedAt,department:snapshot.departmentKey,year:snapshot.year,month:snapshot.month})) target.searchParams.set(key,value);
  link.href = target.href;
  link.textContent = `Открыть копию от ${new Date(snapshot.savedAt).toLocaleString("ru-RU")} · только чтение`;
  loader.querySelector(".alvisa-page-loader-inner")?.append(link);
}
