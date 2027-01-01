import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
test('vote reminder respects Friday/account scope, declines, deadlines, edits, auth changes and annual deep links',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,names=[...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const db=names.map(name=>`export async function ${name}(){if('${name}'==='staffAwardsContext'){window.fixture.calls++;if(window.fixture.fail)throw Error('offline');return window.fixture.context;}if('${name}'==='getMyProfile')return {user_id:window.fixture.user,role:'user',display_name:'Тестовый Сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2020-01-01',oklad:60000};if('${name}'==='staffAwardsCandidates'||'${name}'.startsWith('list'))return [];return null;}`).join('\n');
  let realNav=false;
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{window.fixture={calls:0,user:'fixture-user',fail:false,context:{eligible:true,server_now:'2026-12-18T10:00:00+03:00',periods:['month','year'].map(kind=>({kind,period_start:kind==='month'?'2026-12-01':'2026-01-01',period_end:'2027-01-01',closed:false,own:null,reveal_at:'2026-12-29T12:00:00+03:00'}))}};});
    await context.route('**/*',route=>{const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/reminder-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0b0d0f;color:#f1eee8;font-family:Inter,system-ui,sans-serif}header{position:fixed;top:0;left:0;right:0;height:68px;z-index:50;background:#15191d}main{padding:90px 20px}</style><header>ALVISA SALARY</header><main><label>Часы <input id="edit"></label></main>'});
      if(url.pathname==='/js/nav.js')return realNav?route.continue():js('');
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:window.fixture.user}}}export const requireSession=getSession;export async function signOut(){}');
      if(url.pathname==='/js/db.js')return js(db);
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={rpc:async()=>({data:null,error:null}),auth:{onAuthStateChange(cb){window.fixture.auth=cb;return {data:{subscription:{unsubscribe(){}}}}}}}');
      return route.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-18T10:00:00+03:00'));
    const start=()=>page.evaluate(async()=>{window.stopReminder=(await import('/js/features/awardReminder.js')).startAwardReminder({user_id:window.fixture.user},{delayMs:0});});
    await page.goto(base+'/reminder-fixture.html');await start();await page.getByRole('dialog',{name:'Не забудьте проголосовать'}).waitFor();
    assert.match(await page.getByRole('dialog').innerText(),/сотрудника месяца и сотрудника года/);
    for(const viewport of [{width:390,height:844},{width:320,height:568},{width:1440,height:1000}]){
      await page.setViewportSize(viewport);const box=await page.getByRole('dialog').boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.equal(await page.getByRole('dialog').evaluate(n=>{const r=n.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+10);return n.contains(top);}),true);
    }
    const images=join(tmpdir(),'alvisa-award-reminder');await mkdir(images,{recursive:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(images,'mobile.png'),animations:'disabled'});
    await page.getByRole('button',{name:'В следующую пятницу'}).click();await page.reload();await start();await page.waitForTimeout(100);assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>window.fixture.calls),0);
    // Another account in the same browser is checked independently, but voted users are not prompted.
    await page.evaluate(()=>{window.fixture.user='second-user';window.fixture.context.periods.forEach(p=>p.own={nominee_id:'fixture'});});await start();await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.fixture.calls),1);assert.equal(await page.getByRole('dialog').count(),0);
    await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();window.fixture.user='fixture-user';window.fixture.context.periods[1].own=null;});await start();await page.getByRole('dialog').waitFor();assert.doesNotMatch(await page.getByRole('dialog').innerText(),/сотрудника месяца/);
    await page.getByRole('button',{name:'Проголосовать',exact:true}).click();await page.waitForURL('**/awards.html*');await page.waitForFunction(()=>document.querySelector('#tabYear')?.getAttribute('aria-selected')==='true');
    await page.goto(base+'/reminder-fixture.html');await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();window.fixture.context.periods.forEach(p=>p.closed=true);});await start();await page.waitForTimeout(100);assert.equal(await page.getByRole('dialog').count(),0);
    await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();window.fixture.context.periods.forEach(p=>p.closed=false);window.fixture.fail=true;});await start();await page.waitForTimeout(100);assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
    await page.evaluate(()=>{window.fixture.fail=false;window.fixture.calls=0;});await page.locator('#edit').focus();await start();await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.fixture.calls),0);await page.evaluate(()=>{window.stopReminder();document.activeElement.blur();});
    await start();await page.getByRole('dialog').waitFor();await page.evaluate(()=>{window.fixture.user='another-user';window.fixture.auth('SIGNED_IN',{user:{id:'another-user'}});});await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
    await page.goto(base+'/reminder-fixture.html');await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();document.querySelector('header').remove();const mount=document.createElement('div');mount.dataset.appHeader='';document.body.prepend(mount);});realNav=true;
    await page.evaluate(()=>import('/js/nav.js'));await page.getByRole('dialog',{name:'Не забудьте проголосовать'}).waitFor();assert.equal(await page.locator('.app-top-header').count(),1);await page.getByRole('button',{name:'В следующую пятницу'}).click();
    await page.goto(base+'/reminder-fixture.html');await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
    await page.clock.setFixedTime(new Date('2026-12-19T10:00:00+03:00'));await start();await page.waitForTimeout(100);
    assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>window.fixture.calls),0);
    await page.evaluate(()=>{localStorage.setItem('alvisa.awards.reminder.v1:fixture-user','2026-12-18');window.fixture.context.server_now='2026-12-25T10:00:00+03:00';});
    await page.clock.setFixedTime(new Date('2026-12-25T10:00:00+03:00'));await start();await page.getByRole('dialog').waitFor();
    await page.getByRole('button',{name:'В следующую пятницу'}).click();const calls=await page.evaluate(()=>window.fixture.calls);
    await start();await page.waitForTimeout(100);assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.evaluate(()=>window.fixture.calls),calls);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
