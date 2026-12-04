import { SUPABASE_URL } from "../config.js";
import { leaveTypeToCode } from "./timesheetValues.js";

const PREFIX = "alvisa.readonly-timesheet.v1:";
const AUTH_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const MAX_AGE = 14 * 86400000;

export function offlineUserId() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY))?.user?.id || null; }
  catch { return null; }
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
  try { localStorage.setItem(`${PREFIX}${userId}:${page}`, JSON.stringify(snapshot)); }
  catch { /* Full storage must never affect loading or saving the real timesheet. */ }
}

export function loadOfflineTimesheet(page, { departmentKey = "", year, month } = {}) {
  const userId = offlineUserId();
  if (!userId || !["table", "admin"].includes(page)) return null;
  try {
    const snapshot = JSON.parse(localStorage.getItem(`${PREFIX}${userId}:${page}`));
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
  link.href = `offline.html?timesheet=${page}&saved=${encodeURIComponent(snapshot.savedAt)}`;
  link.textContent = `Открыть копию от ${new Date(snapshot.savedAt).toLocaleString("ru-RU")} · только чтение`;
  loader.querySelector(".alvisa-page-loader-inner")?.append(link);
}
