import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("profile forecast shows February as -4, historical rates, qualified holidays and preserves the PIN gate", {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async t => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const dbSource = await readFile(new URL("../js/db.js", import.meta.url), "utf8");
  const names = [...dbSource.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(x => x[1]);
  const mock = names.map(name => `export async function ${name}(...args){
    if('${name}'==='getMyProfile')return structuredClone(window.fixture.profile);
    if('${name}'==='listMyTimesheetsByYear')return structuredClone(window.fixture.rows);
    if('${name}'==='getProfilePositionOptions')return {departments:[{key:'egais',label:'ЕГАИС'}],positions:[{department_key:'egais',value:'egais_operator',label:'Оператор ЕГАИС'}]};
    if('${name}'.startsWith('list')||'${name}'.startsWith('ownerList'))return [];
    return null;}`).join('\n');
  try {
    for (const protectedMoney of [false, true]) await t.test(protectedMoney ? "protected forecast requires PIN" : "monthly ledger and separate holiday section", async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
      await context.addInitScript(({ protectedMoney }) => {
        localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "forecast-test" } }));
        const row = (month, salary, norm, worked, leave) => {
          const length = new Date(2026, month + 1, 0).getDate();
          const leaveType = Array.from({ length }, (_, i) => leave && i >= leave.start && i < leave.start + 5 ? leave.type : null);
          const dayHours = new Array(length).fill(0);
          let left = worked;
          for (let i = month === 0 ? 9 : 0; i < length && left > 0; i++) {
            if (leaveType[i]) continue;
            dayHours[i] = Math.min(month === 1 ? 12 : 8, left); left -= dayHours[i];
          }
          return { year: 2026, month, payload: { v: 5, year: 2026, month, dayHours, nightHours: new Array(length).fill(0), leaveType,
            normSnapshot: { baseDayHours: 8, weeklyHours: 40 }, moneySnapshot: { okladSnapshot: salary, effectiveOkladSnapshot: salary },
            paySummary: { calculated: { okladSnapshot: salary, effectiveOkladSnapshot: salary, monthNorm: norm, taxRate: .13, net: 50000, holidayExtraGross: 0 },
              actual: { net: 50000, advance: 20000, remaining: 30000, confirmedAt: "2026-12-01T10:00:00Z" }, status: "actual_confirmed" } } };
        };
        window.fixture = {
          profile: { user_id: "forecast-test", role: "owner", display_name: "Тестовый сотрудник", position: "egais_operator", gender: "male", branch: "chateau_alvisa", employment_date: "2023-01-01", weekly_hours: 40, oklad: 90000,
            hide_money: protectedMoney, money_pin_hash: protectedMoney ? "unavailable-test-hash" : null, money_pin_salt: protectedMoney ? "test-salt" : null },
          rows: [row(0, 60000, 120, 120, { start: 11, type: "sick" }), row(1, 72000, 152, 108, { start: 8, type: "edu_paid" }), row(11, 90000, 176, 176)],
        };
      }, { protectedMoney });
      await context.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        const js = body => route.fulfill({ contentType: "text/javascript", body });
        if (url.pathname === "/js/auth.js") return js("export async function getSession(){return {user:{id:'forecast-test'}}} export const requireSession=getSession; export async function signOut(){}");
        if (url.pathname === "/js/db.js") return js(mock);
        if (url.pathname === "/js/supabaseClient.js") return js("export const supabase={rpc:async()=>({data:null,error:null})}");
        return route.continue();
      });
      const page = await context.newPage();
      const errors = []; page.on("pageerror", error => errors.push(error.message));
      await page.clock.setFixedTime(new Date("2026-12-03T12:00:00+03:00"));
      await page.goto(base + "/profile.html");
      await page.getByRole("button", { name: "Прогноз выплаты", exact: true }).waitFor();
      await page.locator("#alvisaPageLoader").waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Прогноз выплаты", exact: true }).click();
      if (protectedMoney) {
        await page.locator("#moneyPinInput").waitFor();
        assert.equal(await page.locator(".year-end-forecast-dialog").count(), 0);
        await page.locator("#moneyPinCancelBtn").click();
        assert.equal(await page.locator(".year-end-forecast-dialog").count(), 0);
      } else {
        const dialog = page.getByRole("dialog", { name: "Прогноз выплаты за декабрь 2026" });
        await dialog.waitFor();
        const february = dialog.getByRole("row").filter({ hasText: "февраль" });
        const cells = await february.locator("th,td").allTextContents();
        assert.equal(cells[1], "112 / 108");
        assert.equal(cells[2], "-4");
        assert.equal(cells[3], "0");
        assert.equal(await dialog.getByRole("row").filter({ hasText: "январь" }).locator("td").nth(3).textContent(), "675");
        assert.doesNotMatch(await dialog.textContent(), /Возможное расхождение по праздникам/);
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 844 });
          const bounds = await dialog.boundingBox();
          assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          await page.screenshot({ path: `C:/Users/Hanskoy/AppData/Local/Temp/alvisa-monthly-forecast-${width}.png` });
        }
        await page.getByRole("button", { name: "Закрыть", exact: true }).click();
        await page.evaluate(async () => {
          const january = window.fixture.rows[0].payload;
          january.dayHours[0] = 8;
          january.paySummary.calculated.holidayExtraGross = 5400;
          const { computeSalary, computeHolidayExtraGross } = await import('/js/calc.js');
          const auto = computeSalary({ oklad: 60000, normHours: 120, workedHours: 128, nightHours: 0, taxRate: .13 }).result.net
            + computeHolidayExtraGross(60000 / 120, 8) * .87;
          january.paySummary.actual.net = auto - 500;
          january.paySummary.actual.remaining = auto - 500 - january.paySummary.actual.advance;
        });
        await page.locator("#refreshBtn").click();
        await page.getByRole("button", { name: "Прогноз выплаты", exact: true }).click();
        await dialog.waitFor();
        assert.match(await dialog.textContent(), /Возможное расхождение по праздникам/);
        assert.match(await dialog.getByRole("row").filter({ hasText: "январь" }).textContent(), /500/);
      }
      assert.deepEqual(errors, []);
      await context.close();
    });
  } finally { await browser.close(); }
});
