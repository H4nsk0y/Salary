import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
test('cooperative month rendering yields, stays locked, restores failures and rejects stale/account-changed commits',{skip,timeout:120000},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,html=(await readFile(new URL('../admin.html',import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  const source=await readFile(new URL('../js/admin.js',import.meta.url),'utf8'),start=source.lastIndexOf('(async () => {');
  const db=await readFile(new URL('../js/db.js',import.meta.url),'utf8'),names=[...db.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const mock=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='listManagedDepartmentMembers')return window.fixture.members;
    if('${name}'==='managedLoadTimesheets'){const n=new Date(args[1],args[2]+1,0).getDate();return args[0].map(user_id=>({user_id,updated_at:null,payload:{v:5,year:args[1],month:args[2],dayHours:Array(n).fill(8),nightHours:Array(n).fill(0),leaveType:Array(n).fill(null),shiftComments:Array(n).fill('')}}));}
    if('${name}'.startsWith('managedSave')){window.fixture.writes++;throw new Error('Unexpected save');}return [];}`).join('\n');
  const harness=`
    window.fixture={members:Array.from({length:80},(_,i)=>({user_id:'fixture-'+i,display_name:'Фикстура '+i,gender:'male',branch:i<64?CHATEAU_ALVISA_BRANCH:ODYSSEY_BRANCH,weekly_hours:40,position:'egais_operator',employment_date:'2023-01-01'})),writes:0,holds:0,yields:0};
    const originalTimeout=window.setTimeout.bind(window);window.setTimeout=(callback,delay,...args)=>originalTimeout(()=>{if(delay===0)window.fixture.yields++;callback(...args);},delay);
    year=2026;month=11;currentUserId='fixture-owner';currentProfile={user_id:currentUserId,role:'owner'};managedDepartment={key:'egais',name:'Отдел ЕГАИС'};
    resetMonthArrays(window.fixture.members);buildTable();monthDataLoaded=true;
    window.__render={load:loadCurrentMonth,snapshot:()=>({month,loaded:monthDataLoaded,count:teamStates.length,fields:matrixBody.querySelectorAll('input.input-hour').length+matrixBodyOdyssey.querySelectorAll('input.input-hour').length}),shell:()=>document.querySelector('.admin-shell').inert};`;
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try{
    await context.route('**/*',r=>{const url=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return r.abort();
      if(url.pathname==='/admin.html')return r.fulfill({contentType:'text/html',body:html});
      if(url.pathname==='/js/admin.js')return js(source.slice(0,start)+harness);
      if(url.pathname==='/js/db.js')return js(mock);
      if(url.pathname==='/js/auth.js')return js("export async function getSession(){if(window.fixture.holdNext){window.fixture.holdNext=false;window.fixture.holds++;return new Promise(resolve=>window.fixture.resume=resolve)}return {user:{id:'fixture-owner'}}}export const requireSession=getSession;export async function signOut(){}");
      if(url.pathname==='/js/presence.js')return js('export function startPresenceHeartbeat(){}');
      if(url.pathname==='/js/performanceTelemetry.js')return js('export function beginPageTiming(){return ()=>{}}');
      if(url.pathname==='/js/productionCalendar.js')return js("export async function getProductionCalendarMonth(y,m){if(window.fixture.failMonth===m)throw new Error('Fixture load failure');const n=new Date(y,m+1,0).getDate();return {isHoliday:Array(n).fill(false),isTransferredOff:Array(n).fill(false),isShortDay:Array(n).fill(false)}}export function shouldApplyProductionCalendar(){return false}");
      return r.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/admin.html');
    await page.evaluate(async()=>{document.getElementById('alvisaPageLoader')?.remove();await import('/js/admin.js');window.fixture.holdNext=true;window.first=window.__render.load(2026,1);});
    await page.waitForFunction(()=>window.fixture.holds===1);
    assert.equal(await page.evaluate(()=>window.__render.shell()),true);assert.equal((await page.evaluate(()=>window.__render.snapshot())).loaded,false);
    assert.ok(await page.evaluate(()=>window.fixture.yields>2));assert.equal(await page.locator('#matrixBody input.input-hour').count(),0);
    await page.evaluate(()=>window.fixture.resume({user:{id:'fixture-owner'}}));assert.equal(await page.evaluate(()=>window.first),true);
    assert.deepEqual(await page.evaluate(()=>window.__render.snapshot()),{month:1,loaded:true,count:80,fields:80*56});assert.equal(await page.evaluate(()=>window.__render.shell()),false);
    await page.evaluate(()=>{window.fixture.failMonth=2;});assert.equal(await page.evaluate(()=>window.__render.load(2026,2)),false);
    assert.deepEqual(await page.evaluate(()=>window.__render.snapshot()),{month:1,loaded:true,count:80,fields:80*56});
    await page.evaluate(()=>{window.fixture.failMonth=null;window.fixture.holdNext=true;window.stale=window.__render.load(2026,2);});
    await page.waitForFunction(()=>window.fixture.holds===2);
    assert.equal(await page.evaluate(()=>window.__render.load(2026,3)),true);
    await page.evaluate(()=>window.fixture.resume({user:{id:'fixture-owner'}}));assert.equal(await page.evaluate(()=>window.stale),false);
    assert.deepEqual(await page.evaluate(()=>window.__render.snapshot()),{month:3,loaded:true,count:80,fields:80*60});
    await page.evaluate(()=>{window.fixture.holdNext=true;window.changed=window.__render.load(2026,4);});await page.waitForFunction(()=>window.fixture.holds===3);
    await page.evaluate(()=>window.fixture.resume({user:{id:'another-user'}}));assert.equal(await page.evaluate(()=>window.changed),false);
    assert.equal((await page.evaluate(()=>window.__render.snapshot())).fields,0);assert.equal((await page.evaluate(()=>window.__render.snapshot())).loaded,false);
    assert.equal(await page.evaluate(()=>window.fixture.writes),0);assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
