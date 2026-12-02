import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

test('December artwork, responsive sleigh flights and department picker render and behave correctly', {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async t => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const contexts = [];
  async function fixture(width, height, touch = false) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, serviceWorkers: 'block' });
    contexts.push(context);
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (url.pathname === '/__december.html') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/tailwind.css"><link rel="stylesheet" href="/styles/pages/admin.css"><link rel="stylesheet" href="/styles/festive-event.css"></head><body style="background:#0b0d0f;color:#f1eee8"><main style="padding:60px 24px"><h1>ALVISA SALARY</h1><div id="scheduleToolButtons"></div><div id="topTableScroll" class="top-table-scroll" style="width:90vw"><div style="width:3000px;height:1px"></div></div></main></body></html>' });
      if (url.pathname === '/js/auth.js') return route.fulfill({ contentType: 'text/javascript', body: 'export async function getSession(){return null}' });
      if (url.pathname === '/js/errorLogger.js') return route.fulfill({ contentType: 'text/javascript', body: 'export function installErrorLogger(){}' });
      if (url.pathname === '/js/db.js') return route.fulfill({ contentType: 'text/javascript', body: `
        export async function getMyProfile(){return null}
        export async function listManagedDepartmentCandidates(department,query){return window.__candidates.filter(row=>row.display_name.toLowerCase().includes(query.toLowerCase()))}
        export async function addManagedDepartmentCandidate(department,id){window.__added={department,id};window.__candidates=window.__candidates.filter(row=>row.user_id!==id)}
        export async function getMyShiftChecklistState(){return null} export async function listDepartmentActiveChecklists(){return []}
        export async function listDepartmentShiftOverview(){return []} export async function listEnterpriseLiveMap(){return []}
        export async function listEnterpriseLiveWorkers(){return []} export async function listMyNotifications(){return []}
      ` });
      return route.continue();
    });
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-12-02T12:00:00+03:00') });
    await page.clock.pauseAt(new Date('2026-12-02T12:00:00+03:00'));
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/__december.html');
    return { page, errors };
  }
  try {
    await t.test('first sleigh is guaranteed by five minutes, loads correct responsive art and stops after three', async () => {
      for (const width of [1440, 390]) {
        const { page, errors } = await fixture(width, 850);
        await page.evaluate(async () => {
          Math.random = () => 1;
          window.__laughs = [];
          window.Audio = class { constructor(src) { this.src = src; window.__laughs.push(this); } async play() { this.paused = false; } pause() { this.paused = true; } };
          const { mountFestiveSleigh } = await import('/js/features/festiveSleigh.js');
          window.__disposeSleigh = mountFestiveSleigh();
        });
        await page.clock.fastForward(269999);
        assert.equal(await page.locator('.festive-sleigh').count(), 0);
        await page.clock.runFor(1);
        await page.locator('.festive-sleigh').waitFor({ state: 'attached' });
        await page.locator('.festive-sleigh').evaluate(async image => {
          await image.decode();
          image.getAnimations()[0].currentTime = 5000;
        });
        assert.match(await page.locator('.festive-sleigh').getAttribute('src'), new RegExp(width < 768 ? '480.webp$' : '960.webp$'));
        assert.equal(await page.locator('.festive-sleigh').evaluate(image => getComputedStyle(image).pointerEvents), 'none');
        assert.ok(await page.locator('.festive-sleigh').evaluate(image => {
          const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
          const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
          const data = ctx.getImageData(0,0,canvas.width,canvas.height).data;
          return data.some((value, i) => i % 4 === 3 && value === 0) && data.some((value, i) => i % 4 === 3 && value > 200);
        }));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        if (process.env.SEASONAL_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SEASONAL_SCREENSHOT_DIR, `sleigh-flight-${width}.png`) });
        for (let count = 1; count <= 3; count++) {
          await page.locator('.festive-sleigh').evaluate(image => image.getAnimations()[0].finish());
          await page.waitForFunction(() => !document.querySelector('.festive-sleigh'));
          await page.clock.fastForward(270000);
          if (count < 3) await page.locator('.festive-sleigh').waitFor({ state: 'attached' });
        }
        assert.equal(await page.evaluate(() => window.__laughs.length), 3);
        assert.equal(await page.locator('.festive-sleigh').count(), 0);
        await page.evaluate(() => window.__disposeSleigh());
        assert.deepEqual(errors, []); await page.close();
      }
    });
    await t.test('department picker searches, assigns an eligible colleague and stays above the header', async () => {
      const { page, errors } = await fixture(390, 850);
      await page.evaluate(async () => {
        window.__candidates = [{ user_id: 'candidate', display_name: 'Тестовый сотрудник', position: 'loader', branch: 'chateau_alvisa' }];
        const { initDepartmentCandidates } = await import('/js/features/departmentCandidates.js');
        initDepartmentCandidates({ departmentKey: 'warehouse', onAdded: async () => {} });
      });
      await page.getByRole('button', { name: 'Добавить сотрудника', exact: true }).click();
      await page.locator('.snapshot-list-item').waitFor();
      const bounds = await page.getByRole('dialog').boundingBox();
      assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 390);
      if (process.env.SEASONAL_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SEASONAL_SCREENSHOT_DIR, 'department-candidates-390.png') });
      await page.getByRole('button', { name: 'Добавить', exact: true }).click();
      await page.waitForFunction(() => window.__added?.id === 'candidate');
      assert.equal(await page.evaluate(() => window.__added.department), 'warehouse');
      assert.deepEqual(errors, []); await page.close();
    });
    await t.test('touch landscape never displays the extra scrolling strip', async () => {
      const { page } = await fixture(844, 390, true);
      assert.equal(await page.locator('#topTableScroll').evaluate(el => getComputedStyle(el).display), 'none');
      await page.close();
    });
    await t.test('screen saver draws the festive building without cropping away its decorations', async () => {
      const { page, errors } = await fixture(1440, 850);
      const sources = []; page.on('request', request => sources.push(request.url()));
      await page.goto(base + '/screen-saver.html?mode=building');
      await page.clock.runFor(1200);
      await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some(canvas => canvas.width > 0));
      assert.ok(sources.some(url => url.includes('festive-loader-v1.webp')));
      assert.ok(await page.locator('#scene').evaluate(canvas => {
        const data = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        let colored = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] > 80 && data[i] > data[i + 2] * 1.15) colored++;
        return colored > 500;
      }));
      if (process.env.SEASONAL_SCREENSHOT_DIR) await page.screenshot({ path: path.join(process.env.SEASONAL_SCREENSHOT_DIR, 'festive-screen-saver-1440.png') });
      assert.deepEqual(errors, []); await page.close();
    });
  } finally { for (const context of contexts) await context.close(); await browser.close(); }
});
