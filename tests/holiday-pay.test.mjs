import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSalary, computeHolidayExtraGross } from '../js/calc.js';
import { calculateBudgetPayments, salaryAmount } from '../js/features/budgetSalary.js';
import { calculateDatedPay } from '../js/features/datedPay.js';
import { buildMotivationShifts } from '../js/features/shiftMotivation.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const fixture = () => {
  const p = { year: 2026, month: 10, dayHours: Array(30).fill(0), nightHours: Array(30).fill(0), leaveType: Array(30).fill(null),
    isHoliday: Array(30).fill(false), isTransferredOff: Array(30).fill(false), isShortDay: Array(30).fill(false),
    moneySnapshot: { okladSnapshot: 67200, effectiveOkladSnapshot: 67200, hazardRateSnapshot: 0 },
    normSnapshot: { baseDayHours: 8, weeklyHours: 40 } };
  p.isHoliday[3] = true; p.isShortDay[2] = true; p.dayHours[3] = 2; p.nightHours[3] = 5;
  for (let i = 10; i < 25; i++) p.dayHours[i] = 11;
  for (const i of [0, 1, 2, 4, 5]) p.nightHours[i] = 7;
  p.nightHours[6] = 2;
  return p;
};

test('209 paid hours, 42 night hours and 7 holiday hours receive only an extra holiday tariff', () => {
  const base = computeSalary({ oklad: 67200, normHours: 159, workedHours: 209, nightHours: 42, taxRate: .13 }).result;
  const extra = computeHolidayExtraGross(67200 / 159, 7);
  const net = base.net + extra * .87;
  assert.equal(Number(net.toFixed(2)), 112497.24);
  close(extra, 2958.490566037736);
  close(base.bonus, 67200 / 159 * 209 * .35);
  close(base.nightExtra, 67200 / 159 * 42 * .4);
  const payload = fixture(), before = structuredClone(payload);
  const split = calculateBudgetPayments(payload, { tax_rate: .13 });
  close(split.advance + split.remaining, net);
  const dated = calculateDatedPay({ ...payload, payPeriods: [{ from: '2026-11-01', through: '2026-11-30',
    oklad: 67200, hazardRate: 0, gender: 'male', weekly_hours: 40 }] }, { tax_rate: .13 });
  close(dated.net, net); close(dated.monthNorm, 159); close(dated.holidayExtraGross, extra);
  close(dated.bonusGross, base.bonus); close(dated.nightExtraGross, base.nightExtra);
  assert.deepEqual(payload, before);
});

test('budget reprices old holiday estimates but never overwrites a confirmed actual payment', () => {
  const p = fixture(); p.paySummary = { calculated: { advance: 1, remaining: 999999 } };
  const split = calculateBudgetPayments(p, { tax_rate: .13 });
  assert.equal(salaryAmount(p, 'remaining', split), Math.round(split.remaining * 100));
  p.paySummary.actual = { confirmedAt: '2026-12-10T12:00:00Z', remaining: 66413.94 };
  assert.equal(salaryAmount(p, 'remaining', split), 6641394);
  assert.equal(p.paySummary.calculated.remaining, 999999);
});

test('holiday shift motivation agrees with the dated and non-dated monthly calculation', () => {
  const p = fixture(); p.dayHours.fill(0); p.nightHours.fill(0); p.dayHours[3] = 11;
  const profile = { oklad: 67200, tax_rate: .13 };
  const split = calculateBudgetPayments(p, profile);
  const [shift] = buildMotivationShifts([{ year: p.year, month: p.month, payload: p }], profile);
  close(shift.total, split.advance + split.remaining);
  p.payPeriods = [{ from: '2026-11-01', through: '2026-11-30', oklad: 67200, hazardRate: 0, gender: 'male', weekly_hours: 40 }];
  const [dated] = buildMotivationShifts([{ year: p.year, month: p.month, payload: p }], profile);
  close(dated.total, calculateDatedPay(p, profile).net);
});

test('zero holiday hours and different tax rates keep ordinary bonus and night pay unchanged', () => {
  for (const taxRate of [0, .13, .2]) {
    const r = computeSalary({ oklad: 50000, normHours: 160, workedHours: 11, nightHours: 7, taxRate }).result;
    close(computeHolidayExtraGross(50000 / 160, 0), 0);
    close(r.net + computeHolidayExtraGross(50000 / 160, 11) * (1 - taxRate),
      (50000 / 160 * (11 * 2 + 11 * .35 + 7 * .4)) * (1 - taxRate));
  }
});
