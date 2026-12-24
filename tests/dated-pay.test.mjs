import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDatedPay, hydrateDatedPay, datedPayPortion } from '../js/features/datedPay.js';
import { computeSalary, computePaymentSplit } from '../js/calc.js';
import { calculateBudgetPayments, salaryAmount } from '../js/features/budgetSalary.js';
import { getMonthlyForecastRates } from '../js/yearEndReserve.js';

const profile = { tax_rate: .13 };
const make = () => ({ year: 2026, month: 11, dayHours: Array(31).fill(0), nightHours: Array(31).fill(0), leaveType: Array(31).fill(null),
  isHoliday: Array(31).fill(false), isTransferredOff: Array(31).fill(false), isShortDay: Array(31).fill(false),
  payPeriods: [{ from: '2026-12-01', through: '2026-12-20', oklad: 40390, hazardRate: .04, position: 'loader', branch: 'chateau_alvisa', gender: 'male', weekly_hours: 40 },
    { from: '2026-12-21', through: '2026-12-31', oklad: 56000, hazardRate: 0, position: 'egais_operator', branch: 'contract_odyssey', gender: 'male', weekly_hours: 40 }] });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

test('December 21 transfer prices only the hours of each period; loader hazard stops on the transfer date', () => {
  const p = make(); p.dayHours[9] = 11; p.dayHours[21] = 11;
  const old = computeSalary({ oklad: 42005.6, normHours: 184, workedHours: 11, nightHours: 0, taxRate: .13 }).result;
  const next = computeSalary({ oklad: 56000, normHours: 184, workedHours: 11, nightHours: 0, taxRate: .13 }).result;
  const r = calculateDatedPay(p, profile);
  close(r.net, old.net + next.net); close(r.gross, old.gross + next.gross);
  close(r.advance, computePaymentSplit({ netTotal: old.net, effectiveOklad: 42005.6, monthNorm: 184, firstHalfDayHours: 11, firstHalfNightHours: 0, taxRate: .13 }).advance);
  close(r.advance + r.remaining, r.net); assert.equal(r.payPeriods[0].workedHours, 11); assert.equal(r.payPeriods[1].workedHours, 11);
});

test('night from Dec 20 to Dec 21 splits by calendar-date hours, not the day on which the page is opened', () => {
  const p = make(); p.dayHours[19] = 2; p.nightHours[19] = 2; p.dayHours[20] = 2; p.nightHours[20] = 5;
  const r = calculateDatedPay(p, { tax_rate: 0 });
  const head = datedPayPortion(p, 19, 2, 2, 0), tail = datedPayPortion(p, 20, 2, 5, 0);
  close(r.net, head.net + tail.net); assert.equal(r.workedHours, 11); assert.equal(r.workedNightHours, 7);
  assert.equal(head.period.oklad, 40390); assert.equal(tail.period.oklad, 56000); close(r.tax, 0);
});

test('holiday tariff extra and absences use the applicable period without doubling the bonus', () => {
  const p = make(); p.isHoliday[20] = true; p.dayHours[20] = 11; p.dayHours[21] = 8; p.leaveType[21] = 'edu_paid';
  const r = calculateDatedPay(p, profile);
  const expected = computeSalary({ oklad: 56000, normHours: 176, workedHours: 11, nightHours: 0, taxRate: .13 }).result;
  const extra = 56000 / 176 * 11;
  close(r.net, expected.net + extra * .87); close(r.holidayExtraGross, extra); assert.equal(r.workedHours, 11);
  close(r.monthNorm - r.personalNorm, 8);
  const empty = calculateDatedPay(make(), profile); close(empty.net, 0); close(empty.advance, 0);
});

test('future month overrides an already-created old salary snapshot; confirmed payments retain priority', () => {
  const p = make(); p.payPeriods = [{ ...p.payPeriods[1], from: '2026-12-01' }];
  p.moneySnapshot = { okladSnapshot: 40390, hazardRateSnapshot: .04 }; p.dayHours[0] = 8;
  p.paySummary = { calculated: { advance: 1, remaining: 2 } };
  const r = calculateBudgetPayments(p, profile);
  close(r.net, computeSalary({ oklad: 56000, normHours: 184, workedHours: 8, nightHours: 0, taxRate: .13 }).result.net);
  assert.equal(salaryAmount(p, 'advance', r), Math.round(r.advance * 100));
  p.paySummary.actual = { confirmedAt: '2026-12-30T12:00:00Z', advance: 12000 };
  assert.equal(salaryAmount(p, 'advance', r), 1200000);
  p.paySummary.calculated = r;
  close(getMonthlyForecastRates(p, profile).baseHourlyGross, 56000 / 184);
  assert.equal(getMonthlyForecastRates(p, profile).rateSource, 'dated-periods');
});

test('per-branch calendars and reduced norms are loaded once, not guessed from the new branch for the whole month', async () => {
  const p = make(), calls = [];
  const loaded = await hydrateDatedPay(p, 2026, 11, async (_y, _m, { branch }) => {
    calls.push(branch); const marks = { isHoliday: Array(31).fill(false), isTransferredOff: Array(31).fill(false), isShortDay: Array(31).fill(false) };
    if (branch === 'chateau_alvisa') marks.isHoliday[14] = true;
    return marks;
  });
  assert.deepEqual(calls, ['chateau_alvisa', 'contract_odyssey']); assert.equal(loaded.isHoliday[14], true);
  assert.equal(loaded.isHoliday[21], false); assert.equal(p.isHoliday[14], false);
  p.payPeriods[0].gender = 'female'; p.payPeriods[0].weekly_hours = 36;
  const norm = calculateDatedPay(p, profile);
  close(norm.payPeriods[0].monthNorm, 165.6); close(norm.payPeriods[1].monthNorm, 184);
});

test('invalid period coverage or nonfinite money is not replaced with the current profile salary', () => {
  const p = make(); p.payPeriods[0].through = '2026-12-19'; assert.equal(calculateDatedPay(p, profile), null);
  p.payPeriods[0].through = '2026-12-21'; assert.equal(calculateDatedPay(p, profile), null);
  p.payPeriods[0].through = '2026-12-20'; p.payPeriods[1].oklad = Infinity; assert.equal(calculateDatedPay(p, profile), null);
  assert.equal(calculateDatedPay({ ...make(), payPeriods: [] }, profile), null);
});
