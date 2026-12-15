import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { hasRecordedPaidLeavePayment } from "../js/features/paidLeavePayments.js";
import { paymentCountdown } from "../js/features/paymentTime.js";
import { recordPageTiming, performanceBatch } from "../js/performanceTelemetry.js";
import { estimateYearEndReserve } from "../js/yearEndReserve.js";

const read = file => readFile(new URL("../" + file, import.meta.url), "utf8");
const fn = (source, name) => {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\nfunction ", start + 1);
  return source.slice(start, end < 0 ? undefined : end);
};

test("zero is an explicit no-payment month, not an unknown vacation amount", () => {
  for (const value of [0, "0", 12000]) assert.equal(hasRecordedPaidLeavePayment({ paidLeaveNet: value }), true);
  for (const value of [null, undefined, "", "bad", -1]) assert.equal(hasRecordedPaidLeavePayment({ paidLeaveNet: value }), false);
});

test("personal countdown uses the budget's 13:00 Moscow target, including payday morning", async () => {
  const source = await read("js/table.js");
  const node = () => ({ textContent: "", classList: { toggle() {}, remove() {} } });
  const context = vm.createContext({ paymentCountdown, paymentCountdownCard: node(), paymentCountdownValue: node(), paymentCountdownHint: node(),
    moscowDay: () => new Date(2026, 11, 25), startOfLocalDay: date => new Date(date.getFullYear(), date.getMonth(), date.getDate()),
    paymentTypeLabel: () => "Аванс", formatPaymentDate: () => "25.12" });
  vm.runInContext(fn(source, "renderPaymentCountdown"), context);
  const payment = { type: "advance", rawDate: new Date(2026, 11, 25), paymentDate: new Date(2026, 11, 25) };
  context.renderPaymentCountdown(payment, new Date("2026-12-25T12:59:59+03:00"));
  assert.equal(context.paymentCountdownValue.textContent, "00:00:01");
  context.renderPaymentCountdown(payment, new Date("2026-12-25T13:00:00+03:00"));
  assert.equal(context.paymentCountdownValue.textContent, "Ожидайте выплату сегодня");
});

test("January 120 calendar hours minus five sick weekdays gives 80 individual and +40 worked overtime", async () => {
  const source = await read("js/profile.js");
  const context = vm.createContext({ hasDatedPay: () => false, resolveBaseDayHoursForPayload: () => 8, normalizeLeaveTypeLegacy: x => x,
    SHORT_DAY_REDUCTION_HOURS: 1, DISMISSED_LEAVE_TYPE: "dismissed" });
  for (const name of ["safeNum", "sum", "isWeekendByIndex", "getPayloadNormHoursForDay", "computeMonthOvertimeSigned"]) vm.runInContext(fn(source, name), context);
  const payload = { year: 2026, month: 0, isHoliday: Array.from({ length: 31 }, (_, i) => i < 9),
    dayHours: [120], nightHours: [], leaveType: Array.from({ length: 31 }, (_, i) => i >= 11 && i <= 15 ? "sick" : null) };
  assert.equal(context.computeMonthOvertimeSigned(payload), 40);
  assert.equal(estimateYearEndReserve([{ overtimeBalanceHours: 40, compensatoryLeaveHours: 40 }]).yearBalanceHours, 40);
  assert.doesNotMatch(source, /yearBalanceSigned - yearAdjustmentHours/);
});

test("telemetry whitelists only phase, bounded duration, outcome, route and coarse device", () => {
  recordPageTiming("api", 1000);
  recordPageTiming("api", 3500);
  recordPageTiming("render", Infinity);
  recordPageTiming("salary=50000", 400);
  recordPageTiming("data", 999999, "failed");
  const batch = performanceBatch("/table.html", true);
  assert.equal(batch.p_device, "mobile");
  assert.deepEqual(batch.p_samples, [{ phase: "api", ms: 3500, outcome: "ok" }, { phase: "data", ms: 120000, outcome: "failed" }]);
  assert.equal(performanceBatch("/table.html?name=employee", false), null);
  assert.equal(performanceBatch("/login.html", false), null);
  assert.doesNotMatch(JSON.stringify(batch), /user_id|name|email|salary|50000/);
});

test("performance RPC is aggregate-only, bounded, owner-readable and rejects arbitrary fields", { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  const user = "00000000-0000-0000-0000-000000000001";
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function is_owner() returns boolean language sql stable as $$ select current_setting('request.jwt.claim.owner',true) = 'true' $$;`);
    const sql = await read("supabase-sql/087_page_performance.sql");
    await db.exec(sql); await db.exec(sql);
    await assert.rejects(db.exec(`select report_page_performance('table','mobile','[]')`), /AUTH_REQUIRED/);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false); select set_config('request.jwt.claim.owner','false',false);`);
    await assert.rejects(db.exec("select * from page_performance_daily"), /permission denied/);
    await assert.rejects(db.exec("select * from owner_page_performance()"), /OWNER_REQUIRED/);
    await db.exec(`select report_page_performance('table','mobile','[{"phase":"data","ms":4500,"outcome":"ok"}]');`);
    await assert.rejects(db.exec(`select report_page_performance('table','mobile','[{"phase":"data","ms":4500,"outcome":"ok","name":"private"}]')`), /INVALID_PERFORMANCE_SAMPLE/);
    await assert.rejects(db.exec(`select report_page_performance('table?uid=private','mobile','[]')`), /INVALID_PERFORMANCE_BATCH/);
    await db.exec("select set_config('request.jwt.claim.owner','true',false)");
    const rows = (await db.query("select * from owner_page_performance()")).rows;
    assert.equal(rows[0].samples, 1);
    assert.equal(Number(rows[0].avg_ms), 4500);
    assert.equal(rows[0].slow_samples, 1);
    await db.exec("reset role");
    const columns = (await db.query("select column_name from information_schema.columns where table_name='page_performance_daily'")).rows.map(x => x.column_name);
    assert.equal(columns.includes("user_id"), false);
    assert.equal(columns.includes("context"), false);
    await db.exec("insert into page_performance_daily values(current_date-20,'admin','ready','desktop','ok',1,20,20,0)");
    await db.exec(`select report_page_performance('table','mobile','[]')`);
    assert.equal((await db.query("select count(*) n from page_performance_daily where day<current_date-13")).rows[0].n, 0);
  } finally { await db.close(); }
});
