import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const skip = !process.env.PLAYWRIGHT_MODULE || !process.env.BUDGET_BASE_URL;
test('install onboarding is once per account, handles iPhone, installed/native apps, auth changes and a trusted install click', { skip }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE), browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const context = await browser.newContext({ viewport:{width:390,height:844},serviceWorkers:'block' });
  const base = process.env.BUDGET_BASE_URL;
  try {
    await context.addInitScript(() => { window.fixture={ user:'install-user',state:{supported:true,installed:false,native:false,ios:false,canPromptInstall:true},calls:0,outcome:'accepted',auth:null }; });
    await context.route('**/*',route=>{
      const url=new URL(route.request().url()), js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/install-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#0b0d0f}</style><button id="before">Профиль сохранён</button>'});
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:window.fixture.user}}}');
      if(url.pathname==='/js/pwa.js')return js(`export const getPwaState=()=>window.fixture.state;export async function requestPwaInstall(){window.fixture.calls++;window.fixture.trusted=navigator.userActivation.isActive;return {outcome:window.fixture.state.ios?'ios-help':window.fixture.state.canPromptInstall?window.fixture.outcome:'browser-help',state:getPwaState()}}`);
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(cb){window.fixture.auth=cb;return {data:{subscription:{unsubscribe(){window.fixture.auth=null}}}}}}}');
      return route.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/install-fixture.html');
    const start=()=>page.evaluate(async()=>{const {offerInstallAfterProfile}=await import('/js/features/installOnboarding.js');window.result=null;void offerInstallAfterProfile({user_id:window.fixture.user}).then(r=>window.result=r);});
    await start();const dialog=page.getByRole('dialog',{name:'Добавить ALVISA SALARY?',exact:true});await dialog.waitFor();
    assert.equal(await page.evaluate(()=>window.fixture.calls),0);
    for(const viewport of [{width:320,height:568},{width:390,height:844},{width:844,height:390},{width:1440,height:1000}]){
      await page.setViewportSize(viewport);const b=await dialog.boundingBox();assert.ok(b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1);
      assert.equal(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth),true);
    }
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(tmpdir(),'alvisa-install-onboarding.png')});
    await dialog.getByRole('button',{name:'Установить',exact:true}).click();await page.waitForFunction(()=>window.result==='accepted');
    assert.equal(await page.evaluate(()=>window.fixture.trusted),true);await start();await page.waitForFunction(()=>window.result==='skipped');assert.equal(await dialog.count(),0);
    await page.evaluate(()=>{window.fixture.user='iphone-user';window.fixture.state.ios=true;window.fixture.state.canPromptInstall=false;});await start();await dialog.waitFor();
    await dialog.getByRole('button',{name:'Как добавить',exact:true}).click();await dialog.getByText('Выберите «На экран Домой».',{exact:true}).waitFor();
    await page.setViewportSize({width:320,height:568});const helpBounds=await dialog.boundingBox();assert.ok(helpBounds.y>=0&&helpBounds.y+helpBounds.height<=569);
    await page.screenshot({path:join(tmpdir(),'alvisa-install-iphone.png')});
    await dialog.getByRole('button',{name:'Понятно',exact:true}).click();await page.waitForFunction(()=>window.result==='help');
    await page.evaluate(()=>{window.fixture.user='dismiss-user';window.fixture.state.ios=false;});await start();await dialog.waitFor();await page.keyboard.press('Escape');await page.waitForFunction(()=>window.result==='dismissed');
    await start();await page.waitForFunction(()=>window.result==='skipped');
    await page.evaluate(()=>{window.fixture.user='installed-user';window.fixture.state.installed=true;});await start();await page.waitForFunction(()=>window.result==='skipped');
    await page.evaluate(()=>{window.fixture.state.installed=false;window.fixture.state.native=true;});await start();await page.waitForFunction(()=>window.result==='skipped');
    await page.evaluate(()=>{window.fixture.user='unsupported-user';window.fixture.state.native=false;window.fixture.state.supported=false;});await start();await page.waitForFunction(()=>window.result==='skipped');
    await page.evaluate(()=>{window.fixture.user='switch-user';window.fixture.state.supported=true;});await start();await dialog.waitFor();
    await page.evaluate(()=>{window.fixture.user='different-user';window.fixture.auth('SIGNED_IN',{user:{id:'different-user'}});});await page.waitForFunction(()=>window.result==='aborted');assert.equal(await dialog.count(),0);
    await page.evaluate(()=>{window.fixture.user='no-storage';Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new Error('blocked')}});Object.defineProperty(window,'sessionStorage',{configurable:true,get(){throw new Error('blocked')}});});
    await start();await dialog.waitFor();await dialog.getByRole('button',{name:'Не сейчас'}).click();await start();await page.waitForFunction(()=>window.result==='skipped');
    assert.deepEqual(errors,[]);
  } finally { await context.close();await browser.close(); }
});

test('real profile completion shows installation after saving and continues to the original destination on decline', { skip }, async () => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE), browser = await chromium.launch({ executablePath:process.env.CHROME_PATH,headless:true });
  const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),base=process.env.BUDGET_BASE_URL;
  const names=[...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const db=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return structuredClone(window.fixture.profile);
    if('${name}'==='getProfilePositionOptions')return {department_key:'egais',departments:[{key:'egais',label:'ЕГАИС'}],positions:[{value:'egais_operator',label:'Оператор ЕГАИС',department_key:'egais'}]};
    if('${name}'==='updateMyProfile'){const p=args[0];Object.assign(window.fixture.profile,{display_name:p.displayName,branch:p.branch,weekly_hours:p.weeklyHours,tax_rate:p.taxRate,employment_date:p.employmentDate,oklad:p.oklad,gender:p.gender});window.fixture.saved++;return null;}
    if('${name}'.startsWith('list'))return [];return null;}`).join('\n');
  try {
    await context.addInitScript(()=>{window.fixture={saved:0,profile:{user_id:'new-profile-user',role:'user',display_name:'Новый Сотрудник',position:'egais_operator',gender:'male',branch:'chateau_alvisa',weekly_hours:40,employment_date:'2023-01-01',oklad:null}};});
    await context.route('**/*',route=>{
      const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body});if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/js/db.js')return js(db);
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:"new-profile-user"}}}export const requireSession=getSession;export async function signOut(){}');
      if(url.pathname==='/js/pwa.js')return js('export const getPwaState=()=>({supported:true,installed:false,native:false,ios:false,canPromptInstall:false});export async function requestPwaInstall(){return {outcome:"browser-help",state:getPwaState()}}');
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={rpc:async()=>({data:null,error:null}),auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}}}');
      if(url.pathname==='/saved-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><h1>Профиль сохранён</h1>'});return route.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/profile.html?completeProfile=1&next=saved-fixture.html');
    await page.locator('#okladInput').waitFor();await page.locator('#alvisaPageLoader').waitFor({state:'hidden'});
    await page.locator('#okladInput').fill('60000');await page.locator('#saveProfileBtn').click();
    const dialog=page.getByRole('dialog',{name:'Добавить ALVISA SALARY?',exact:true});await dialog.waitFor();
    assert.equal(await page.evaluate(()=>window.fixture.saved),1);assert.equal(await page.evaluate(()=>window.fixture.profile.oklad),60000);
    await page.screenshot({path:join(tmpdir(),'alvisa-install-after-profile.png')});
    await dialog.getByRole('button',{name:'Не сейчас'}).click();await page.waitForURL('**/saved-fixture.html');
    assert.equal(await page.evaluate(()=>localStorage.getItem('alvisa.install-onboarding.v1:new-profile-user')),'1');assert.deepEqual(errors,[]);
  } finally { await context.close();await browser.close(); }
});
