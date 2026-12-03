import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { buildDecemberForecast, estimateYearEndReserve, getMonthlyForecastRates, hasCompleteConfirmedMonth, confirmedMonthNet } from "../js/yearEndReserve.js";

const root = new URL("../", import.meta.url);

test("monthly rates use that month's snapshot and calendar norm, not the current salary or reduced personal norm", () => {
  const rates = getMonthlyForecastRates({ moneySnapshot: { effectiveOkladSnapshot: 60000 },
    paySummary: { calculated: { monthNorm: 120, personalNorm: 80, taxRate: 0 } } }, { oklad: 90000 }, 160);
  assert.equal(rates.baseHourlyGross, 500);
  assert.equal(rates.taxRate, 0);
  assert.equal(rates.rateSource, "snapshot");
  assert.equal(getMonthlyForecastRates({ paySummary: { calculated: { effectiveOkladSnapshot: 72000, monthNorm: 160 } } }).baseHourlyGross, 450);
  const fallback = getMonthlyForecastRates({}, { oklad: 60000, position: "loader" }, 160);
  assert.equal(fallback.baseHourlyGross, 390);
  assert.equal(fallback.rateSource, "profile");
});

test("January +40 and February -4 give +36, never forty overtime hours from study leave", () => {
  const result = estimateYearEndReserve([
    { month: 0, overtimeBalanceHours: 40, overtimeHourlyGross: 500 },
    { month: 1, overtimeBalanceHours: -4, compensatoryLeaveHours: 40, overtimeHourlyGross: 600 },
  ]);
  assert.equal(result.yearBalanceHours, 36);
  assert.equal(result.overtimeHours, 36);
  assert.equal(result.monthly[0].overtimeHours, 36);
  assert.equal(result.monthly[1].overtimeHours, 0);
  assert.equal(result.monthly[1].overtimeReserveMaxNet, 0);
  assert.equal(result.overtimeReserveNet, 7830);
  assert.equal(result.overtimeReserveMaxNet, 15660);
});

test("salary changes are priced per month without a blended annual rate", () => {
  const result = estimateYearEndReserve([
    { month: 0, overtimeBalanceHours: 40, overtimeHourlyGross: 500 },
    { month: 1, overtimeBalanceHours: -4 },
    { month: 2, overtimeBalanceHours: 10, overtimeHourlyGross: 1000 },
  ]);
  assert.equal(result.overtimeReserveNet, 12180);
  assert.equal(result.overtimeReserveMaxNet, 24360);
});

test("unconfirmed holidays never receive an assumed reserve or a calibration from another month", () => {
  const result = estimateYearEndReserve([
    { month: 0, overtimeBalanceHours: 8, holidayHours: 8, holidayExtraNet: 5000, calculatedNet: 50000, actualNet: 47500, actualConfirmed: true },
    { month: 1, overtimeBalanceHours: 11, holidayHours: 8, holidayExtraNet: 10000, overtimeHourlyGross: 500 },
  ]);
  assert.equal(result.confirmedHolidayMonths, 1);
  assert.equal(result.holidayReserveNet, 2500);
  assert.equal(result.monthly[1].holidayReserveNet, 0);
  assert.equal(result.overtimeHours, 3);
});

test("holiday gaps at or below 300 are ignored, larger gaps are capped by the month's holiday component", () => {
  for (const gap of [0, 100, 300, 301, 10000]) {
    const result = estimateYearEndReserve([{ overtimeBalanceHours: 0, holidayHours: 8, holidayExtraNet: 4000,
      calculatedNet: 50000, actualNet: 50000 - gap, actualConfirmed: true }]);
    assert.equal(result.holidayReserveNet, gap <= 300 ? 0 : Math.min(gap, 4000));
  }
});

test("confirmed holiday reconciliation does not also inflate the overtime remainder", () => {
  const result = estimateYearEndReserve([{ overtimeBalanceHours: 18, holidayHours: 8, holidayExtraNet: 4000,
    overtimeHourlyGross: 500, calculatedNet: 50000, actualNet: 47500, actualConfirmed: true }]);
  assert.equal(result.overtimeHours, 10);
  assert.equal(result.holidayReserveNet, 2500);
  assert.equal(result.overtimeReserveNet, 2175);
  assert.equal(result.overtimeReserveMaxNet, 4350);
});

test("confirmed cash payments override the auto-paid assumption without negative debt", () => {
  const month = { overtimeBalanceHours: 10, overtimeHourlyGross: 500, calculatedNet: 50000, actualConfirmed: true };
  const expected = [[50000, 2175, 4350], [52000, 175, 2350], [55000, 0, 0], [45000, 6525, 8700]];
  for (const [actualNet, min, max] of expected) {
    const result = estimateYearEndReserve([{ ...month, actualNet }]);
    assert.equal(result.overtimeReserveNet, min);
    assert.equal(result.overtimeReserveMaxNet, max);
  }
});

test("partial, stale or leave-only confirmations cannot establish a full month's holiday shortage", () => {
  const payload = actual => ({ paySummary: { actual: { confirmedAt: "2026-12-01", ...actual } } });
  assert.equal(hasCompleteConfirmedMonth(payload({ net: 20000, advance: 10000, remaining: null })), false);
  assert.equal(hasCompleteConfirmedMonth(payload({ paidLeaveNet: 20000 })), false);
  assert.equal(hasCompleteConfirmedMonth(payload({ net: 20000, advance: 10000, remaining: 10000 })), true);
  assert.equal(hasCompleteConfirmedMonth(payload({ net: 20000 })), true);
  assert.equal(confirmedMonthNet(payload({ advance: 5000, remaining: 7000 })), 12000);
  const stale = payload({ net: 20000 }); stale.paySummary.status = "changed_after_confirm";
  assert.equal(hasCompleteConfirmedMonth(stale), false);
});

test("a zero tax rate is preserved and hours above 120 never use the lower multiplier", () => {
  const result = estimateYearEndReserve([{ overtimeBalanceHours: 150, overtimeHourlyGross: 100, taxRate: 0 }]);
  assert.equal(result.overtimeReserveNet, 9000);
  assert.equal(result.overtimeReserveMaxNet, 15000);
});

test("missing money is not coerced into a confirmed zero or an invented December salary", () => {
  const result = estimateYearEndReserve([{ overtimeBalanceHours: 5, holidayHours: 0, calculatedNet: null, actualNet: null, actualConfirmed: true }]);
  assert.equal(result.monthly[0].actualConfirmed, false);
  assert.equal(result.unpricedHours, 5);
  assert.equal(buildDecemberForecast({ decemberAutoNet: null, reserve: result }).expectedNet, null);
  assert.equal(buildDecemberForecast({ decemberAutoNet: 60000, reserve: result }).expectedNet, null);
});

test("December forecast adds the reserve without changing monthly calculation", () => {
  assert.deepEqual(
    buildDecemberForecast({ decemberAutoNet: 60000, reserve: { totalReserveNet: 14000 } }),
    { decemberAutoNet: 60000, decemberBaseNet: 60000, decemberConfirmed: false, reserveNet: 14000, reserveMaxNet: 14000, expectedNet: 74000, expectedMaxNet: 74000 }
  );
  const actual = buildDecemberForecast({ decemberAutoNet: 60000, decemberActualNet: 62000, reserve: { totalReserveNet: 1000, totalReserveMaxNet: 2000 } });
  assert.equal(actual.decemberBaseNet, 62000);
  assert.equal(actual.expectedNet, 63000);
  assert.equal(actual.expectedMaxNet, 64000);
});

test("profile exposes the forecast only on December and respects money protection", async () => {
  const profile = await readFile(new URL("js/profile.js", root), "utf8");
  assert.match(profile, /if \(m === 11 && yearEndForecast\)/);
  assert.match(profile, /isMoneyProtectionEnabled\(currentProfile\)[\s\S]*ensureProfileMoneyAccess\(\)/);
  assert.match(profile, /Это ориентир, а не расчетный лист/);
});
