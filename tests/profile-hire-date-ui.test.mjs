import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("profile hides months before hiring, keeps the hire month, and leaves saved timesheets untouched", {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const dbSource = await readFile(new URL("../js/db.js", import.meta.url), "utf8");
  const names = [...dbSource.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match => match[1]);
  const mock = names.map(name => `export async function ${name}(...args) {
    if ('${name}' === 'getMyProfile') return { user_id:'hire-test', role:'owner', display_name:'Тестовый сотрудник',
      position:'egais_operator', gender:'male', branch:'odyssey', employment_date:'2026-08-03', weekly_hours:40, oklad:60000 };
    if ('${name}' === 'listMyTimesheetsByYear') return structuredClone(window.fixture.rows.filter(row => row.year === args[0]));
    if (/^(delete|save|update|upsert).*Timesheet/.test('${name}')) window.fixture.writes++;
    if ('${name}'.startsWith('list') || '${name}'.startsWith('managedList')) return [];
    return null;
  }`).join("\n");
  await context.addInitScript(() => {
    localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "hire-test" } }));
    const row = (year, month, beforeHireDays, net) => {
      const length = new Date(year, month + 1, 0).getDate();
      return { year, month, payload: { v: 5, year, month, dayHours: new Array(length).fill(0),
        nightHours: new Array(length).fill(0),
        leaveType: Array.from({ length }, (_, i) => i < beforeHireDays ? "not_employed" : null),
        paySummary: { actual: { net, confirmedAt: "2026-09-10T10:00:00Z" } },
      } };
    };
    window.fixture = { rows: [
      row(2025, 11, 31, 99000), row(2026, 5, 30, 99000), row(2026, 6, 31, 99000),
      row(2026, 7, 2, 50000), row(2026, 8, 0, 55000), row(2026, 9, 0, 90000),
    ], writes: 0 };
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    const js = body => route.fulfill({ contentType: "text/javascript", body });
    if (url.pathname === "/js/auth.js") return js("export async function getSession(){return {user:{id:'hire-test'}}} export const requireSession=getSession; export async function signOut(){}");
    if (url.pathname === "/js/db.js") return js(mock);
    if (url.pathname === "/js/supabaseClient.js") return js("export const supabase={rpc:async()=>({data:null,error:null})}");
    return route.continue();
  });
  try {
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-09-18T12:00:00+03:00"));
    await page.goto(base + "/profile.html");
    const list = page.locator("#timesheetsList");
    await list.locator('a[href="table.html?year=2026&month=7"]').waitFor();
    assert.deepEqual(await list.locator("a").evaluateAll(anchors => anchors.map(a => a.getAttribute("href"))), [
      "table.html?year=2026&month=7", "table.html?year=2026&month=8",
    ]);
    assert.match(await page.locator("#yearNetIncome").textContent(), /105\s*000/);
    const originalName=await page.locator('#displayNameInput').inputValue();
    await page.locator('#displayNameInput').fill(originalName+' Тест');
    assert.equal(await page.locator('#displayNameInput').evaluate(node=>node.classList.contains('is-unsaved')),true);
    await page.locator('#displayNameInput').fill(originalName);
    assert.equal(await page.locator('#displayNameInput').evaluate(node=>node.classList.contains('is-unsaved')),false);
    await page.locator("#yearSelect").selectOption("2025");
    await list.getByText("Табели за годы до трудоустройства не отображаются.", { exact: true }).waitFor();
    assert.equal(await list.locator("a").count(), 0);
    assert.deepEqual(await page.evaluate(() => [window.fixture.rows.length, window.fixture.rows[3].payload.leaveType[1], window.fixture.writes]),
      [6, "not_employed", 0]);
  } finally { await context.close(); await browser.close(); }
});
