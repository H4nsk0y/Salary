import assert from "node:assert/strict";
import test from "node:test";

const enabled = Boolean(process.env.PLAYWRIGHT_MODULE && process.env.BUDGET_BASE_URL);

test("autonomous pages stay usable with a saved session while database modules never finish loading", { skip: !enabled }, async t => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  await context.addInitScript(() => localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "local-test" } })));
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (["/js/auth.js", "/js/db.js"].includes(url.pathname)) return route.fulfill({ contentType: "text/javascript", body: "await new Promise(()=>{});" });
    return route.continue();
  });
  try {
    for (const route of ["index", "help", "support", "updates", "budget-help", "calculator", "timesheet-training", "screen-saver?mode=building"]) {
      await t.test(route, async () => {
        const page = await context.newPage();
        const errors = []; page.on("pageerror", error => errors.push(error.message));
        const [name, query] = route.split("?");
        await page.goto(`${base}/${name}.html${query ? "?" + query : ""}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(500);
        assert.equal(await page.locator("#alvisaPageLoader").count(), 0);
        assert.equal(await page.evaluate(() => document.documentElement.classList.contains("alvisa-loader-primed")), false);
        if (name !== "screen-saver") await page.locator(".app-top-header").waitFor();
        if (name === "calculator") {
          await page.locator("#oklad").fill("60000");
          await page.locator("#normHours").fill("160");
          await page.locator("#workedHours").fill("160");
          await page.waitForFunction(() => Number(document.querySelector("#net").dataset.value) > 0);
          await page.locator("#resultsPeekBtn").click();
          assert.equal(await page.locator("#resultsWrap").evaluate(el => el.classList.contains("is-hidden")), false);
          await page.setViewportSize({ width: 390, height: 844 });
          await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-local-calculator-390.png" });
        }
        if (name === "timesheet-training") {
          const before = await page.locator("#lessonTitle").textContent();
          await page.locator("#primaryLessonBtn").click();
          assert.notEqual(await page.locator("#lessonTitle").textContent(), before);
          assert.equal(await page.locator("#trainingTrackGroup").evaluate(el => el.classList.contains("hidden")), true);
        }
        if (name === "screen-saver") {
          await page.waitForFunction(() => {
            const canvas = document.querySelector("#scene");
            const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
            return pixels.some((value, i) => i % 4 !== 3 && value > 80);
          });
        }
        assert.deepEqual(errors, []);
        await page.close();
      });
    }
  } finally { await context.close(); await browser.close(); }
});

test("late calculator profile is filled only after its PIN protection is installed", { skip: !enabled }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    const js = body => route.fulfill({ contentType: "text/javascript", body });
    if (url.pathname === "/js/auth.js") return js("export async function getSession(){return {user:{id:'pin-test'}}}");
    if (url.pathname === "/js/db.js") return js("const profile = new Promise(resolve=>window.resolveProfile=resolve); export function getMyProfile(){return profile} export async function upsertMyPresence(){}");
    return route.continue();
  });
  try {
    const page = await context.newPage();
    await page.goto(base + "/calculator.html");
    await page.waitForFunction(() => !!window.resolveProfile);
    await page.locator("#resultsPeekBtn").click();
    assert.equal(await page.locator("#resultsWrap").evaluate(el => el.classList.contains("is-hidden")), false);
    await page.evaluate(async () => {
      const { createMoneyPinSecret } = await import("/js/moneyPrivacy.js?v=20261203-2");
      const secret = await createMoneyPinSecret("1234");
      window.resolveProfile({ user_id: "pin-test", role: "user", display_name: "Тестовый сотрудник", gender: "male", position: "egais_operator", branch: "chateau_alvisa", employment_date: "2023-01-01", oklad: 60000, tax_rate: .13, hide_money: true, ...secret });
    });
    await page.waitForFunction(() => document.querySelector("#oklad").value === "60000");
    assert.equal(await page.locator("#oklad").getAttribute("type"), "password");
    assert.equal(await page.locator("#resultsWrap").evaluate(el => el.classList.contains("is-hidden")), true);
    await page.locator("#resultsPeekBtn").click();
    await page.locator("#moneyPinInput").waitFor();
    assert.equal(await page.locator("#resultsWrap").evaluate(el => el.classList.contains("is-hidden")), true);
    await page.locator("#moneyPinInput").fill("0000");
    await page.locator("#moneyPinConfirmBtn").click();
    await page.waitForFunction(() => document.querySelector("#moneyPinError")?.textContent.length > 0);
    assert.equal(await page.locator("#resultsWrap").evaluate(el => el.classList.contains("is-hidden")), true);
    await page.locator("#moneyPinInput").fill("1234");
    await page.locator("#moneyPinConfirmBtn").click();
    await page.waitForFunction(() => !document.querySelector("#resultsWrap").classList.contains("is-hidden"));
  } finally { await context.close(); await browser.close(); }
});
