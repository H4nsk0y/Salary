import { computeSalary, computePaymentSplit, firstHalfPayableHours, normalizeTaxRate, BONUS_RATE, NIGHT_EXTRA_RATE, computeHolidayExtraGross } from '../calc.js?v=20261230-1';
import { getBaseDayHoursByProfile, normalizeLeaveTypeLegacy } from './timesheetValues.js';
import { getProductionCalendarMonth } from '../productionCalendar.js';

const iso = (year, month, day) => `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
export const hasDatedPay = payload => Array.isArray(payload?.payPeriods) && payload.payPeriods.length > 0;
export function datedPayPeriod(payload, index) {
  const date = iso(payload.year, payload.month, index + 1);
  return payload.payPeriods?.find(period => period.from <= date && period.through >= date) ?? null;
}
const calendarFor = (payload, period) => payload.sharedMarksSource === 'personal' ? payload : period.calendar ?? payload;
function normOnDate(payload, period, index) {
  const weekday = new Date(Date.UTC(payload.year, payload.month, index + 1)).getUTCDay();
  const calendar = calendarFor(payload, period);
  if ([0, 6].includes(weekday) || calendar.isHoliday?.[index] || calendar.isTransferredOff?.[index]) return 0;
  return Math.max(0, getBaseDayHoursByProfile(period) - (calendar.isShortDay?.[index] ? 1 : 0));
}
export function datedDayNorm(payload, index) {
  const period = datedPayPeriod(payload, index);
  return period ? normOnDate(payload, period, index) : null;
}
function fullNorm(payload, period) {
  let total = 0;
  for (let i = 0; i < new Date(Date.UTC(payload.year, payload.month + 1, 0)).getUTCDate(); i++) total += normOnDate(payload, period, i);
  return total;
}

export async function hydrateDatedPay(payload, year = payload?.year, month = payload?.month, loadCalendar = getProductionCalendarMonth) {
  if (!hasDatedPay(payload)) return payload;
  const calendars = new Map();
  const periods = [];
  for (const period of payload.payPeriods) {
    if (!calendars.has(period.branch)) calendars.set(period.branch, await loadCalendar(year, month, { branch: period.branch }));
    periods.push({ ...period, calendar: calendars.get(period.branch) });
  }
  const result = { ...payload, year, month, payPeriods: periods };
  if (payload.sharedMarksSource !== 'personal') {
    for (const key of ['isHoliday', 'isTransferredOff', 'isShortDay']) result[key] = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => Boolean(datedPayPeriod(result, i)?.calendar?.[key]?.[i]));
  }
  return result;
}

export function datedPayPortion(payload, index, day, night, taxRate) {
  const period = datedPayPeriod(payload, index);
  if (!period || !(Number(period.oklad) > 0) || !Number.isFinite(Number(period.hazardRate))) return null;
  const effective = Number((Number(period.oklad) * (1 + Number(period.hazardRate))).toFixed(2));
  const calc = computeSalary({ oklad: effective, normHours: fullNorm(payload, period), workedHours: day + night, nightHours: night, taxRate });
  return calc.ok ? { ...calc.result, holiday: Boolean(calendarFor(payload, period).isHoliday?.[index]), period } : null;
}

// Every portion delegates to the existing salary and advance formulas; no second pay model.
export function calculateDatedPay(payload, profile = {}) {
  if (!hasDatedPay(payload)) return null;
  const length = new Date(Date.UTC(payload.year, payload.month + 1, 0)).getUTCDate();
  if (!Number.isInteger(payload.year) || !Number.isInteger(payload.month) || !Number.isFinite(length)) return null;
  const taxRate = normalizeTaxRate(profile?.tax_rate ?? payload.paySummary?.calculated?.taxRate);
  const result = { taxRate, net: 0, gross: 0, tax: 0, advance: 0, remaining: 0, monthNorm: 0, personalNorm: 0,
    workedHours: 0, workedDayHours: 0, workedNightHours: 0, baseFactGross: 0, bonusGross: 0, nightExtraGross: 0, holidayExtraGross: 0,
    payPeriods: [], baseHourlyGross: 0, hourRateNet: 0, nightHourNet: 0 };
  let weightedRate = 0;
  for (const period of payload.payPeriods) {
    if (!(Number(period.oklad) > 0) || !Number.isFinite(Number(period.hazardRate)) || Number(period.hazardRate) < 0 || Number(period.hazardRate) > 1) return null;
    const norm = fullNorm(payload, period);
    const effective = Number((Number(period.oklad) * (1 + Number(period.hazardRate))).toFixed(2));
    let day = 0, night = 0, holidayDay = 0, holidayNight = 0;
    const periodDays = [], periodNights = [];
    for (let i = 0; i < length; i++) {
      const date = iso(payload.year, payload.month, i + 1);
      if (date < period.from || date > period.through) continue;
      const d = Number(payload.dayHours?.[i] || 0), n = Number(payload.nightHours?.[i] || 0);
      if (![d, n].every(value => Number.isFinite(value) && value >= 0) || d + n > 24) return null;
      const dailyNorm = normOnDate(payload, period, i);
      result.monthNorm += dailyNorm;
      if (normalizeLeaveTypeLegacy(payload.leaveType?.[i])) continue;
      result.personalNorm += dailyNorm;
      day += d; night += n;
      periodDays[i] = d; periodNights[i] = n;
      if (calendarFor(payload, period).isHoliday?.[i]) { holidayDay += d; holidayNight += n; }
    }
    const calc = computeSalary({ oklad: effective, normHours: norm, workedHours: day + night, nightHours: night, taxRate });
    if (!calc.ok) return null;
    const r = calc.result, holidayGross = computeHolidayExtraGross(effective / norm, holidayDay + holidayNight);
    const holidayTax = holidayGross * taxRate, holidayNet = holidayGross - holidayTax;
    const split = computePaymentSplit({ netTotal: r.net + holidayNet, effectiveOklad: effective, monthNorm: norm,
      ...firstHalfPayableHours({ month: payload.month, dayHours: periodDays, nightHours: periodNights, isHoliday: calendarFor(payload, period).isHoliday }), taxRate });
    result.net += r.net + holidayNet; result.tax += r.tax + holidayTax; result.gross += r.gross + holidayGross;
    result.advance += split.advance; result.baseFactGross += r.baseFact; result.bonusGross += r.bonus;
    result.nightExtraGross += r.nightExtra; result.holidayExtraGross += holidayGross;
    result.workedDayHours += day; result.workedNightHours += night; result.workedHours += day + night;
    weightedRate += effective / norm * (day + night);
    result.payPeriods.push({ from: period.from, through: period.through, oklad: Number(period.oklad), hazardRate: Number(period.hazardRate),
      workedHours: day + night, monthNorm: norm, hourRateNet: r.hourRate, net: r.net + holidayNet });
  }
  // Reject gaps/overlaps rather than silently pricing hours with the current profile.
  for (let i = 0; i < length; i++) {
    const date = iso(payload.year, payload.month, i + 1);
    if (payload.payPeriods.filter(p => p.from <= date && p.through >= date).length !== 1) return null;
  }
  result.baseHourlyGross = result.workedHours ? weightedRate / result.workedHours : Number(payload.payPeriods[0].oklad) * (1 + Number(payload.payPeriods[0].hazardRate)) / fullNorm(payload, payload.payPeriods[0]);
  result.hourRateNet = result.baseHourlyGross * (1 + BONUS_RATE) * (1 - taxRate);
  result.nightHourNet = result.baseHourlyGross * (1 + BONUS_RATE + NIGHT_EXTRA_RATE) * (1 - taxRate);
  result.remaining = result.net - result.advance;
  const last = payload.payPeriods.at(-1);
  result.okladSnapshot = Number(last.oklad); result.hazardRate = Number(last.hazardRate);
  result.effectiveOkladSnapshot = Number((Number(last.oklad) * (1 + Number(last.hazardRate))).toFixed(2));
  return result;
}
