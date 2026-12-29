import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
const chrome=process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe';
const stripped=async name=>(await readFile(new URL('../'+name,import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');

test('home selects one responsive image, keeps title geometry after fonts load and has no mobile overflow',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:chrome,headless:true});
  try{
    for(const width of [1920,1440,1279,390,320]){
      const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'}),requests=[];
      await context.route('**/*',async r=>{const url=new URL(r.request().url());if(url.origin!==new URL(process.env.BUDGET_BASE_URL).origin)return r.abort();
        if(url.pathname==='/index.html')return r.fulfill({contentType:'text/html',body:await stripped('index.html')});return r.continue();});
      const page=await context.newPage();page.on('request',r=>requests.push(r.url()));await page.goto(process.env.BUDGET_BASE_URL+'/index.html');
      await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(1500);
      const first=await page.locator('#homeTitle').boundingBox();await page.waitForTimeout(200);const last=await page.locator('#homeTitle').boundingBox();
      assert.ok(Math.abs(first.height-last.height)<1);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.equal(await page.locator('#homeTitle').textContent(),'ALVISA SALARY');
      const edge=await page.locator('.hero-image-motion').evaluate(node=>{
        const style=getComputedStyle(node,'::after');
        return {content:style.content,filter:style.filter,mask:style.maskImage,pointer:style.pointerEvents};
      });
      if(width>=1280){
        assert.equal(edge.content,'""');
        assert.match(edge.filter,/blur\(6px\)/);
        assert.match(edge.mask,/24%.*76%/);
        assert.equal(edge.pointer,'none');
        assert.ok(Math.abs((await page.locator('.hero-image-motion').boundingBox()).width-width)<1);
      }else assert.equal(edge.content,'none');
      const photos=requests.filter(u=>/alvisa-home-production.*webp/.test(u));assert.equal(photos.length,1);
      assert.equal(photos[0].includes('-mobile'),width<=640);
      const out=join(tmpdir(),'alvisa-first-five');await mkdir(out,{recursive:true});await page.screenshot({path:join(out,`home-${width}.png`)});
      await context.close();
    }
  }finally{await browser.close();}
});

test('registration previews department, explains expired links, allows normal sign-in and handles unavailable preview',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:chrome,headless:true});
  try{
    for(const status of ['active','expired','revoked','used_up','not_found','unavailable']){
      const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
      const js=body=>({contentType:'text/javascript',body});
      await context.route('**/*',async r=>{
        const url=new URL(r.request().url());if(url.origin!==new URL(process.env.BUDGET_BASE_URL).origin)return r.abort();
        if(url.pathname==='/login.html')return r.fulfill({contentType:'text/html',body:await stripped('login.html')});
        if(url.pathname==='/js/db.js')return r.fulfill(js(`export async function getMyProfile(){return null} export async function acceptDepartmentInvite(){throw new Error('NO_SESSION')} export async function previewDepartmentInvite(){${status==='unavailable'?"throw new Error('network');":`return {status:'${status}',department_name:'Склад готовой продукции'};`}}`));
        if(url.pathname==='/js/auth.js')return r.fulfill(js("export async function getSession(){return null} export async function signIn(){} export async function signUp(){return {session:null}} export async function requestPasswordReset(){} export async function updateMyPassword(){}"));
        if(url.pathname==='/js/supabaseClient.js')return r.fulfill(js('export const supabase={auth:{onAuthStateChange(){}}}'));
        return r.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(process.env.BUDGET_BASE_URL+'/login.html?mode=signup&invite='+'a'.repeat(48));
      await page.evaluate(()=>import('/js/login.js'));await page.waitForFunction(()=>!document.getElementById('inviteNoticeText').textContent.includes('Проверяю'));
      const invalid=!['active','unavailable'].includes(status);assert.equal(await page.locator('#submitBtn').isDisabled(),invalid);
      if(status==='active')assert.match(await page.locator('#inviteNoticeText').textContent(),/Склад готовой продукции/);
      if(invalid){
        await page.locator('#tabSignIn').click();assert.equal(await page.locator('#submitBtn').isEnabled(),true);
        await page.locator('#tabSignUp').click();await page.locator('#dismissInvite').click();
        assert.equal(await page.locator('#submitBtn').isEnabled(),true);assert.ok(!page.url().includes('invite='));
        assert.equal(await page.evaluate(()=>localStorage.getItem('alvisa_pending_department_invite')),null);
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
      await context.close();
    }
  }finally{await browser.close();}
});

test('personal calendar and agenda retain nodes and focus while edits, filters and night neighbours update',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:chrome,headless:true});
  const base=process.env.BUDGET_BASE_URL,db=await readFile(new URL('../js/db.js',import.meta.url),'utf8');
  const names=[...db.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const mock=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'view-fixture',role:'owner',display_name:'Тестовый Сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',weekly_hours:40,oklad:60000,employment_date:'2023-01-01'};
    if('${name}'==='loadTimesheet')return args[1]===11?structuredClone(window.fixture.payload):null;
    if('${name}'==='saveTimesheet'){window.fixture.saved=structuredClone(args[2]);return;}
    if('${name}'.startsWith('list')||'${name}'.startsWith('managed'))return [];return null;}`).join('\n');
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{
      window.fixture={payload:{v:5,year:2026,month:11,dayHours:Array(31).fill(0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),isHoliday:Array(31).fill(false),isTransferredOff:Array(31).fill(false),isShortDay:Array(31).fill(false)}};
      window.fixture.payload.dayHours[0]=11;window.fixture.payload.dayHours[1]=2;window.fixture.payload.nightHours[1]=2;window.fixture.payload.dayHours[2]=2;window.fixture.payload.nightHours[2]=5;
    });
    await context.route('**/*',async r=>{const url=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return r.abort();
      if(url.pathname==='/table.html')return r.fulfill({contentType:'text/html',body:await stripped('table.html')});
      if(url.pathname==='/js/db.js')return js(mock);
      if(url.pathname==='/js/auth.js')return js("export async function getSession(){return {user:{id:'view-fixture'}}}export const requireSession=getSession;export async function signOut(){}");
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(){}},rpc:async()=>({data:null,error:null})}');
      return r.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/table.html?year=2026&month=11');
    await page.evaluate(()=>import('/js/table.js'));await page.waitForFunction(()=>document.querySelectorAll('#dayRow input').length===31&&!document.querySelector('.timesheet-shell')?.inert);
    await page.locator('[data-timesheet-view-button="calendar"]').click();
    const day=i=>page.locator(`.timesheet-calendar-day[data-day-index="${i}"]`);
    const stable=await day(10).elementHandle(),changed=await day(0).elementHandle();
    await day(0).click();await page.locator('#timesheetDayEditorDay').fill('8');
    assert.equal(await page.locator('#timesheetDayEditorDay').inputValue(),'8');
    assert.equal(await stable.evaluate(n=>n.isConnected),true);assert.equal(await changed.evaluate(n=>n.isConnected),true);
    assert.match(await day(0).textContent(),/Д 8/);
    await page.locator('#timesheetDayEditorClose').click();
    const neighbouringNight=await day(1).elementHandle();
    await day(2).click();await page.locator('#timesheetDayEditorDay').fill('1');await page.locator('#timesheetDayEditorClose').click();
    assert.match(await day(1).textContent(),/10/);assert.equal(await neighbouringNight.evaluate(n=>n.isConnected),true);
    await day(2).click();await page.locator('#timesheetDayEditorDay').fill('2');await page.locator('#timesheetDayEditorClose').click();
    await page.locator('[data-timesheet-view-button="agenda"]').click();
    const agenda=page.locator('.timesheet-agenda-day[data-day-index="0"]'),held=await agenda.elementHandle();
    await agenda.click();await page.locator('#timesheetDayEditorDay').fill('11');await page.locator('#timesheetDayEditorClose').click();
    assert.equal(await held.evaluate(n=>n.isConnected),true);assert.match(await agenda.textContent(),/11/);
    await page.locator('#timesheetWorkDaysOnly').check();assert.equal(await page.locator('.timesheet-agenda-day[data-day-index="2"]').count(),0);
    await page.locator('#timesheetWorkDaysOnly').uncheck();
    assert.equal(await held.evaluate(n=>n.isConnected),true);
    await page.setViewportSize({width:390,height:844});await page.locator('[data-timesheet-view-button="calendar"]').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
