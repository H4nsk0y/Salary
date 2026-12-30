import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { computePaymentSplit, firstHalfPayableHours } from '../js/calc.js';
import { calculateBudgetPayments, salaryAmount } from '../js/features/budgetSalary.js';
import { calculateDatedPay } from '../js/features/datedPay.js';
import { explainPayment } from '../js/features/paymentExplanations.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const make = () => ({ year: 2027, month: 0, dayHours: Array(31).fill(0), nightHours: Array(31).fill(0),
  leaveType: Array(31).fill(null), isHoliday: Array.from({ length: 31 }, (_, i) => i < 8),
  isTransferredOff: Array(31).fill(false), isShortDay: Array(31).fill(false),
  moneySnapshot: { okladSnapshot: 30000, hazardRateSnapshot: 0 },
  normSnapshot: { baseDayHours: 8, weeklyHours: 40 } });
const profile = { oklad: 30000, weekly_hours: 40, gender: 'male', branch: 'chateau_alvisa', tax_rate: .13 };

test('January memo: 30000 / 120 * 40 gives 10000 before tax and 8700 after 13%', () => {
  const p = make(); for (let i = 10; i < 15; i++) p.dayHours[i] = 8;
  const hours = firstHalfPayableHours(p);
  assert.deepEqual(hours, { firstHalfDayHours: 40, firstHalfNightHours: 0 });
  const split = taxRate => computePaymentSplit({ netTotal: 30000, effectiveOklad: 30000, monthNorm: 120, ...hours, taxRate });
  close(split(0).advance, 10000); close(split(.13).advance, 8700);
  close(split(.13).advance + split(.13).remaining, 30000);
  close(calculateBudgetPayments(p, profile).advance, 8700);
});

test('January excludes both ordinary and night portions of holiday shifts from the advance only', () => {
  const p = make(); p.dayHours[5] = 2; p.nightHours[5] = 2; p.dayHours[6] = 2; p.nightHours[6] = 5;
  p.dayHours[8] = 2; p.nightHours[8] = 2; p.dayHours[9] = 2; p.nightHours[9] = 5;
  const hours = firstHalfPayableHours(p);
  assert.deepEqual(hours, { firstHalfDayHours: 4, firstHalfNightHours: 7 });
  const split = computePaymentSplit({ netTotal: 50000, effectiveOklad: 50000, monthNorm: 120, ...hours, taxRate: .13 });
  close(split.advance, 5002.5); close(split.remaining, 44997.5);
});

test('only holiday work means a zero January advance, while the full monthly payment remains', () => {
  const p = make(); p.dayHours[2] = 11;
  const january = calculateBudgetPayments(p, profile);
  close(january.advance, 0); assert.ok(january.remaining > 0);
  const ordinary = calculateBudgetPayments({ ...p, month: 2 }, profile);
  assert.ok(ordinary.advance > 0);
});

test('other months preserve the old rule and January transfer days are not mistaken for holidays', () => {
  const p = make(); p.dayHours[0] = 8; p.dayHours[8] = 8; p.isTransferredOff[8] = true;
  assert.deepEqual(firstHalfPayableHours(p), { firstHalfDayHours: 8, firstHalfNightHours: 0 });
  for (const month of [1, 5, 11]) assert.deepEqual(firstHalfPayableHours({ ...p, month }), { firstHalfDayHours: 16, firstHalfNightHours: 0 });
});

test('15th is included and 16th is excluded; missing or invalid values do not create advance hours', () => {
  const p = make(); p.dayHours[14] = 8; p.dayHours[15] = 11;
  p.dayHours[10] = -1; p.nightHours[11] = NaN; p.dayHours[12] = Infinity;
  assert.deepEqual(firstHalfPayableHours(p), { firstHalfDayHours: 8, firstHalfNightHours: 0 });
  assert.deepEqual(firstHalfPayableHours(), { firstHalfDayHours: 0, firstHalfNightHours: 0 });
});

test('reduced weekly norms remain applicable; 120 is not hardcoded for every employee', () => {
  const p = make(); p.normSnapshot = { weeklyHours: 35, baseDayHours: 7 };
  p.dayHours[10] = 7;
  close(calculateBudgetPayments(p, { ...profile, weekly_hours: 35 }).advance, 30000 / 105 * 7 * .87);
});

test('dated salary periods use the same January rule without losing holiday wages', () => {
  const p = make(); p.sharedMarksSource = 'personal'; p.dayHours[2] = 11; p.dayHours[11] = 8;
  p.payPeriods = [
    { from: '2027-01-01', through: '2027-01-10', oklad: 30000, hazardRate: 0, weekly_hours: 40 },
    { from: '2027-01-11', through: '2027-01-31', oklad: 36000, hazardRate: 0, weekly_hours: 40 },
  ];
  const result = calculateDatedPay(p, profile);
  close(result.advance, 36000 / 120 * 8 * .87);
  close(result.net, (30000 / 120 * 11 * 2.35 + 36000 / 120 * 8 * 1.35) * .87);
  close(result.remaining + result.advance, result.net);
  close(calculateBudgetPayments(p, profile).advance, result.advance);
});

test('budget recomputes holiday forecasts but keeps confirmed January payments', () => {
  const p = make(); p.dayHours[0] = 11; p.dayHours[10] = 8;
  p.paySummary = { calculated: { advance: 99999 } };
  const fallback = calculateBudgetPayments(p, profile);
  assert.equal(salaryAmount(p, 'advance', fallback), 174000);
  p.paySummary.actual = { confirmedAt: '2027-01-25T10:00:00Z', advance: 1800 };
  assert.equal(salaryAmount(p, 'advance', fallback), 180000);
});

test('personal table delegates its January advance to the same shared helper', async () => {
  const source = await readFile(new URL('../js/table.js', import.meta.url), 'utf8');
  assert.match(source, /firstHalfPayableHours\(\{ month, dayHours, nightHours, isHoliday \}\)/);
});

test('January payment explanations name deferred holiday shifts without changing other months', () => {
  const january = explainPayment('advancePay', { month: 0, calculated: { advance: 8700 }, firstHalfDay: 40, firstHalfNight: 0 });
  assert.match(january.message, /праздничные смены целиком/);
  assert.match(january.detail, /без праздничных смен: 40 дневных и 0 ночных/);
  assert.doesNotMatch(explainPayment('advancePay', { month: 1 }).message, /праздничные смены целиком/);
});
