import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');

test('guide, release archive, QR downloads, setting drafts and announcement drafts fit desktop/mobile',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const base=process.env.BUDGET_BASE_URL;
  const names=[...(await read('js/db.js')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const db=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'fixture',role:'owner'};
    if('${name}'==='getMyDepartmentMembershipKey')return 'egais';
    if('${name}'==='listAllDepartments')return [{key:'egais',name:'Отдел ЕГАИС'},{key:'warehouse',name:'Склад'}];
    if('${name}'==='getMyManagedDepartment')return {key:'egais',name:'Отдел ЕГАИС'};
    if('${name}'==='updateMyProfileFields'){window.fixture.patches.push(args[0]);return;}
    return null;}`).join('\n');
  try{
    for(const width of [1440,390]){
      const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
      await context.addInitScript(()=>window.fixture={patches:[]});
      await context.route('**/*',async r=>{
        const url=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',body});
        if(url.origin!==new URL(base).origin)return r.abort();
        if(url.pathname.endsWith('.html'))return r.fulfill({contentType:'text/html',body:(await read(url.pathname.slice(1))).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});
        if(url.pathname==='/js/db.js')return js(db);
        if(url.pathname==='/js/auth.js')return js("export async function requireSession(){return {user:{id:'fixture'}}};export const getSession=requireSession;");
        if(url.pathname==='/js/presence.js')return js('export function startPresenceHeartbeat(){}');
        if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(){}}};');
        if(url.pathname==='/js/pwa.js')return js("export function getPwaState(){return {supported:false}};export async function activatePwaUpdate(){};export async function checkForPwaUpdate(){};export async function requestPwaInstall(){};");
        if(url.pathname==='/js/errorLogger.js')return js('export function reportHandledClientError(){}');
        if(url.pathname==='/js/pushNotifications.js')return js("export async function getPushNotificationState(){return {supported:false}};export async function disablePushNotifications(){};export async function enablePushNotifications(){};export function getPushFailureReason(){return ''};export async function sendPushTestNotification(){};");
        return r.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+'/budget-help.html');await page.evaluate(()=>import('/js/budget-help.js'));
      assert.equal(await page.locator('.guide-toc').evaluate(node=>node.open),width>900);
      if(width<900)await page.locator('.guide-toc > summary').click();
      await page.locator('.guide-toc a[href="#checkpoints"]').click();
      if(width<900)assert.equal(await page.locator('.guide-toc').evaluate(node=>node.open),false);
      assert.ok((await page.locator('#checkpoints').boundingBox()).y>=0);
      await page.goto(base+'/updates.html');await page.evaluate(()=>import('/js/updates.js'));
      assert.equal(await page.locator('main > .updates-list > article').count(),3);
      assert.ok(await page.locator('.updates-archive article').count()>0);
      assert.equal(await page.locator('.updates-archive').first().evaluate(node=>node.open),false);
      await page.goto(base+'/support.html');await page.evaluate(()=>import('/js/support.js'));
      for(const bank of ['tbank','sber','ozon']){
        await page.locator(`[data-bank="${bank}"]`).click();
        assert.ok((await page.locator('#saveQr').getAttribute('href')).includes(bank));
        assert.ok((await page.locator('#saveQr').getAttribute('download')).includes(bank));
      }
      await page.goto(base+'/calculator.html');await page.evaluate(()=>import('/js/app.js'));
      await page.locator('#oklad').fill('50000,25');await page.locator('#normHours').click();
      assert.match(await page.locator('#oklad').inputValue(),/50\s000,25/);
      await page.locator('#oklad').click();assert.equal(await page.locator('#oklad').inputValue(),'50000,25');
      await page.goto(base+'/settings.html');await page.evaluate(()=>import('/js/settings.js'));
      await page.waitForFunction(()=>document.getElementById('statusPill').textContent.includes('Настройки загружены'));
      assert.equal(await page.locator('#saveSettingsBtn').isDisabled(),true);
      await page.locator('label[for="autoCollapseTablePanelsToggle"]').click();
      assert.equal(await page.locator('#saveSettingsBtn').isEnabled(),true);
      assert.equal(await page.locator('#autoCollapseTablePanelsToggle').getAttribute('data-unsaved'),'true');
      await page.locator('label[for="autoCollapseTablePanelsToggle"]').click();assert.equal(await page.locator('#saveSettingsBtn').isDisabled(),true);
      await page.locator('label[for="autoCollapseTablePanelsToggle"]').click();await page.locator('#saveSettingsBtn').click();
      await page.waitForFunction(()=>window.fixture.patches.length===1);assert.equal(await page.locator('#saveSettingsBtn').isDisabled(),true);
      await page.goto(base+'/announcements.html');await page.evaluate(()=>import('/js/announcements.js'));
      await page.locator('#audienceSelect option[value="egais"]').waitFor({state:'attached'});
      await page.locator('#audienceSelect').selectOption('egais');
      await page.locator('#titleInput').fill('Смена');await page.locator('#bodyInput').fill('Сохранённый черновик');
      await page.locator('#audienceSelect').selectOption('warehouse');assert.equal(await page.locator('#bodyInput').inputValue(),'');
      await page.locator('#bodyInput').fill('Другой получатель');
      await page.locator('#audienceSelect').selectOption('egais');assert.equal(await page.locator('#bodyInput').inputValue(),'Сохранённый черновик');
      await page.reload();await page.evaluate(()=>import('/js/announcements.js'));await page.locator('#audienceSelect option[value="egais"]').waitFor({state:'attached'});
      await page.locator('#audienceSelect').selectOption('egais');assert.equal(await page.locator('#bodyInput').inputValue(),'Сохранённый черновик');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const folder=join(tmpdir(),'alvisa-remaining-pages');await mkdir(folder,{recursive:true});await page.screenshot({path:join(folder,`announcements-${width}.png`),fullPage:true});
      assert.deepEqual(errors,[]);await context.close();
    }
  }finally{await browser.close();}
});

test('enterprise map is nonblank, responsive, interactive and recovers after WebGL context loss',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
      await page.goto(process.env.BUDGET_BASE_URL+'/random-picker.html');
      const style=(await read('screen-saver.html')).match(/<style>([\s\S]*?)<\/style>/)[1];
      await page.setContent(`<style>${style}#map{position:relative;width:100vw;height:100dvh}#mapCanvas{width:100%;height:100%}</style><div id="map"><canvas id="mapCanvas"></canvas><div id="labels" class="map-label-layer"></div></div>`);
      await page.evaluate(async base=>{
        const {createEnterpriseMap3d}=await import(base+'/js/enterpriseMap3d.js');
        window.mapScene=createEnterpriseMap3d({canvas:document.getElementById('mapCanvas'),labelLayer:document.getElementById('labels'),onBuildingSelect:id=>{window.selectedBuilding=id;void window.mapScene.focusBuilding(id);}});window.mapScene.setActive(true);
      },process.env.BUDGET_BASE_URL);
      await page.waitForTimeout(500);
      const first=await page.locator('#mapCanvas').screenshot();
      const colors=await page.evaluate(async encoded=>{
        const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),char=>char.charCodeAt(0))],{type:'image/png'}));
        const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;const ctx=c.getContext('2d');ctx.drawImage(bitmap,0,0);
        const bytes=ctx.getImageData(0,0,c.width,c.height).data,set=new Set();for(let i=0;i<bytes.length;i+=160)set.add([bytes[i],bytes[i+1],bytes[i+2]].join(','));return set.size;
      },first.toString('base64'));assert.ok(colors>100,`blank map (${colors} colors)`);
      await page.locator('#labels button[data-building="production"]').click();await page.waitForTimeout(1200);assert.ok(await page.evaluate(()=>window.selectedBuilding));
      const after=await page.locator('#mapCanvas').screenshot();assert.notDeepEqual(first,after);
      await page.evaluate(()=>{window.mapGL=document.getElementById('mapCanvas').getContext('webgl2');window.loss=window.mapGL.getExtension('WEBGL_lose_context');window.loss.loseContext();});
      await page.getByText('3D временно недоступно',{exact:true}).waitFor();
      await page.waitForTimeout(200);await page.evaluate(()=>window.loss.restoreContext());
      await page.getByText('3D временно недоступно',{exact:true}).waitFor({state:'hidden'});
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const folder=join(tmpdir(),'alvisa-remaining-pages');await mkdir(folder,{recursive:true});await page.screenshot({path:join(folder,`map-${width}.png`)});
      await page.close();
    }
  }finally{await browser.close();}
});

test('employee cards are reused during search and analytics cancels outdated chunk rendering on 3000 rows',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  const names=[...(await read('js/db.js')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const mock=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'fixture',role:'owner'};
    if('${name}'==='listAllDepartments')return [{key:'egais',name:'Отдел ЕГАИС'}];
    if('${name}'==='ownerListUsers')return window.fixture.users;
    if('${name}'==='leaderListDepartmentUsers')return {users:window.fixture.users,department_key:'egais',department_name:'ЕГАИС'};
    if('${name}'==='ownerListPayrollAnalytics')return Array.from({length:3000},(_,i)=>({user_id:'u'+i,display_name:i%2?'Казанфаров Семён':'Другой сотрудник',year:2026,month:i%12,department_key:'egais',department_name:'ЕГАИС',calculated_net:1000,actual_net:900,net_diff:-100,net_diff_percent:-10}));
    return [];}`).join('\n');
  try{
    await context.addInitScript(()=>window.fixture={users:[{user_id:'a',display_name:'Казанфаров Семён Амир',position:'egais_operator',department_key:'egais',department_name:'ЕГАИС',profile_complete:true},{user_id:'b',display_name:'Другой сотрудник',position:'egais_operator',department_key:'egais',department_name:'ЕГАИС',profile_complete:true}]});
    await context.route('**/*',async r=>{const url=new URL(r.request().url()),js=body=>r.fulfill({contentType:'text/javascript',body});if(url.origin!==new URL(base).origin)return r.abort();
      if(url.pathname.endsWith('.html'))return r.fulfill({contentType:'text/html',body:(await read(url.pathname.slice(1))).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'')});
      if(url.pathname==='/js/db.js')return js(mock);
      if(url.pathname==='/js/auth.js')return js("export async function requireSession(){return {user:{id:'fixture'}}};export const getSession=requireSession;export async function signOut(){}");
      if(url.pathname==='/js/presence.js')return js('export function startPresenceHeartbeat(){}');
      if(url.pathname==='/js/features/ownerPerformance.js')return js('export async function loadOwnerPerformance(){}');
      return r.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/owner-users.html');await page.evaluate(()=>import('/js/owner-users.js'));await page.waitForFunction(()=>document.querySelectorAll('.owner-user-card').length===2);
    await page.locator('.owner-user-card').filter({hasText:'Казанфаров'}).evaluate(node=>window.firstCard=node);
    await page.locator('#searchInput').fill('семен КАЗАНФАРОВ');assert.equal(await page.locator('.owner-user-card').count(),1);
    assert.equal(await page.evaluate(()=>window.firstCard===document.querySelector('.owner-user-card')),true);
    await page.locator('#searchInput').fill('');assert.equal(await page.locator('.owner-user-card').count(),2);
    await page.goto(base+'/department-users.html');await page.evaluate(()=>import('/js/department-users.js'));await page.waitForFunction(()=>document.querySelectorAll('.department-user-row').length===2);
    await page.evaluate(()=>window.firstCard=document.querySelector('.department-user-row'));
    await page.locator('#employeeSearch').fill('семен оператор');assert.equal(await page.locator('.department-user-row').count(),1);
    assert.equal(await page.evaluate(()=>window.firstCard===document.querySelector('.department-user-row')),true);
    await page.goto(base+'/owner-analytics.html');await page.evaluate(()=>import('/js/owner-analytics.js'));
    await page.locator('#searchInput').fill('семен казанфаров');
    await page.waitForFunction(()=>document.querySelectorAll('#analyticsBody tr').length===1500);
    assert.equal(await page.locator('#analyticsBody tr').filter({hasText:'Другой сотрудник'}).count(),0);
    await page.locator('#searchInput').fill('нет такого сотрудника');await page.waitForFunction(()=>document.querySelectorAll('#analyticsBody tr').length===0);
    await page.waitForTimeout(300);assert.equal(await page.locator('#analyticsBody tr').count(),0);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
