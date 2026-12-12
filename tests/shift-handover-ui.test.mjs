import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const enabled = Boolean(process.env.PLAYWRIGHT_MODULE && process.env.BUDGET_BASE_URL);

test('checklist handover sends, accepts, expires notes and fits desktop/mobile without real writes', { skip: !enabled }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const base = process.env.BUDGET_BASE_URL;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  const db = await readFile(new URL('../js/db.js', import.meta.url), 'utf8');
  const names = [...db.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match => match[1]);
  const mock = names.map(name => `export async function ${name}(...args){
    const f=window.fixture;
    if('${name}'==='getMyProfile')return {user_id:'handover-test',role:'user',display_name:'Тестовый сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2023-01-01',oklad:60000};
    if('${name}'==='getMyDepartmentKey'||'${name}'==='getMyDepartmentMembershipKey')return 'egais';
    if('${name}'==='getMyShiftChecklistState'){
      if(f.active&&Date.parse(f.active.shift_ends_at)<=f.now){f.latest={...f.active,auto_completed:true,completed_at:f.active.shift_ends_at};f.active=null;}
      return structuredClone({active:f.active,latest_completed:f.latest});
    }
    if('${name}'==='getMyShiftHandovers')return structuredClone({can_send:true,shift_ends_at:'2026-12-12T20:00:00+03:00',incoming:f.incoming.filter(r=>Date.parse(r.ends_at)>f.now)});
    if('${name}'==='sendMyShiftHandover'){f.sent.push(args[0]);return {id:8,recipients:2,department_key:'egais'};}
    if('${name}'==='acceptMyShiftHandover'){
      f.actions.push('accept');const row=f.incoming.find(r=>r.id===args[0]);row.accepted_at=new Date(f.now).toISOString();
      f.active??={id:1,items:[],started_at:new Date(f.now).toISOString(),shift_starts_at:row.starts_at,shift_ends_at:row.ends_at};
      f.active.items.push(...row.tasks.map((text,i)=>({id:'handover-'+row.id+'-'+i,text,done:false,source:'custom'})));
      return structuredClone({active:f.active,latest_completed:f.latest});
    }
    if('${name}'==='updateMyShiftChecklist'){f.actions.push('save');f.active.items=args[1].items;return structuredClone(f.active);}
    if('${name}'==='sendPushNotifications'){f.pushes++;return {};}
    if('${name}'==='listMyNotifications')return [];
    return null;
  }`).join('\n');
  await context.addInitScript(() => {
    window.fixture = { now: Date.parse('2026-12-12T10:00:00+03:00'), actions: [], sent: [], pushes: 0, latest: null,
      active: { id: 1, items: [{ id: 'one', text: 'Проверить суточные', done: false, source: 'standard' }], started_at: '2026-12-12T08:03:00+03:00', shift_starts_at: '2026-12-12T08:00:00+03:00', shift_ends_at: '2026-12-12T20:00:00+03:00' },
      incoming: [
        { id: 1, sender_name: 'Коллега', tasks: ['Запустить прокачку', '<img src=x onerror=alert(1)>'], note: 'Стикеров на 50 палет\nМарки: 2 коробки', starts_at: '2026-12-12T08:00:00+03:00', ends_at: '2026-12-12T20:00:00+03:00' },
        { id: 2, sender_name: 'Вторая смена', tasks: ['Задача для ночи'], note: 'Ночная информация', starts_at: '2026-12-12T20:00:00+03:00', ends_at: '2026-12-13T08:00:00+03:00' },
      ] };
    Date.now = () => window.fixture.now;
  });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(base).origin) return route.abort();
    if (url.pathname === '/js/db.js') return route.fulfill({ contentType: 'text/javascript', body: mock });
    if (url.pathname === '/js/auth.js') return route.fulfill({ contentType: 'text/javascript', body: 'export async function requireSession(){return {user:{id:"handover-test"}};}export const getSession=requireSession;export async function signOut(){}' });
    if (url.pathname === '/js/supabaseClient.js') return route.fulfill({ contentType: 'text/javascript', body: 'export const supabase={auth:{onAuthStateChange(fn){window.fixture.authChanged=fn;return {data:{subscription:{unsubscribe(){}}}}}}};' });
    if (url.pathname === '/js/presence.js') return route.fulfill({ contentType: 'text/javascript', body: 'export function startPresenceHeartbeat(){}' });
    return route.continue();
  });
  const page = await context.newPage(); const errors = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(base + '/checklist.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#handoverSection').waitFor({ state: 'visible' });
    await page.waitForFunction(() => !document.getElementById('alvisaPageLoader'));
    assert.equal(await page.locator('#handoverIncoming img').count(), 0);
    assert.equal(await page.locator('#handoverIncoming button:disabled').count(), 1);
    await page.getByRole('button', { name: 'Принять задания', exact: true }).click();
    await page.waitForFunction(() => document.getElementById('handoverStatus').textContent.includes('добавлены'));
    assert.equal(await page.locator('#activeList .check-row').count(), 3);
    assert.deepEqual(await page.evaluate(() => window.fixture.actions.slice(0, 2)), ['save', 'accept']);
    assert.equal(await page.locator('#activeList .remove-button').count(), 1);
    await page.locator('#handoverSection summary').click();
    await page.locator('#handoverTasks').fill('После 00:00 запустить прокачку\nПроверить марки');
    await page.locator('#handoverNote').fill('Осталось 2 коробки');
    await page.locator('#handoverSend').click();
    await page.waitForFunction(() => document.getElementById('handoverStatus').textContent.includes('Передано сотрудникам: 2'));
    assert.deepEqual(await page.evaluate(() => window.fixture.sent[0].tasks), ['После 00:00 запустить прокачку', 'Проверить марки']);
    assert.equal(await page.locator('#handoverNote').inputValue(), '');
    assert.equal(await page.locator('#handoverForm').isVisible(), false);
    await page.locator('#handoverSection summary').click();
    await page.screenshot({ path: 'C:/Users/Hanskoy/AppData/Local/Temp/alvisa-handover-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'C:/Users/Hanskoy/AppData/Local/Temp/alvisa-handover-mobile.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const selector of ['#handoverTasks', '#handoverNote', '#handoverSend']) {
      const box = await page.locator(selector).boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390);
    }
    await page.evaluate(() => { window.fixture.now = Date.parse('2026-12-12T20:00:01+03:00'); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForFunction(() => document.getElementById('activeView').classList.contains('hidden'));
    assert.equal(await page.getByText('Стикеров на 50 палет', { exact: false }).count(), 0);
    assert.match(await page.locator('#latestMeta').textContent(), /Сдана автоматически/);
    assert.equal(await page.locator('#handoverSend').isDisabled(), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); await browser.close(); }
});
