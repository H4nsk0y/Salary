import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("homepage, cached shifts and early error explanations work without Supabase", {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async t => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const dbSource = await readFile(new URL("../js/db.js", import.meta.url), "utf8");
  const authSource = await readFile(new URL("../js/auth.js", import.meta.url), "utf8");
  const blockedExports = new Set([...[dbSource, authSource].join("\n").matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match => match[1]));
  const blockedModule = `await new Promise(()=>{}); ${[...blockedExports].map(name => `export function ${name}(){}`).join("\n")}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: "block" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (["/js/auth.js", "/js/db.js"].includes(url.pathname)) {
      return route.fulfill({ contentType: "text/javascript", body: blockedModule });
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  try {
    await t.test("homepage renders its header and content while authentication never responds", async () => {
      await page.goto(base + "/index.html", { waitUntil: "domcontentloaded" });
      await page.locator(".app-top-header").waitFor();
      await page.waitForTimeout(1400);
      assert.equal(await page.locator("#alvisaPageLoader").count(), 0);
      assert.equal(await page.evaluate(() => document.documentElement.classList.contains("alvisa-loader-primed")), false);
      await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-offline-home-1440.png" });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    });
    await t.test("cached graph is readable on mobile, money-free and has no writable controls or DB requests", async () => {
      await page.evaluate(async () => {
        localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "offline-ui" } }));
        const { saveOfflineTimesheet } = await import("/js/features/offlineTimesheets.js");
        saveOfflineTimesheet({ userId: "offline-ui", page: "admin", title: "Отдел ЕГАИС", year: 2026, month: 11, departmentKey: "egais",
          rows: [{ name: "Тестов Тест Тестович", position: "egais_operator", dayHours: [11], nightHours: [0, 7], oklad: 60000 }] });
      });
      const requests = []; page.on("request", request => requests.push(request.url()));
      await page.goto(base + "/offline.html?timesheet=admin");
      await page.locator("#offlineTimesheet table").waitFor();
      assert.match(await page.locator("main > p").textContent(), /Только чтение/);
      assert.match(await page.locator("table").textContent(), /Оператор ЕГАИС/);
      assert.equal(await page.locator("input,textarea,select,[contenteditable=true]").count(), 0);
      assert.equal(requests.some(url => /supabase|\/js\/(db|auth)\.js/.test(url)), false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-offline-graph-390.png" });
      await page.evaluate(() => {
        localStorage.removeItem("sb-lwxrorxqikwlrbaxoygv-auth-token");
        window.dispatchEvent(new StorageEvent("storage"));
      });
      assert.equal(await page.locator("table").count(), 0);
    });
    await t.test("department employee role is below patronymic, same size and a different color", async () => {
      const source = await readFile(new URL("../js/admin.js", import.meta.url), "utf8");
      const labelFunction = source.slice(source.indexOf("function makeLabelCell("), source.indexOf("async function removeDepartmentMember("));
      await page.setViewportSize({ width: 1440, height: 1000 });
      const html = (await readFile(new URL("../admin.html", import.meta.url), "utf8")).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "");
      await page.route("**/admin.html", route => route.fulfill({ contentType: "text/html", body: html }));
      await page.goto(base + "/admin.html");
      await page.evaluate(async labelFunction => {
        document.querySelector("#alvisaPageLoader")?.remove();
        document.body.classList.add("is-loaded");
        const { POSITION_OPTIONS } = await import("/js/features/employeeProfileOptions.js");
        window.__positionOptions = POSITION_OPTIONS;
      }, labelFunction);
      await page.route("**/__label-fixture.js", route => route.fulfill({ contentType: "text/javascript", body:
        `const departmentViewOnly=false, currentUserId='test', isMobileNow=()=>false, makeInitials=()=>'ТТ', POSITION_OPTIONS=window.__positionOptions;
        ${labelFunction}
        document.querySelector('#matrixBody').insertRow().append(makeLabelCell({userId:'test',name:'Тестов Тест Тестович',position:'egais_operator'}));` }));
      await page.addScriptTag({ url: base + "/__label-fixture.js" });
      const geometry = await page.evaluate(() => {
        const patronymic = document.querySelector(".label-patronymic:not(.label-position)");
        const position = document.querySelector(".label-position");
        return { first: patronymic.getBoundingClientRect().bottom, second: position.getBoundingClientRect().top,
          size1: getComputedStyle(patronymic).fontSize, size2: getComputedStyle(position).fontSize,
          color1: getComputedStyle(patronymic).color, color2: getComputedStyle(position).color };
      });
      assert.equal(geometry.size1, geometry.size2); assert.notEqual(geometry.color1, geometry.color2);
      assert.ok(geometry.second > geometry.first);
      await page.screenshot({ path: "C:/Users/Hanskoy/AppData/Local/Temp/alvisa-admin-position-1440.png" });
    });
    await t.test("long loader offers a dated read-only copy and startup failures get an explanation", async () => {
      await page.clock.install();
      await page.evaluate(async () => {
        localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token", JSON.stringify({ user: { id: "offline-ui" } }));
        const loader = document.createElement("div");
        loader.id = "alvisaPageLoader";
        loader.className = "alvisa-page-loader";
        document.body.prepend(loader);
      });
      await page.addScriptTag({ url: base + "/js/pageLoaderBoot.js?v=20261203-1" });
      await page.evaluate(async () => {
        const { beginPageDataRequest } = await import("/js/pageLoader.js");
        beginPageDataRequest({ critical: true });
      });
      await page.clock.fastForward(8001);
      const link = page.locator("[data-offline-timesheet]");
      await link.waitFor({ state: "visible" });
      assert.match(await link.textContent(), /Открыть копию от .*только чтение/);
      await page.evaluate(() => window.dispatchEvent(new ErrorEvent("error", {
        message: "The requested module './calc.js' does not provide an export named 'computePaymentSplit'",
        filename: location.origin + "/js/table.js", lineno: 2,
      })));
      await page.locator("#alvisaRuntimeError").waitFor();
      assert.match(await page.locator("#alvisaRuntimeError").textContent(), /JS-VERSION-001/);
      assert.equal(await page.evaluate(() => window.__alvisaEarlyErrors[0].line), 2);
      await page.getByRole("button", { name: "Закрыть", exact: true }).click();
      await link.click();
      await page.locator("#offlineTimesheet table").waitFor();
      await page.clock.resume();
    });
    await t.test("a fast failed request offers the saved copy without waiting for the slow timer", async () => {
      await page.goto(base + "/admin.html");
      await page.evaluate(() => {
        document.querySelector("#alvisaPageLoader")?.remove();
        const loader = document.createElement("div");
        loader.id = "alvisaPageLoader";
        loader.className = "alvisa-page-loader";
        document.body.prepend(loader);
      });
      await page.clock.install();
      await page.evaluate(async () => {
        const { beginPageDataRequest, finishPageDataRequest } = await import("/js/pageLoader.js?fast-failure");
        const request = beginPageDataRequest({ critical: true });
        finishPageDataRequest(request, { failed: true });
      });
      await page.clock.fastForward(121);
      const link = page.locator("[data-offline-timesheet]");
      await link.waitFor({ state: "visible" });
      assert.match(await link.textContent(), /только чтение/);
      await page.clock.resume();
    });
    await t.test("another pending request does not postpone the eight-second offline offer", async () => {
      await page.goto(base + "/admin.html");
      await page.clock.install();
      await page.evaluate(async () => {
        const loader = await import("/js/pageLoader.js?sequential-starts");
        window.startAnotherRequest = () => loader.beginPageDataRequest({ critical: true });
        window.startAnotherRequest();
      });
      await page.clock.fastForward(7000);
      await page.evaluate(() => window.startAnotherRequest());
      await page.clock.fastForward(1001);
      await page.locator("[data-offline-timesheet]").waitFor({ state: "visible" });
      await page.clock.resume();
    });
    await t.test("early boot alone offers a copy when the application modules cannot start", async () => {
      await page.goto(base + "/admin.html");
      await page.clock.install();
      await page.addScriptTag({ url: base + "/js/pageLoaderBoot.js?v=20261204-1" });
      await page.clock.fastForward(8001);
      await page.locator("[data-offline-timesheet]").waitFor({ state: "visible" });
      await page.clock.resume();
    });
    await t.test("a missing month copy is explained instead of silently omitting the button", async () => {
      await page.goto(base + "/admin.html?year=2026&month=10");
      await page.evaluate(async () => {
        document.querySelector("#alvisaPageLoader").innerHTML = '<div class="alvisa-page-loader-inner"></div>';
        const { offerOfflineTimesheet } = await import("/js/features/offlineTimesheets.js");
        offerOfflineTimesheet(document.querySelector("#alvisaPageLoader"));
      });
      assert.equal(await page.locator("[data-offline-timesheet]").count(), 0);
      assert.match(await page.locator("[data-offline-unavailable]").textContent(), /Сохранённой копии этого табеля нет/);
    });
    assert.deepEqual(errors, []);
  } finally { await context.close(); await browser.close(); }
});

test("service worker offers a dated static page only on explicit request", {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(process.env.BUDGET_BASE_URL + "/offline.html");
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("./service-worker.js");
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.goto(process.env.BUDGET_BASE_URL + "/help.html");
    await page.waitForFunction(async () => (await caches.match(new URL("help.html", location.href).href))?.headers.has("X-Alvisa-Saved-At"));
    await context.setOffline(true);
    await page.reload();
    await page.locator("#offlineActions a").filter({ hasText: "сохранённую страницу" }).waitFor();
    await page.locator("#offlineActions a").filter({ hasText: "сохранённую страницу" }).click();
    await page.waitForFunction(() => !!document.documentElement.dataset.cachedAt);
    assert.match(await page.locator("body > p").textContent(), /Сохранённая версия/);
  } finally { await context.close(); await browser.close(); }
});
