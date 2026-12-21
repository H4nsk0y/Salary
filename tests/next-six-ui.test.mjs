import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const skip = !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL;
const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('random picker, branch groups, stable checklist rows and lazy archive work on desktop/mobile', {skip}, async () => {
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless:true});
  const base = process.env.BUDGET_BASE_URL;
  const dbNames = [...(await read('js/db.js')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>match[1]);
  const mock = dbNames.map(name=>`export async function ${name}(...args) {
    if('${name}'==='getMyProfile')return {user_id:'fixture',role:'owner'};
    if('${name}'==='listAllDepartments')return [{key:'egais',name:'Отдел ЕГАИС'}];
    if('${name}'==='getMyDepartmentKey')return 'egais';
    if('${name}'==='listDepartmentShiftOverview')return window.fixture.schedule;
    if('${name}'==='getMyShiftChecklistState')return {active:structuredClone(window.fixture.active)};
    if('${name}'==='updateMyShiftChecklist'){window.fixture.active.items=structuredClone(args[1].items);return structuredClone(window.fixture.active);}
    if('${name}'==='getMyShiftHandovers')return {incoming:[],can_send:true,shift_ends_at:'2099-01-01'};
    if('${name}'==='getMyOutgoingShiftHandovers')return [{created_at:'2026-12-21T08:00:00+03:00',recipients:[{name:'Амир',ends_at:'2099-01-01',accepted_at:null},{name:'Марат',ends_at:'2099-01-01',accepted_at:'2026-12-21'}]}];
    if('${name}'==='getMyShiftChecklistHistory')return Array.from({length:50},(_,i)=>({completed_at:'2026-12-20',items:[{id:'a'+i,text:'Проверить линию',done:true,source:'custom'}]}));
    return null;
  }`).join('\n');
  try {
    for (const width of [1920,1680,1440,390,320]) {
      const context = await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
      await context.addInitScript(()=>{
        const date = new Date().toLocaleDateString('sv-SE');
        window.fixture={schedule:[{target_date:date,user_id:'a',display_name:'Амир',branch:'chateau_alvisa',day_hours:11,night_hours:0,has_timesheet:true},{target_date:date,user_id:'b',display_name:'Марат',branch:'contract_odyssey',day_hours:11,night_hours:0,has_timesheet:true}],active:{id:123,started_at:'2026-12-21',shift_ends_at:'2099-01-01',items:[{id:'first',text:'Задача один',done:false,source:'custom'},{id:'second',text:'Задача два',done:false,source:'custom'}]}};
      });
      await context.route('**/*',async route=>{
        const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
        const js=body=>route.fulfill({contentType:'text/javascript',body});
        if(url.pathname.endsWith('.html'))return route.fulfill({contentType:'text/html',body:(await read(url.pathname.slice(1))).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});
        if(url.pathname==='/js/db.js')return js(mock);
        if(url.pathname==='/js/auth.js')return js("export async function requireSession(){return {user:{id:'fixture'}}}");
        if(url.pathname==='/js/presence.js')return js('export function startPresenceHeartbeat(){}');
        if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(){}}};');
        return route.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+'/random-picker.html');await page.evaluate(()=>import('/js/random-picker.js'));
      await page.locator('#participants').fill('Амир\nМарат\nВагиф');await page.locator('button[type=submit]').click();
      assert.ok(['Амир','Марат','Вагиф'].includes(await page.locator('#pickerResult').textContent()));
      await page.locator('#participants').fill('Амир\nАмир');await page.locator('button[type=submit]').click();assert.match(await page.locator('#pickerError').textContent(),/повторяется/);
      await page.locator('#participants').fill('Амир\nМарат');await page.locator('button[type=submit]').click();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const folder=join(tmpdir(),'alvisa-next-six');await mkdir(folder,{recursive:true});await page.screenshot({path:join(folder,`picker-${width}.png`)});
      await page.goto(base+'/schedule.html');await page.evaluate(()=>import('/js/schedule.js'));await page.locator('.schedule-person').first().waitFor();
      assert.deepEqual(await page.locator('.schedule-branch-title').allTextContents(),['CHATEAU ALVISA','Контрактное производство «Одиссей»']);
      await page.evaluate(()=>{
        const date=window.fixture.schedule[0].target_date;
        window.fixture.schedule=Array.from({length:2},(_,offset)=>{
          const next=new Date(date+'T12:00:00');next.setDate(next.getDate()+offset);
          const target_date=next.toLocaleDateString('sv-SE');
          return Array.from({length:8},(_,index)=>({target_date,user_id:String(index),display_name:'Сотрудник '+index+' Длинное отчество',branch:index<3?'contract_odyssey':'chateau_alvisa',day_hours:index<6?11:0,night_hours:0,has_timesheet:true}));
        }).flat();
      });
      await page.locator('#refreshBtn').click();await page.waitForFunction(()=>document.querySelectorAll('.schedule-workers .schedule-person').length===12);
      const checkGroups=async()=>{
        const geometry=await page.locator('.schedule-branch').evaluateAll(groups=>groups.filter(group=>group.getBoundingClientRect().height>0).map(group=>{
          const heading=group.querySelector('.schedule-branch-title').getBoundingClientRect(),list=group.querySelector('.schedule-branch-people').getBoundingClientRect();
          const cards=[...group.querySelectorAll('.schedule-person')].map(card=>card.getBoundingClientRect());
          return {headingAbove:list.top>=heading.bottom,fullWidth:Math.abs(heading.width-list.width)<1,columns:new Set(cards.map(card=>Math.round(card.left))).size,cardsBelow:cards.every(card=>card.top>=heading.bottom)};
        }));
        assert.ok(geometry.every(group=>group.headingAbove&&group.fullWidth&&group.cardsBelow),JSON.stringify(geometry));
        assert.ok(geometry.every(group=>group.columns===(width>=1680?2:1)),JSON.stringify(geometry));
      };
      await checkGroups();
      for(const summary of await page.locator('.schedule-other > summary').all())await summary.click();
      await checkGroups();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.screenshot({path:join(folder,`schedule-grouped-${width}.png`),fullPage:true});
      await page.evaluate(()=>{
        const target_date=window.fixture.schedule[0].target_date;
        window.fixture.schedule=[[3,7],[1,5],[4,7],[2,5],[2,2],[11,0],[6,2]].map(([day_hours,night_hours],i)=>({target_date,user_id:String(i),display_name:'Проверка смены '+i,branch:'chateau_alvisa',day_hours,night_hours,has_timesheet:true}));
      });
      await page.locator('#refreshBtn').click();await page.waitForFunction(()=>document.querySelector('.schedule-workers')?.textContent.includes('3/7'));
      for(const value of ['3/7','4/7','2/2']) {
        const row=page.locator('.schedule-workers .schedule-person').filter({has:page.locator('.schedule-shift-badge',{hasText:value})});
        assert.equal(await row.count(),1);
        assert.equal(await row.evaluate(node=>node.classList.contains('is-night')),true);
        assert.equal(await row.locator('.schedule-shift-badge').evaluate(node=>node.classList.contains('text-rose-200')),true);
      }
      assert.equal(await page.locator('#todayWorkCount').textContent(),'5');
      assert.equal(await page.locator('.schedule-workers .schedule-person').filter({hasText:'Проверка смены 1'}).count(),0);
      assert.equal(await page.locator('.schedule-other .schedule-person').filter({hasText:'Проверка смены 1'}).count(),1);
      const evening=page.locator('.schedule-workers .schedule-person').filter({hasText:'6/2'});
      assert.equal(await evening.evaluate(node=>node.classList.contains('is-night')),false);
      await page.goto(base+'/checklist.html');await page.evaluate(()=>import('/js/checklist.js'));await page.locator('#activeList .check-row').first().waitFor();
      await page.evaluate(()=>{window.firstRow=document.querySelector('#activeList .check-row');window.secondRow=window.firstRow.nextElementSibling;});
      await page.locator('#activeList .check-toggle').first().click();await page.waitForTimeout(1000);
      assert.equal(await page.evaluate(()=>window.firstRow===document.querySelector('#activeList .check-row')&&window.secondRow===window.firstRow.nextElementSibling),true);
      assert.equal(await page.locator('#activeList .check-toggle').first().getAttribute('aria-pressed'),'true');
      assert.match(await page.locator('#handoverOutgoing').textContent(),/Амир · Ожидает принятия/);assert.match(await page.locator('#handoverOutgoing').textContent(),/Марат · Принято/);
      await page.goto(base+'/checklist-history.html');await page.evaluate(()=>import('/js/checklistHistory.js'));await page.locator('#archiveList details').first().waitFor();
      assert.equal(await page.locator('#archiveList .item').count(),0);
      await page.locator('#archiveList summary').first().click();await page.waitForFunction(()=>document.querySelectorAll('#archiveList .item').length===1);
      await page.locator('#archiveList summary').first().click();await page.locator('#archiveList summary').first().click();assert.equal(await page.locator('#archiveList .item').count(),1);
      assert.deepEqual(errors,[]);await context.close();
    }
  } finally {await browser.close();}
});
