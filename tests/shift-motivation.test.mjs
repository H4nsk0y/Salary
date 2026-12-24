import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMotivationShifts, motivationDate, motivationState } from '../js/features/shiftMotivation.js';
import { computeSalary } from '../js/calc.js';

const profile = { oklad: 60000, tax_rate: .13, weekly_hours: 40 };
function month(year = 2026, m = 10) {
  const length = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  return { year, month: m, payload: Object.fromEntries(['dayHours', 'nightHours', 'leaveType', 'isHoliday', 'isTransferredOff', 'isShortDay'].map(key => [key, Array(length).fill(key.endsWith('Hours') ? 0 : false)])) };
}
function put(row, day, d, n = 0) { row.payload.dayHours[day - 1] = d; row.payload.nightHours[day - 1] = n; return row; }
const at = value => Date.parse(value + '+03:00');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

test('day shift: wait, start, half and fixed finish use 11 paid hours across 12 clock hours', () => {
  const shifts = buildMotivationShifts([put(month(), 23, 11)], profile);
  const expected = computeSalary({ oklad: 60000, normHours: 168, workedHours: 11, nightHours: 0, taxRate: .13 }).result.net;
  assert.equal(motivationState(shifts, at('2026-11-23T07:59:59')).status, 'waiting');
  close(motivationState(shifts, at('2026-11-23T08:00:00')).amount, 0);
  close(motivationState(shifts, at('2026-11-23T14:00:00')).amount, expected / 2);
  close(motivationState(shifts, at('2026-11-23T20:00:00')).amount, expected);
  close(motivationState(shifts, at('2026-11-23T23:59:00')).amount, expected);
});

test('8 hours in the timesheet use the 08:00–17:00 schedule and pay only 8 hours', () => {
  const shifts = buildMotivationShifts([put(month(), 23, 8)], profile);
  const expected = computeSalary({ oklad: 60000, normHours: 168, workedHours: 8, nightHours: 0, taxRate: .13 }).result.net;
  assert.equal(shifts[0].hours, 8);
  assert.equal(shifts[0].start, at('2026-11-23T08:00:00'));
  assert.equal(shifts[0].end, at('2026-11-23T17:00:00'));
  close(motivationState(shifts, at('2026-11-23T12:30:00')).amount, expected / 2);
  assert.equal(motivationState(shifts, at('2026-11-23T16:59:59')).status, 'active');
  assert.equal(motivationState(shifts, at('2026-11-23T17:00:00')).status, 'finished');
  close(motivationState(shifts, at('2026-11-23T18:00:00')).amount, expected);
});

test('other standard and fractional day shifts use their configured or recorded duration', () => {
  for (const [paid, end] of [[7, '17:00'], ['7,2', '17:00'], [10, '20:00'], ['6,5', '14:30']]) {
    const [shift] = buildMotivationShifts([put(month(), 23, paid)], profile);
    assert.equal(shift.hours, Number(String(paid).replace(',', '.')));
    assert.equal(shift.end, at(`2026-11-23T${end}:00`));
  }
});

test('night crosses midnight without reset; next night starts independently', () => {
  const row = put(put(put(month(), 23, 2, 2), 24, 4, 7), 25, 2, 5);
  const shifts = buildMotivationShifts([row], profile);
  assert.equal(shifts.length, 2);
  assert.notEqual(shifts[0].key, shifts[1].key);
  assert.equal(shifts[0].hours, 11);
  const before = motivationState(shifts, at('2026-11-23T23:59:59'));
  const after = motivationState(shifts, at('2026-11-24T00:00:01'));
  assert.equal(before.shift.key, after.shift.key);
  assert.ok(after.amount > before.amount);
  close(motivationState(shifts, at('2026-11-24T08:00:00')).amount, shifts[0].total);
  assert.equal(motivationState(shifts, at('2026-11-24T19:59:59')).status, 'finished');
  close(motivationState(shifts, at('2026-11-24T20:00:00')).amount, 0);
  close(motivationState(shifts, at('2026-11-25T08:00:00')).amount, shifts[1].total);
});

test('each night portion uses its calendar month, salary snapshot, tax and holiday multiplier', () => {
  const november = put(month(), 30, 2, 2), december = put(month(2026, 11), 1, 2, 5);
  november.payload.moneySnapshot = { effectiveOkladSnapshot: 70000 };
  december.payload.moneySnapshot = { effectiveOkladSnapshot: 80000 };
  december.payload.isHoliday[0] = true;
  const [shift] = buildMotivationShifts([november, december], { ...profile, tax_rate: 0 });
  const head = computeSalary({ oklad: 70000, normHours: 168, workedHours: 4, nightHours: 2, taxRate: 0 }).result.net;
  const tail = computeSalary({ oklad: 80000, normHours: 176, workedHours: 7, nightHours: 5, taxRate: 0 }).result.net;
  close(shift.total, head + tail + 80000 / 176 * 7);
});

test('missing salary, night continuation, calendar and malformed hours do not invent money', () => {
  const row = put(month(), 23, 11);
  assert.equal(buildMotivationShifts([row], {})[0].total, null);
  delete row.payload.isShortDay;
  assert.equal(buildMotivationShifts([row], profile)[0].total, null);
  const night = buildMotivationShifts([put(month(), 23, 2, 2)], profile);
  assert.equal(motivationState(night, at('2026-11-24T04:00:00')).status, 'incomplete');
  assert.equal(motivationState([], at('2026-11-23T12:00:00')).status, 'empty');
  const malformed = put(month(), 23, 'abc');
  assert.equal(buildMotivationShifts([malformed], profile).length, 0);
  const orphan = buildMotivationShifts([put(month(), 1, 2, 5)], profile);
  assert.equal(motivationState(orphan, at('2026-11-01T04:00:00')).status, 'incomplete');
});

test('female 10-hour night and reduced-week snapshot preserve paid hours and absence', () => {
  const row = put(put(month(), 23, 2, 2), 24, 1, 5);
  row.payload.normSnapshot = { baseDayHours: 7.2, weeklyHours: 36 };
  const [shift] = buildMotivationShifts([row], profile);
  assert.equal(shift.hours, 10);
  const expected = computeSalary({ oklad: 60000, normHours: 151.2, workedHours: 10, nightHours: 7, taxRate: .13 }).result.net;
  close(shift.total, expected);
  row.payload.leaveType[22] = 'vac_paid';
  assert.equal(buildMotivationShifts([row], profile).some(item => item.total !== null), false);
});

test('Moscow date and progress are independent of browser timezone and skipped ticks', () => {
  assert.equal(motivationDate(Date.parse('2026-11-23T22:00:00Z')), '2026-11-24');
  const shifts = buildMotivationShifts([put(month(), 23, 11)], profile);
  close(motivationState(shifts, at('2026-11-23T19:00:00')).amount, shifts[0].total * 11 / 12);
});
