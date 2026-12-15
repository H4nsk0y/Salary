const DEFAULT_TAX_RATE = 0.13;

function finite(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function getMonthlyForecastRates(payload, profile = {}, calendarNorm = 0) {
  const c = payload?.paySummary?.calculated ?? payload?.paySummary ?? {};
  if (payload?.payPeriods?.length && Number(c.baseHourlyGross) > 0) {
    return { baseHourlyGross: Number(c.baseHourlyGross), taxRate: clamp(finite(c.taxRate, DEFAULT_TAX_RATE), 0, 1), rateSource: 'dated-periods' };
  }
  const s = payload?.moneySnapshot ?? {};
  const positive = value => Math.max(0, finite(value));
  const fromSnapshot = positive(s.effectiveOkladSnapshot) || positive(s.okladSnapshot) * (1 + positive(s.hazardRateSnapshot));
  const fromCalculated = positive(c.effectiveOkladSnapshot) || positive(c.okladSnapshot) * (1 + positive(c.hazardRate));
  const hazard = /^(loader|грузчик)$/i.test(String(profile.position || "")) ? .04 : 0;
  const salary = fromSnapshot || fromCalculated || positive(profile.oklad) * (1 + hazard);
  const norm = positive(c.monthNorm) || positive(calendarNorm);
  const explicitTax = finite(c.taxRate, NaN);
  const inferredTax = finite(c.gross) > 0 ? finite(c.tax, NaN) / Number(c.gross) : NaN;
  const taxRate = clamp(Number.isFinite(explicitTax) ? explicitTax : Number.isFinite(inferredTax) ? inferredTax : finite(profile.tax_rate, .13), 0, 1);
  return { baseHourlyGross: norm > 0 ? salary / norm : 0, taxRate,
    rateSource: fromSnapshot ? "snapshot" : fromCalculated ? "calculated" : "profile" };
}

export function confirmedMonthNet(payload) {
  const a = payload?.paySummary?.actual;
  if (!Number.isFinite(Date.parse(a?.confirmedAt)) || payload.paySummary.status === "changed_after_confirm") return null;
  const money = value => Number.isFinite(finite(value, NaN)) && Number(value) >= 0;
  const noParts = a.advance == null && a.remaining == null;
  if (!noParts && !(money(a.advance) && money(a.remaining))) return null;
  if (money(a.net)) return Number(a.net);
  return noParts ? null : Number((Number(a.advance) + Number(a.remaining)).toFixed(2));
}

export function hasCompleteConfirmedMonth(payload) {
  return confirmedMonthNet(payload) !== null;
}

// Annual deficits cancel earlier candidate hours. This attribution is an explicit forecast
// convention; the approved overtime shifts and employer's allocation are not stored here.
export function estimateYearEndReserve(months, {
  taxRate = DEFAULT_TAX_RATE,
  differenceTolerance = 300,
} = {}) {
  const source = (Array.isArray(months) ? months : []).filter(Boolean).map((m, index) => ({ ...m, month: m.month ?? index }))
    .sort((a, b) => finite(a.year) - finite(b.year) || a.month - b.month);
  const round = value => Number(value.toFixed(2));
  const defaultTax = clamp(finite(taxRate, DEFAULT_TAX_RATE), 0, 1);
  const tolerance = Math.max(0, finite(differenceTolerance, 300));
  const yearBalanceHours = source.reduce((sum, m) => sum + finite(m.overtimeBalanceHours), 0);
  const holidayHours = source.reduce((sum, m) => sum + Math.max(0, finite(m.holidayHours)), 0);
  const targetHours = Math.max(0, yearBalanceHours - holidayHours);
  const candidates = source.map(m => Math.max(0, finite(m.overtimeBalanceHours) - Math.max(0, finite(m.holidayHours))));
  let cancelHours = Math.max(0, candidates.reduce((a, b) => a + b, 0) - targetHours);
  let processedHours = 0;
  const monthly = source.map((m, index) => {
    const cancelled = Math.min(cancelHours, candidates[index]);
    cancelHours -= cancelled;
    const hours = candidates[index] - cancelled;
    const netRate = Math.max(0, finite(m.overtimeHourlyGross)) * (1 - clamp(finite(m.taxRate, defaultTax), 0, 1));
    const auto = finite(m.calculatedNet, NaN);
    const actual = finite(m.actualNet, NaN);
    const confirmed = m.actualConfirmed === true && Number.isFinite(actual) && Number.isFinite(auto);
    const difference = confirmed ? round(auto - actual) : 0;
    const holidayCandidate = confirmed && finite(m.holidayHours) > 0
      ? Math.min(Math.max(0, difference), Math.max(0, finite(m.holidayExtraNet))) : 0;
    const holidayGap = round(holidayCandidate) > tolerance ? round(holidayCandidate) : 0;
    const normalOvertimeNet = hours * netRate;
    // Attribute a holiday gap only once. Small reconciliation differences are ignored.
    const paidOvertimeNet = confirmed && Math.abs(difference) > tolerance
      ? Math.max(0, actual - (auto - normalOvertimeNet - holidayGap)) : normalOvertimeNet;
    const doubleOnly = Math.max(0, hours - Math.max(0, 120 - processedHours));
    processedHours += hours;
    const dueMin = netRate * ((hours - doubleOnly) * 1.5 + doubleOnly * 2);
    const dueMax = netRate * hours * 2;
    return { ...m, actualConfirmed: confirmed, overtimeHours: round(hours), netRate: round(netRate),
      holidayReserveNet: round(holidayGap), paidOvertimeNet: round(paidOvertimeNet),
      overtimeReserveNet: round(Math.max(0, dueMin - paidOvertimeNet)),
      overtimeReserveMaxNet: round(Math.max(0, dueMax - paidOvertimeNet)),
      unpricedHours: netRate === 0 && finite(m.taxRate, defaultTax) < 1 ? hours : 0 };
  });
  const total = field => round(monthly.reduce((sum, m) => sum + finite(m[field]), 0));
  const holidayReserveNet = total("holidayReserveNet"), overtimeReserveNet = total("overtimeReserveNet");
  const overtimeReserveMaxNet = total("overtimeReserveMaxNet");
  return { totalReserveNet: round(holidayReserveNet + overtimeReserveNet),
    totalReserveMaxNet: round(holidayReserveNet + overtimeReserveMaxNet),
    holidayReserveNet, overtimeReserveNet, overtimeReserveMaxNet, yearBalanceHours: round(yearBalanceHours),
    holidayHours, overtimeHours: total("overtimeHours"), unpricedHours: total("unpricedHours"),
    confirmedHolidayMonths: monthly.filter(m => m.actualConfirmed && finite(m.holidayHours) > 0).length,
    monthsWithData: monthly.length, differenceTolerance: tolerance, monthly };
}

export function buildDecemberForecast({ decemberAutoNet, decemberActualNet = null, reserve }) {
  const autoNet = finite(decemberAutoNet, Number.NaN);
  const actualNet = finite(decemberActualNet, Number.NaN);
  const base = Number.isFinite(actualNet) ? actualNet : autoNet;
  const reserveNet = Math.max(0, finite(reserve?.totalReserveNet));
  const reserveMaxNet = Math.max(reserveNet, finite(reserve?.totalReserveMaxNet, reserveNet));
  const complete = Number.isFinite(base) && !(reserve?.unpricedHours > 0);
  return {
    decemberAutoNet: Number.isFinite(autoNet) ? autoNet : null,
    decemberBaseNet: Number.isFinite(base) ? base : null,
    decemberConfirmed: Number.isFinite(actualNet), reserveNet, reserveMaxNet,
    expectedNet: complete ? base + reserveNet : null,
    expectedMaxNet: complete ? base + reserveMaxNet : null,
  };
}
