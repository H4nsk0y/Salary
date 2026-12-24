import { computeSalary, normalizeTaxRate, computeHolidayExtraGross } from '../calc.js';
import { getBaseDayHoursByProfile, normalizeNormSnapshot } from './timesheetValues.js';
import { hasDatedPay, datedPayPortion } from './datedPay.js';

const HOUR = 3600000;
const moscowDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' });
export function motivationDate(now = Date.now()) {
  const parts = Object.fromEntries(moscowDate.formatToParts(now).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
const instant = (date, hour) => Date.parse(`${date}T${String(hour).padStart(2, '0')}:00:00+03:00`);

function dayShiftClockHours(paidHours) {
  // Match the standard schedules in docs/SHIFT_HANDOVER.md. The timesheet
  // stores paid hours; the countdown spans the scheduled window, including breaks.
  if ([7, 7.2, 8].includes(paidHours)) return 9; // 08:00–17:00
  if ([10, 11].includes(paidHours)) return 12; // 08:00–20:00
  return Math.min(paidHours, 12); // No known break schedule for custom hours.
}

function cell(rows, date) {
  const [year, month, day] = date.split('-').map(Number);
  const payload = rows.find(row => row.year === year && row.month === month - 1)?.payload;
  const index = day - 1;
  if (!payload || !Array.isArray(payload.dayHours) || !Array.isArray(payload.nightHours)) return null;
  const read = value => value == null || value === '' ? 0 : Number(String(value).replace(',', '.'));
  const d = read(payload.dayHours[index]), n = read(payload.nightHours[index]);
  if (![d, n].every(value => Number.isFinite(value) && value >= 0) || d + n > 24) return null;
  return { payload, index, year, month: month - 1, d, n, absent: Boolean(payload.leaveType?.[index]) };
}

// Price each calendar-date portion with its own month, salary snapshot and holiday mark.
function portionNet(part, dayHours, nightHours, profile) {
  if (!part || part.absent) return null;
  const { payload, year, month, index } = part;
  if (hasDatedPay(payload)) {
    const portion = datedPayPortion({ ...payload, year, month }, index, dayHours, nightHours, normalizeTaxRate(profile.tax_rate));
    return portion ? portion.net + (portion.holiday ? portion.baseFact * (1 - normalizeTaxRate(profile.tax_rate)) : 0) : null;
  }
  const summary = payload.paySummary?.calculated ?? payload.paySummary ?? {};
  const snapshot = payload.moneySnapshot ?? {};
  const base = Number(snapshot.okladSnapshot ?? summary.okladSnapshot ?? profile.oklad);
  const hazard = Number(snapshot.hazardRateSnapshot ?? summary.hazardRate ?? (/^(loader|грузчик)$/i.test(String(profile.position ?? '').trim()) ? .04 : 0));
  const oklad = Number(snapshot.effectiveOkladSnapshot ?? summary.effectiveOkladSnapshot ?? (base * (1 + hazard)).toFixed(2));
  const baseHours = normalizeNormSnapshot(payload.normSnapshot)?.baseDayHours ?? getBaseDayHoursByProfile(profile);
  const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (![payload.isHoliday, payload.isTransferredOff, payload.isShortDay].every(marks => Array.isArray(marks) && marks.length >= length)) return null;
  let normHours = 0;
  for (let i = 0; i < new Date(Date.UTC(year, month + 1, 0)).getUTCDate(); i++) {
    const weekday = new Date(Date.UTC(year, month, i + 1)).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !payload.isHoliday[i] && !payload.isTransferredOff[i]) {
      normHours += baseHours - (payload.isShortDay[i] ? 1 : 0);
    }
  }
  if (!(oklad > 0) || !Number.isFinite(oklad)) return null;
  const result = computeSalary({ oklad, normHours, workedHours: dayHours + nightHours, nightHours,
    taxRate: normalizeTaxRate(profile.tax_rate) });
  if (!result.ok) return null;
  const extra = payload.isHoliday[index] ? computeHolidayExtraGross(oklad / normHours, dayHours + nightHours) : 0;
  return result.result.net + extra * (1 - normalizeTaxRate(profile.tax_rate));
}

export function buildMotivationShifts(rows, profile = {}) {
  const shifts = [];
  for (const row of rows) {
    if (!row.payload) continue;
    for (let day = 1; day <= new Date(Date.UTC(row.year, row.month + 1, 0)).getUTCDate(); day++) {
      const date = `${row.year}-${String(row.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const part = cell(rows, date);
      if (!part || part.absent || !(part.d + part.n > 0)) continue;
      let kind, start, end, hours, total;
      if (part.n === 0) {
        kind = 'day'; start = instant(date, 8); end = start + dayShiftClockHours(part.d) * HOUR;
        hours = part.d; total = portionNet(part, part.d, 0, profile);
      } else if ((part.d === 2 && part.n === 2) || ([3, 4].includes(part.d) && part.n === 7)) {
        kind = 'night'; start = instant(date, 20); end = start + 12 * HOUR;
        const next = cell(rows, motivationDate(end));
        const valid = next && !next.absent && (([1, 2].includes(next.d) && next.n === 5) || ([3, 4].includes(next.d) && next.n === 7));
        const tailDay = valid ? (next.n === 7 ? next.d - 2 : next.d) : null;
        hours = valid ? 4 + tailDay + 5 : null;
        const head = portionNet(part, 2, 2, profile);
        const tail = valid ? portionNet(next, tailDay, 5, profile) : null;
        total = head === null || tail === null ? null : head + tail;
      } else if ([1, 2].includes(part.d) && part.n === 5) {
        const previousDate = motivationDate(instant(date, 8) - 12 * HOUR);
        const previous = cell(rows, previousDate);
        if (!previous || previous.absent || !((previous.d === 2 && previous.n === 2) || ([3, 4].includes(previous.d) && previous.n === 7))) {
          shifts.push({ key: `${previousDate}:night`, start: instant(previousDate, 20), end: instant(date, 8), kind: 'night', total: null, hours: null });
        }
        continue; // Morning continuation belongs to the preceding night, never a new shift.
      } else {
        // Unknown layouts must not acquire an invented start time or price.
        shifts.push({ key: `${date}:unknown`, start: instant(date, 8), end: instant(date, 20), kind: 'unknown', total: null, hours: null });
        continue;
      }
      shifts.push({ key: `${date}:${kind}`, start, end, kind, hours, total });
    }
  }
  return shifts.sort((a, b) => a.start - b.start);
}

export function motivationAmount(shift, now = Date.now()) {
  if (!shift || shift.total === null) return null;
  return shift.total * Math.max(0, Math.min(1, (now - shift.start) / (shift.end - shift.start)));
}

export function motivationState(shifts, now = Date.now()) {
  const active = shifts.find(shift => shift.start <= now && now < shift.end);
  const last = shifts.filter(shift => shift.end <= now).at(-1);
  const next = shifts.find(shift => shift.start > now);
  // Keep the finished result during the gap between consecutive nights.
  const shift = active ?? (last && motivationDate(last.end) === motivationDate(now) ? last : null);
  if (!shift) return { status: next ? 'waiting' : 'empty', next, amount: null };
  const status = shift.total === null ? 'incomplete' : active ? 'active' : 'finished';
  return { status, shift, next, amount: motivationAmount(shift, now) };
}
