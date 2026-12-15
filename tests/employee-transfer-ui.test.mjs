import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculateDatedPay } from '../js/features/datedPay.js';

test('owner can schedule and cancel a dated transfer on desktop and phone without changing the current profile', {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const html = (await readFile(new URL('../owner-users.html', import.meta.url), 'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  const mock = `
    export async function getProfilePositionOptions(){return {positions:[{value:'loader',label:'Грузчик'}]}}
    export async function ownerUpdateUserProfile(){throw new Error('ordinary profile update must not be used')}
    export async function ownerListUserAudit(){return []} export async function ownerListUserTimesheets(){return []} export async function ownerRunAccountAction(){return {}}
    export async function ownerEmployeeTransferOptions(){return {positions:[{value:'loader',label:'Грузчик',department_key:'warehouse'},{value:'egais_operator',label:'Оператор ЕГАИС',department_key:'egais'}]}}
    export async function ownerListEmployeeTransfers(){return window.fixture.history}
    export async function ownerScheduleEmployeeTransfer(id,terms){window.fixture.scheduled={id,terms};window.fixture.history=[{id:1,effective_on:terms.date,status:'scheduled',before_terms:{oklad:40390},after_terms:{oklad:terms.oklad}}]}
    export async function ownerCancelEmployeeTransfer(id){window.fixture.cancelled=id;window.fixture.history[0].status='cancelled'}
  `;
  try {
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin !== new URL(base).origin) return route.abort();
        if (url.pathname === '/owner-users.html') return route.fulfill({ contentType: 'text/html', body: html });
        if (url.pathname === '/js/db.js') return route.fulfill({ contentType: 'text/javascript', body: mock });
        return route.continue();
      });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base + '/owner-users.html');
      await page.evaluate(async () => {
        document.getElementById('alvisaPageLoader')?.remove();
        window.fixture = { history: [], users: [{user_id:'worker',display_name:'Тестовый сотрудник',role:'user',position:'loader',department_key:'warehouse',branch:'chateau_alvisa',gender:'male',weekly_hours:40,oklad:40390,employment_date:'2023-02-13'}] };
        const { setupOwnerUserControl } = await import('/js/ownerUserControl.js');
        window.control = setupOwnerUserControl({ getUsers:()=>window.fixture.users,getDepartments:()=>[{key:'warehouse',name:'Склад'},{key:'egais',name:'ЕГАИС'}],refreshUsers:async()=>{},currentOwnerUserId:'owner',setError:e=>{window.fixture.error=String(e)} });
        window.control.openUser(window.fixture.users[0]);
      });
      const root = page.locator('#ownerEmployeeTransfer');
      await root.locator('summary').click();
      await page.waitForFunction(() => !document.querySelector('#ownerEmployeeTransfer [type=submit]').disabled);
      const tomorrow = await root.locator('[name=date]').getAttribute('min');
      await root.locator('[name=date]').fill(tomorrow);
      await root.locator('[name=department]').selectOption('egais');
      await root.locator('[name=position]').selectOption('egais_operator');
      await root.locator('[name=branch]').selectOption('contract_odyssey');
      await root.locator('[name=oklad]').fill('56000');
      await root.locator('[type=submit]').click();
      const modal = page.locator('.app-modal');
      await modal.waitFor();
      const box = await modal.boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= 900);
      await modal.getByRole('button', {name:'Запланировать',exact:true}).click();
      await page.waitForFunction(() => !!window.fixture.scheduled);
      assert.deepEqual(await page.evaluate(() => window.fixture.scheduled.terms), {date:tomorrow,department:'egais',position:'egais_operator',branch:'contract_odyssey',oklad:56000,weeklyHours:40});
      assert.equal(await page.evaluate(() => window.fixture.users[0].oklad), 40390);
      assert.equal(await root.locator('[type=submit]').isDisabled(), true);
      assert.ok(await root.locator('[data-transfers]').textContent().then(t=>t.includes('56')));
      await root.getByRole('button',{name:'Отменить перевод',exact:true}).click();
      await modal.getByRole('button',{name:'Отменить перевод',exact:true}).click();
      await page.waitForFunction(() => window.fixture.cancelled===1);
      await page.waitForFunction(() => !document.querySelector('#ownerEmployeeTransfer [type=submit]').disabled);
      assert.equal(await root.evaluate(node=>node.scrollWidth<=node.clientWidth), true);
      await page.screenshot({path:`${process.env.TEMP}/alvisa-transfer-${width}.png`,fullPage:true});
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});

test('personal timesheet displays dated salary totals instead of the old snapshot on desktop and phone', {
  skip: !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL,
}, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base = process.env.BUDGET_BASE_URL;
  const payload = {year:2026,month:11,dayHours:Array(31).fill(0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),
    moneySnapshot:{okladSnapshot:40390,hazardRateSnapshot:.04},payPeriods:[
      {from:'2026-12-01',through:'2026-12-20',oklad:40390,hazardRate:.04,gender:'male',weekly_hours:40,branch:'chateau_alvisa'},
      {from:'2026-12-21',through:'2026-12-31',oklad:56000,hazardRate:0,gender:'male',weekly_hours:40,branch:'contract_odyssey'}]};
  payload.dayHours[9]=11; payload.dayHours[21]=11;
  const expected = calculateDatedPay(payload,{tax_rate:.13});
  const names = [...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(x=>x[1]);
  const mock = names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'worker',role:'owner',display_name:'Тест',position:'loader',gender:'male',branch:'chateau_alvisa',employment_date:'2023-02-13',oklad:40390,weekly_hours:40,tax_rate:.13};
    if('${name}'==='loadTimesheet')return args[0]===2026&&args[1]===11?structuredClone(window.fixturePayload):null;
    if('${name}'.startsWith('list'))return []; return null;
  }`).join('\n');
  try {
    const context = await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
    await context.addInitScript(p=>{window.fixturePayload=p;localStorage.setItem('sb-lwxrorxqikwlrbaxoygv-auth-token',JSON.stringify({user:{id:'worker'}}));},payload);
    await context.route('**/*',route=>{
      const url = new URL(route.request().url()), js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/js/db.js')return js(mock);
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:"worker"}}} export const requireSession=getSession; export async function signOut(){}');
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={rpc:async()=>({data:null,error:null})}');
      if(url.pathname==='/js/productionCalendar.js')return js('export async function getProductionCalendarMonth(y,m){return Object.fromEntries(["isHoliday","isTransferredOff","isShortDay"].map(k=>[k,Array(new Date(y,m+1,0).getDate()).fill(false)]))} export function shouldApplyProductionCalendar(){return false}');
      return route.continue();
    });
    const page = await context.newPage(), errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/table.html?year=2026&month=11');
    await page.waitForFunction(()=>document.querySelector('#hourRateNet')?.textContent==='По периодам');
    await page.locator('#alvisaPageLoader').waitFor({state:'detached'});
    const shown = await page.locator('#netPay').getAttribute('data-value');
    assert.ok(Math.abs(Number(shown)-expected.net)<.01, `${shown} != ${expected.net}`);
    assert.equal(await page.locator('#okladInput').getAttribute('readonly'), '');
    for (const width of [1440,390]) {
      await page.setViewportSize({width,height:900});
      await page.screenshot({path:`${process.env.TEMP}/alvisa-dated-table-${width}.png`});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    }
    assert.deepEqual(errors,[]);
    await context.close();
  } finally { await browser.close(); }
});
