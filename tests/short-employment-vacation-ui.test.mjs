import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("personal timesheet and profile estimate vacation pay from six confirmed months since mid-month hire", {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", reducedMotion: "reduce" });
  const dbSource = await readFile(new URL("../js/db.js", import.meta.url), "utf8");
  const names = [...dbSource.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match => match[1]);
  const mock = names.map(name => `export async function ${name}(...args) {
    if ('${name}' === 'getMyProfile') return { user_id:'vacation-test', role:'owner', display_name:'Тестовый сотрудник',
      position:'egais_operator', gender:'male', branch:'chateau_alvisa', employment_date:'2026-06-16', weekly_hours:40, oklad:60000 };
    if ('${name}' === 'listMyTimesheetsBefore') return structuredClone(window.fixture.history);
    if ('${name}' === 'loadTimesheet') return args[0] === 2026 && args[1] === 11 ? structuredClone(window.fixture.payload) : null;
    if ('${name}'.startsWith('list') || '${name}'.startsWith('managedList')) return [];
    return null;
  }`).join("\n");
  await context.addInitScript(() => {
    localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "vacation-test" } }));
    const history = Array.from({ length: 7 }, (_, index) => ({
      year: 2026, month: index + 4,
      payload: { paySummary: { actual: {
        net: index === 0 ? 90000 : index === 1 ? 25000 : 50000,
        confirmedAt: "2026-12-01T10:00:00Z",
      } } },
    }));
    window.fixture = { history, payload: { v: 5, year: 2026, month: 11,
      dayHours: new Array(31).fill(0), nightHours: new Array(31).fill(0),
      leaveType: Array.from({ length: 31 }, (_, i) => i >= 19 && i <= 21 ? "vac_paid" : null),
      paySummary: { actual: { paidLeaveNet: null } },
    } };
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    const js = body => route.fulfill({ contentType: "text/javascript", body });
    if (url.pathname === "/js/auth.js") return js("export async function getSession(){return {user:{id:'vacation-test'}}} export const requireSession=getSession; export async function signOut(){}");
    if (url.pathname === "/js/db.js") return js(mock);
    if (url.pathname === "/js/supabaseClient.js") return js("export const supabase={rpc:async()=>({data:null,error:null})}");
    return route.continue();
  });
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-18T12:00:00+03:00"));
    const expected = 275000 / (5.5 * 29.3) * 3;
    await page.goto(base + "/table.html?year=2026&month=11");
    await page.waitForFunction(() => document.querySelector("#vacationPayEstimateHint")?.textContent.includes("с даты приёма"));
    const amount = Number(await page.locator("#vacationPayEstimate").getAttribute("data-value"));
    assert.ok(Math.abs(amount - expected) < 1e-8);

    await page.goto(base + "/profile.html");
    await page.locator("#alvisaPageLoader").waitFor({ state: "detached" });
    await page.locator("#vacationStartInput").fill("2026-12-20");
    await page.locator("#vacationDaysInput").fill("3");
    await page.locator("#vacationCalculateBtn").click();
    await page.waitForFunction(() => document.querySelector("#vacationPayResult")?.textContent.includes("с даты приёма"));
    const formatted = (await page.locator("#vacationPayResult").textContent()).split("·")[0];
    assert.ok(Math.abs(Number(formatted.replace(/[^\d,]/g, "").replace(",", ".")) - expected) < 1);
    await page.evaluate(() => { window.fixture.history.pop(); });
    await page.locator("#vacationCalculateBtn").click();
    await page.waitForFunction(() => document.querySelector("#vacationPayResult")?.textContent.includes("5/6"));
  } finally { await context.close(); await browser.close(); }
});
