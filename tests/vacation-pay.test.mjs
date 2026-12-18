import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calculateVacationPayCalendarDays,
  calculateVacationPayFromHistory,
  countPaidVacationDays,
  extractConfirmedVacationPayIncome,
  VACATION_PAY_AVERAGE_CALENDAR_DAYS,
} from "../js/vacationPay.js";

function confirmedPayload(net, extra = {}) {
  return {
    ...extra,
    paySummary: {
      actual: {
        net,
        confirmedAt: "2026-08-01T10:00:00.000Z",
        ...extra.paySummary?.actual,
      },
    },
  };
}

test("fully worked month contributes 29.3 calendar days", () => {
  assert.equal(calculateVacationPayCalendarDays(2026, 0, {}), 29.3);
});

test("partial month uses the statutory 29.3 proportional formula", () => {
  const result = calculateVacationPayCalendarDays(2026, 3, {
    leaveType: { 0: "sick" },
  });

  assert.equal(result, (29.3 / 30) * 29);
});

test("matching absence codes bridge ordinary weekends", () => {
  const result = calculateVacationPayCalendarDays(2026, 2, {
    leaveType: { 5: "vac_paid", 8: "vac_paid" },
  });

  assert.equal(result, (29.3 / 31) * 27);
});

test("public holiday inside annual vacation remains a payable-period exclusion exception", () => {
  const result = calculateVacationPayCalendarDays(2026, 0, {
    leaveType: { 0: "vac_paid", 1: "vac_paid" },
    isHoliday: { 0: true },
  });

  assert.equal(result, (29.3 / 31) * 30);
});

test("November vacation bridges weekends and excludes the November 4 holiday", () => {
  const leaveType = {};
  for (const day of [2, 3, 5, 6, 9, 10, 11, 12, 13, 16]) {
    leaveType[day - 1] = "vac_paid";
  }

  const result = calculateVacationPayCalendarDays(2026, 10, {
    leaveType,
    isHoliday: { 3: true },
  });

  assert.equal(result, (29.3 / 30) * 16);
  assert.equal(countPaidVacationDays(2026, 10, {
    leaveType,
    isHoliday: { 3: true },
  }), 14);
});

test("confirmed income excludes separately recorded vacation and sick-leave payments", () => {
  const income = extractConfirmedVacationPayIncome(
    confirmedPayload(50_000, {
      paySummary: { actual: { paidLeaveNet: 12_500 } },
    })
  );

  assert.equal(income, 50_000);
});

test("August vacation uses August through July of the preceding 12 full months", () => {
  const rows = [];
  for (let offset = 12; offset >= 1; offset -= 1) {
    const date = new Date(2026, 7 - offset, 1);
    rows.push({
      year: date.getFullYear(),
      month: date.getMonth(),
      payload: confirmedPayload(50_000),
    });
  }

  const result = calculateVacationPayFromHistory({
    baseYear: 2026,
    baseMonth: 7,
    vacationDays: 14,
    rows,
  });

  assert.equal(result.ok, true);
  assert.equal(result.fallback, false);
  assert.deepEqual(
    [result.usedRows[0].year, result.usedRows[0].month, result.usedRows.at(-1).year, result.usedRows.at(-1).month],
    [2025, 7, 2026, 6]
  );
  assert.ok(
    Math.abs(result.totalCalendarDays - 12 * VACATION_PAY_AVERAGE_CALENDAR_DAYS) < 1e-9
  );
});

test("incomplete statutory period is clearly marked as a fallback", () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    year: index < 6 ? 2025 : 2026,
    month: index < 6 ? index : index - 6,
    payload: confirmedPayload(45_000),
  }));

  const result = calculateVacationPayFromHistory({
    baseYear: 2026,
    baseMonth: 7,
    vacationDays: 14,
    rows,
  });

  assert.equal(result.ok, true);
  assert.equal(result.fallback, true);
});

test("excluded periods reduce the denominator instead of lowering average earnings", () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({
    year: index < 5 ? 2025 : 2026,
    month: index < 5 ? index + 7 : index - 5,
    payload: confirmedPayload(50_000),
  }));
  rows[0].payload.leaveType = { 0: "vac_paid", 1: "vac_paid", 2: "vac_paid" };

  const result = calculateVacationPayFromHistory({
    baseYear: 2026,
    baseMonth: 7,
    vacationDays: 14,
    rows,
  });
  const oldFixedEstimate = (600_000 / (12 * 29.3)) * 14;

  assert.equal(result.ok, true);
  assert.ok(result.amount > oldFixedEstimate);
});

function recentHistory(startMonth = 5, endMonth = 10) {
  return Array.from({ length: endMonth - startMonth + 1 }, (_, index) => ({
    year: 2026,
    month: startMonth + index,
    payload: confirmedPayload(50_000),
  }));
}

test("six confirmed months since hire are enough; earlier and vacation-month rows are ignored", () => {
  const result = calculateVacationPayFromHistory({
    baseYear: 2026, baseMonth: 11, vacationDays: 14, employmentDate: "2026-06-01",
    rows: recentHistory(4, 11),
  });
  assert.equal(result.ok, true);
  assert.equal(result.fallback, false);
  assert.equal(result.shortEmployment, true);
  assert.equal(result.requiredMonths, 6);
  assert.equal(result.confirmedMonths, 6);
  assert.deepEqual(result.usedRows.map(row => row.month), [5, 6, 7, 8, 9, 10]);
  assert.equal(result.totalIncome, 300_000);
  assert.ok(Math.abs(result.amount - 300_000 / (6 * 29.3) * 14) < 1e-8);
});

test("mid-month hiring and leave reduce calendar days without double-counting pre-hire absences", () => {
  const rows = recentHistory();
  rows[0].payload = confirmedPayload(23_000, { leaveType: { 0: "not_employed", 12: "not_employed", 20: "sick" } });
  const result = calculateVacationPayFromHistory({
    baseYear: 2026, baseMonth: 11, vacationDays: 14, employmentDate: "2026-06-15", rows,
  });
  assert.equal(result.ok, true);
  assert.equal(result.totalIncome, 273_000);
  assert.ok(Math.abs(result.totalCalendarDays - (5 * 29.3 + 15 * 29.3 / 30)) < 1e-8);
  assert.ok(Math.abs(result.amount - 273_000 / (5 * 29.3 + 15 * 29.3 / 30) * 14) < 1e-8);
});

test("a gap after hiring is not passed off as short employment or replaced by an older confirmation", () => {
  const rows = recentHistory(0, 11);
  rows.splice(7, 1);
  rows.push({ year: 2025, month: 11, payload: confirmedPayload(50_000) });
  rows.find(row => row.month === 8).payload.paySummary.actual.confirmedAt = null;
  const result = calculateVacationPayFromHistory({
    baseYear: 2026, baseMonth: 11, vacationDays: 14, employmentDate: "2026-06-15", rows,
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "missing-confirmations");
  assert.equal(result.confirmedMonths, 4);
  assert.equal(result.requiredMonths, 6);
});

test("a single earlier month can qualify across New Year, but an empty period cannot", () => {
  const input = {
    baseYear: 2027, baseMonth: 0, vacationDays: 5, employmentDate: "2026-12-31",
    rows: [{ year: 2026, month: 11, payload: confirmedPayload(2000) }],
  };
  const result = calculateVacationPayFromHistory(input);
  assert.equal(result.ok, true);
  assert.equal(result.requiredMonths, 1);
  assert.equal(result.totalCalendarDays, 29.3 / 31);
  assert.equal(calculateVacationPayFromHistory({ ...input, employmentDate: "2027-01-01" }).reason, "no-eligible-months");
  input.rows[0].payload.leaveType = { 30: "sick" };
  assert.equal(calculateVacationPayFromHistory(input).reason, "no-eligible-days");
  for (const employmentDate of [undefined, "2026-02-31"]) {
    const unknown = calculateVacationPayFromHistory({ ...input, employmentDate });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.requiredMonths, 12);
    assert.equal(unknown.employmentDateKnown, false);
  }
});
