import assert from "node:assert/strict";
import test from "node:test";
import { getWeeklyHoursByProfile, getBaseDayHoursByProfile, normalizeNormSnapshot, normalizeWeeklyHours } from "../js/features/timesheetValues.js";

test("female Chateau norm is 36 hours; explicit 35 remains the higher priority reduction", () => {
  const female = { gender: "female", branch: "chateau_alvisa", weekly_hours: 40 };
  assert.equal(getWeeklyHoursByProfile(female), 36);
  assert.equal(getBaseDayHoursByProfile(female), 7.2);
  assert.equal(getWeeklyHoursByProfile({ ...female, weekly_hours: 35 }), 35);
  assert.equal(getBaseDayHoursByProfile({ ...female, weekly_hours: 35 }), 7);
  assert.equal(getWeeklyHoursByProfile({ ...female, gender: "male" }), 40);
  assert.equal(getWeeklyHoursByProfile({ ...female, branch: "alvisa_beverage" }), 40);
  assert.equal(normalizeNormSnapshot({ baseDayHours: 7.2, weeklyHours: 36 }).weeklyHours, 36);
});
test('explicit 36-hour norm works for any branch and gender without losing snapshot values', () => {
  assert.equal(normalizeWeeklyHours('36'), 36);
  assert.equal(normalizeWeeklyHours(34), null);
  for (const gender of ['male', 'female']) for (const branch of ['chateau_alvisa', 'contract_odyssey', 'alvisa_beverage']) {
    assert.equal(getWeeklyHoursByProfile({ gender, branch, weekly_hours: 36 }), 36);
    assert.equal(getBaseDayHoursByProfile({ gender, branch, weekly_hours: 36 }), 7.2);
    assert.equal(getBaseDayHoursByProfile({ gender, branch, weekly_hours: 35 }), 7);
  }
});
