export const VACATION_PAY_MONTHS_REQUIRED = 12;
export const VACATION_PAY_AVERAGE_CALENDAR_DAYS = 29.3;

const PAID_VACATION = "vac_paid";

function monthKey(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function normalizeLeaveType(value) {
  if (!value) return null;
  if (value === "vacation") return PAID_VACATION;
  if (value === "sick") return "sick";

  const token = String(value).trim();
  const upper = token.toUpperCase();
  if (upper === "О" || upper === "ОТ") return PAID_VACATION;
  if (upper === "ОД") return "vac_unpaid";
  if (upper === "ОЗ") return "vac_unpaid_required";
  if (upper === "Б" || upper === "БЛ") return "sick";
  if (upper === "У") return "edu_paid";
  if (upper === "УД") return "edu_unpaid";
  if (upper === "НТ") return "not_employed";
  if (upper === "УВ") return "dismissed";
  return token;
}

function isWeekend(year, month, dayIndex) {
  const day = new Date(year, month, dayIndex + 1).getDay();
  return day === 0 || day === 6;
}

function isBridgeDay(payload, year, month, dayIndex) {
  return (
    isWeekend(year, month, dayIndex) ||
    Boolean(payload?.isHoliday?.[dayIndex]) ||
    Boolean(payload?.isTransferredOff?.[dayIndex])
  );
}

function isExcludedLeaveDay(type, payload, dayIndex) {
  if (!type) return false;

  // A public holiday inside annual leave is not itself a vacation day.
  if (type === PAID_VACATION && payload?.isHoliday?.[dayIndex]) return false;
  return true;
}

export function countPaidVacationDays(year, month, payload = {}) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 0 || m > 11) return 0;

  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const leaveTypes = Array.from({ length: daysInMonth }, (_, index) =>
    normalizeLeaveType(payload?.leaveType?.[index])
  );
  const periods = [];
  let active = null;

  for (let index = 0; index < daysInMonth; index += 1) {
    if (leaveTypes[index] !== PAID_VACATION) continue;

    if (!active) {
      active = { start: index, end: index };
      continue;
    }

    let canBridge = true;
    for (let gap = active.end + 1; gap < index; gap += 1) {
      if (!isBridgeDay(payload, y, m, gap)) {
        canBridge = false;
        break;
      }
    }

    if (canBridge) active.end = index;
    else {
      periods.push(active);
      active = { start: index, end: index };
    }
  }

  if (active) periods.push(active);

  let payableDays = 0;
  for (const period of periods) {
    for (let index = period.start; index <= period.end; index += 1) {
      if (!payload?.isHoliday?.[index]) payableDays += 1;
    }
  }
  return payableDays;
}

export function calculateVacationPayCalendarDays(year, month, payload = {}, firstEmployedDay = 1) {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 0 || m > 11) return 0;

  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const firstIndex = Math.min(daysInMonth, Math.max(0, firstEmployedDay - 1));
  const leaveTypes = Array.from({ length: daysInMonth }, (_, index) =>
    normalizeLeaveType(payload?.leaveType?.[index])
  );
  const excluded = leaveTypes.map((type, index) =>
    isExcludedLeaveDay(type, payload, index)
  );

  // Older timesheets often contain absence codes only on working days.
  // Join matching absence blocks across weekends and marked non-working days.
  for (let left = firstIndex; left < daysInMonth; left += 1) {
    const type = leaveTypes[left];
    if (!type) continue;

    for (let right = left + 1; right < daysInMonth; right += 1) {
      const rightType = leaveTypes[right];
      if (rightType) {
        if (rightType !== type) break;

        let canBridge = true;
        for (let gap = left + 1; gap < right; gap += 1) {
          if (!isBridgeDay(payload, y, m, gap)) {
            canBridge = false;
            break;
          }
        }

        if (canBridge) {
          for (let gap = left + 1; gap < right; gap += 1) {
            if (isExcludedLeaveDay(type, payload, gap)) excluded[gap] = true;
          }
        }
        break;
      }

      if (!isBridgeDay(payload, y, m, right)) break;
    }
  }

  const excludedDays = firstIndex + excluded.slice(firstIndex).filter(Boolean).length;
  if (excludedDays === 0) return VACATION_PAY_AVERAGE_CALENDAR_DAYS;

  const includedCalendarDays = Math.max(0, daysInMonth - excludedDays);
  return (VACATION_PAY_AVERAGE_CALENDAR_DAYS / daysInMonth) * includedCalendarDays;
}

export function extractConfirmedVacationPayIncome(payload) {
  const actual = payload?.paySummary?.actual;
  if (!actual?.confirmedAt) return null;

  const net = Number(actual.net);
  const advance = Number(actual.advance);
  const remaining = Number(actual.remaining);
  const hasNet = actual.net !== null && actual.net !== undefined && Number.isFinite(net);
  const hasParts =
    (actual.advance !== null && actual.advance !== undefined && Number.isFinite(advance)) ||
    (actual.remaining !== null && actual.remaining !== undefined && Number.isFinite(remaining));
  const hasExcludedPayment =
    actual.paidLeaveNet !== null &&
    actual.paidLeaveNet !== undefined &&
    Number.isFinite(Number(actual.paidLeaveNet));

  if (!hasNet && !hasParts && !hasExcludedPayment) return null;

  // Vacation, study-leave and sick-leave payments are excluded from average earnings.
  const income = hasNet
    ? net
    : hasParts
      ? (Number.isFinite(advance) ? advance : 0) + (Number.isFinite(remaining) ? remaining : 0)
      : 0;

  return Math.max(0, Number(income.toFixed(2)));
}

function getPreviousMonths(baseYear, baseMonth) {
  const months = [];
  for (let offset = VACATION_PAY_MONTHS_REQUIRED; offset >= 1; offset -= 1) {
    const date = new Date(baseYear, baseMonth - offset, 1);
    months.push({ year: date.getFullYear(), month: date.getMonth() });
  }
  return months;
}

function parseEmploymentDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText), month = Number(monthText) - 1, day = Number(dayText);
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return { year, month, day };
}

function monthIndex({ year, month }) {
  return Number(year) * 12 + Number(month);
}

function calculateFromRows(rows, vacationDays, hired) {
  let totalIncome = 0;
  let totalCalendarDays = 0;

  for (const row of rows) {
    const income = extractConfirmedVacationPayIncome(row?.payload);
    if (!Number.isFinite(income)) return null;

    totalIncome += income;
    const firstEmployedDay = hired && monthIndex(row) === monthIndex(hired) ? hired.day : 1;
    totalCalendarDays += calculateVacationPayCalendarDays(row.year, row.month, row.payload, firstEmployedDay);
  }

  if (!(totalCalendarDays > 0)) return null;
  const averageDaily = totalIncome / totalCalendarDays;
  return {
    totalIncome,
    totalCalendarDays,
    averageDaily,
    amount: averageDaily * vacationDays,
  };
}

export function calculateVacationPayFromHistory({
  baseYear,
  baseMonth,
  vacationDays,
  rows = [],
  employmentDate,
} = {}) {
  const previousMonths = getPreviousMonths(baseYear, baseMonth);
  const hired = parseEmploymentDate(employmentDate);
  const shortEmployment = Boolean(hired && (
    monthIndex(hired) > monthIndex(previousMonths[0]) ||
    (monthIndex(hired) === monthIndex(previousMonths[0]) && hired.day > 1)
  ));
  const requestedMonths = hired
    ? previousMonths.filter((item) => monthIndex(item) >= monthIndex(hired))
    : previousMonths;
  const rowsByMonth = new Map(
    rows.map((row) => [monthKey(Number(row?.year), Number(row?.month)), row])
  );
  const isConfirmed = (row) => Number.isFinite(extractConfirmedVacationPayIncome(row?.payload));
  const confirmedRows = requestedMonths
    .map((item) => rowsByMonth.get(monthKey(item.year, item.month)))
    .filter(isConfirmed);
  const status = {
    vacationDays,
    confirmedMonths: confirmedRows.length,
    requiredMonths: requestedMonths.length,
    requestedMonths,
    shortEmployment,
    employmentDateKnown: Boolean(hired),
  };

  function resultFor(usedRows, fallback) {
    const estimate = calculateFromRows(usedRows, vacationDays, hired);
    return estimate
      ? { ...status, ok: true, fallback, usedRows, ...estimate }
      : { ...status, ok: false, reason: "no-eligible-days", usedRows: [] };
  }

  if (!requestedMonths.length) {
    return { ...status, ok: false, reason: "no-eligible-months", usedRows: [] };
  }
  if (confirmedRows.length === requestedMonths.length) {
    return resultFor(confirmedRows, false);
  }

  // Keep the existing approximate fallback for established staff. A known shorter
  // employment period must never be filled with unrelated or unconfirmed months.
  if (!shortEmployment) {
    const fallbackRows = [...rowsByMonth.values()]
      .filter((row) => isConfirmed(row) && monthIndex(row) < monthIndex({ year: baseYear, month: baseMonth }) &&
        (!hired || monthIndex(row) >= monthIndex(hired)))
      .sort((a, b) => monthIndex(b) - monthIndex(a))
      .slice(0, VACATION_PAY_MONTHS_REQUIRED);
    if (fallbackRows.length === VACATION_PAY_MONTHS_REQUIRED) {
      return resultFor(fallbackRows, true);
    }
  }

  return { ...status, ok: false, reason: "missing-confirmations", usedRows: [] };
}

export function vacationPayUnavailableHint(result, periodText = "") {
  if (result?.reason === "no-eligible-months") return "Нет расчётных месяцев до месяца отпуска.";
  if (result?.reason === "no-eligible-days") return "В расчётном периоде нет учитываемых дней.";
  const count = `Подтверждено: ${result?.confirmedMonths ?? 0}/${result?.requiredMonths ?? VACATION_PAY_MONTHS_REQUIRED}`;
  if (!result?.employmentDateKnown) return `${count}. Если вы работаете меньше года, укажите дату трудоустройства в профиле.`;
  return periodText ? `${count} · ${periodText}` : count;
}
