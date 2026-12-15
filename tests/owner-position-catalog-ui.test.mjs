import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('owner profile editor reads the live full position catalog and never clears unknown roles', {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const html = (await readFile(new URL('../owner-users.html', import.meta.url), 'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  const mock = `
    export async function ownerEmployeeTransferOptions(){return {positions:[]}}
    export async function ownerListEmployeeTransfers(){return []}
    export async function ownerScheduleEmployeeTransfer(){} export async function ownerCancelEmployeeTransfer(){}
    export async function getProfilePositionOptions(userId = null) {
      window.fixture.calls.push(userId);
      if(window.fixture.fail) throw new Error('test network error');
      if(window.fixture.hold) return new Promise(resolve=>window.fixture.resolve=resolve);
      return {positions:[{value:'egais_operator',label:'Оператор ЕГАИС'},{value:'Оператор 1С',label:'Оператор 1С'},{value:'loader',label:'Грузчик'}]};
    }
    export async function ownerUpdateUserProfile(patch){window.fixture.saved=patch;Object.assign(window.fixture.users.find(row=>row.user_id===patch.userId),{position:patch.position,display_name:patch.displayName});}
    export async function ownerListUserAudit(){return []} export async function ownerListUserTimesheets(){return []} export async function ownerRunAccountAction(){return {}}
  `;
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== new URL(base).origin) return route.abort();
      if (url.pathname === '/owner-users.html') return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname === '/js/db.js') return route.fulfill({ contentType: 'text/javascript', body: mock });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '/owner-users.html');
    await page.evaluate(async () => {
      document.getElementById('alvisaPageLoader')?.remove();
      window.fixture = { users: [{ user_id: 'employee', display_name: 'Тестовый сотрудник', role: 'user', position: 'egais_operator', gender: 'male', branch: 'chateau_alvisa', weekly_hours: 40, employment_date: '2023-01-01', oklad: 60000, tab_number: '00123' }], calls: [] };
      const { setupOwnerUserControl } = await import('/js/ownerUserControl.js');
      window.control = setupOwnerUserControl({ getUsers: () => window.fixture.users, getDepartments: () => [], refreshUsers: async () => {}, currentOwnerUserId: 'owner', setError: error => { window.fixture.error=error; } });
      window.control.openUser(window.fixture.users[0]);
    });
    await page.waitForFunction(() => [...document.querySelector('#ownerUserPosition').options].some(option => option.value === 'Оператор 1С'));
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), [null]);
    assert.ok(await page.locator('#ownerUserPosition option[value="loader"]').count());
    await page.locator('#ownerUserPosition').selectOption('Оператор 1С');
    await page.locator('#ownerUserSaveBtn').click();
    await page.waitForFunction(() => window.fixture.saved?.position === 'Оператор 1С');
    assert.equal(await page.locator('#ownerUserPosition').inputValue(), 'Оператор 1С');
    assert.equal(await page.locator('#ownerUserTabNumber').count(), 0);
    assert.equal(await page.evaluate(() => window.fixture.saved.tabNumber), '00123');

    await page.evaluate(() => {
      window.fixture.fail=true; window.fixture.saved=null;
      window.fixture.users[0].position='Архивная должность';
      window.control.openUser(window.fixture.users[0]);
    });
    await page.waitForFunction(() => !!window.fixture.error);
    assert.equal(await page.locator('#ownerUserPosition').inputValue(), 'Архивная должность');
    await page.locator('#ownerUserDisplayName').fill('Изменено только имя');
    await page.locator('#ownerUserSaveBtn').click();
    await page.waitForFunction(() => window.fixture.saved?.displayName === 'Изменено только имя');
    assert.equal(await page.evaluate(() => window.fixture.saved.position), 'Архивная должность');

    await page.evaluate(() => {
      window.fixture.fail=false; window.fixture.hold=true;
      window.control.openUser(window.fixture.users[0]);
    });
    await page.waitForFunction(() => !!window.fixture.resolve);
    await page.locator('#ownerUserPosition').selectOption('loader');
    await page.locator('#ownerUserDisplayName').fill('Не сбрасывать ввод');
    await page.evaluate(() => window.fixture.resolve({positions:[{value:'Оператор 1С',label:'Оператор 1С'},{value:'loader',label:'Грузчик'}]}));
    await page.waitForFunction(() => document.querySelector('#ownerUserPosition').options.length === 3);
    assert.equal(await page.locator('#ownerUserPosition').inputValue(), 'loader');
    assert.equal(await page.locator('#ownerUserDisplayName').inputValue(), 'Не сбрасывать ввод');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
