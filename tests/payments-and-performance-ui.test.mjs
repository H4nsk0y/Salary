import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const enabled = Boolean(process.env.PLAYWRIGHT_MODULE && process.env.BUDGET_BASE_URL);
test("real personal timesheet keeps a no-payment month separate and counts down to 13:00 Moscow", { skip: !enabled }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block", timezoneId: "America/Los_Angeles" });
  const dbSource = await readFile(new URL("../js/db.js", import.meta.url), "utf8");
  const names = [...dbSource.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(x => x[1]);
  const mock = names.map(name => `export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'payments-test',role:'owner',display_name:'Тестовый сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2023-01-01',weekly_hours:40,oklad:60000};
    if('${name}'==='loadTimesheet')return args[0]===2026&&args[1]===11?structuredClone(window.fixture.payload):null;
    if('${name}'==='saveTimesheet'){window.fixture.saved=structuredClone(args[2]);window.fixture.payload=structuredClone(args[2]);return;}
    if('${name}'==='reportPagePerformance'){window.fixture.metrics=structuredClone(args[0]);return;}
    if('${name}'.startsWith('list')||'${name}'.startsWith('managedList')||'${name}'==='managedLoadTimesheets')return [];
    return null;}`).join('\n');
  await context.addInitScript(() => {
    localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "payments-test" } }));
    window.fixture = { payload: { v: 5, year: 2026, month: 11, dayHours: new Array(31).fill(0), nightHours: new Array(31).fill(0),
      leaveType: Array.from({ length: 31 }, (_, i) => i < 3 ? "vac_paid" : null), paySummary: { actual: { paidLeaveNet: null } } }, novemberPayment: 18000 };
  });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    const js = body => route.fulfill({ contentType: "text/javascript", body });
    if (url.pathname === "/js/auth.js") return js("export async function getSession(){return {user:{id:'payments-test'}}} export const requireSession=getSession; export async function signOut(){}");
    if (url.pathname === "/js/db.js") return js(mock);
    if (url.pathname === "/js/supabaseClient.js") return js("export const supabase={rpc:async()=>({data:null,error:null})}");
    return route.continue();
  });
  try {
    const page = await context.newPage();
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-25T12:00:00+03:00"));
    await page.goto(base + "/table.html?year=2026&month=11");
    await page.waitForFunction(() => /01:00:00/.test(document.querySelector("#paymentCountdownValue").textContent));
    await page.locator("#alvisaPageLoader").waitFor({ state: "detached" });
    assert.match(await page.locator("#paymentCountdownHint").textContent(), /13:00 МСК/);
    await page.locator("#noPaidLeavePayment").evaluate(el => {
      for (let parent = el.parentElement; parent; parent = parent.parentElement) if (parent.tagName === "DETAILS") parent.open = true;
    });
    await page.locator("#noPaidLeavePayment").check();
    await page.waitForFunction(() => window.fixture.saved?.paySummary?.actual?.paidLeaveNet === 0);
    assert.equal(await page.locator("#actualPaidLeaveNetInput").inputValue(), "0");
    assert.equal(await page.locator("#actualPaidLeaveNetInput").getAttribute("readonly"), "");
    assert.equal(await page.locator("#vacationPayEstimate").textContent(), "Без выплаты");
    assert.doesNotMatch(await page.locator("#payWarningsBox").textContent(), /сумма выплаты не указана|Дни ОТ/);
    assert.equal(await page.evaluate(() => window.fixture.novemberPayment), 18000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#noPaidLeavePayment").scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-no-leave-payment-390.png" });
    await page.locator("#noPaidLeavePayment").uncheck();
    await page.locator("#actualPaidLeaveNetInput").fill("2500");
    await page.waitForFunction(() => window.fixture.saved?.paySummary?.actual?.paidLeaveNet === 2500);
    await page.waitForFunction(() => !!window.fixture.metrics);
    const metrics = await page.evaluate(() => window.fixture.metrics);
    assert.deepEqual(Object.keys(metrics).sort(), ["p_device", "p_page", "p_samples"]);
    assert.equal(metrics.p_page, "table");
    assert.ok(metrics.p_samples.some(row => row.phase === "data"));
    assert.ok(metrics.p_samples.some(row => row.phase === "render"));
    for (const row of metrics.p_samples) assert.deepEqual(Object.keys(row).sort(), ["ms", "outcome", "phase"]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); await browser.close(); }
});

test("owner performance summary is compact and works on desktop and phone", { skip: !enabled }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ serviceWorkers: "block" });
  const html = (await readFile(new URL("../owner-analytics.html", import.meta.url), "utf8")).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === "/owner-analytics.html") return route.fulfill({ contentType: "text/html", body: html });
    if (url.pathname === "/js/db.js") return route.fulfill({ contentType: "text/javascript", body: "export async function ownerPagePerformance(){return [{page:'admin',phase:'render',device:'mobile',outcome:'ok',samples:10,avg_ms:750,max_ms:3500,slow_samples:1}]}" });
    return route.continue();
  });
  try {
    const page = await context.newPage();
    await page.goto(base + "/owner-analytics.html");
    await page.evaluate(async () => {
      document.getElementById("alvisaPageLoader")?.remove(); document.body.classList.add("is-loaded");
      const { loadOwnerPerformance } = await import("/js/features/ownerPerformance.js"); await loadOwnerPerformance();
    });
    assert.match(await page.locator("#performanceRows").textContent(), /Отрисовка табеля.*0.75 с.*3.50 с.*10%/);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    }
    await page.locator("#performanceTitle").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-performance-390.png" });
  } finally { await context.close(); await browser.close(); }
});
