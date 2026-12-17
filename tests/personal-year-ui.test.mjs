import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMoneyPinSecret} from '../js/moneyPrivacy.js';
import {getProductionCalendarMonth} from '../js/productionCalendar.js';
import {buildPersonalYearReview} from '../js/features/personalYearStats.js';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
test('personal annual tab: own reads, responsive layout, money protection, stale requests, account change and empty state',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,names=[...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const secret=await createMoneyPinSecret('1234');
  const db=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'fixture-user',role:'user',weekly_hours:40,branch:window.fixture.branch,hide_money:true,...${JSON.stringify(secret)}};
    if('${name}'==='staffAwardsContext')return {eligible:true,periods:['month','year'].map(kind=>({kind,period_start:kind==='month'?'2026-12-01':'2026-01-01',period_end:'2027-01-01',reveal_at:'2026-12-29T12:00:00+03:00',closed:false}))};
    if('${name}'==='listMyTimesheetsByYear'){
      window.fixture.calls.push(args);const year=args[0],delay=window.fixture.delay;
      if(delay&&year===2025)await new Promise(r=>setTimeout(r,delay));
      if(window.fixture.fail)throw Error('NETWORK');if(year<2025)return [];
      const rows=[{year,month:0,payload:{year,month:0,dayHours:Array.from({length:31},(_,i)=>i<20?11:0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),isHoliday:Array(31).fill(false),isTransferredOff:Array(31).fill(false),isShortDay:Array(31).fill(false),paySummary:{actual:{net:year===2026?72000:12345,confirmedAt:'2026-02-10'}}}}];
      const p=rows[0].payload;
      if(window.fixture.variant==='night'){p.dayHours[0]=3;p.nightHours[0]=7;p.dayHours[1]=1;p.nightHours[1]=5;p.leaveType[2]='sick';p.leaveType[3]='vac_paid';}
      if(window.fixture.variant==='overwork')p.dayHours.fill(11);
      return rows;
    }
    if('${name}'==='staffAwardsVote')throw Error('No vote writes allowed');
    if('${name}'.startsWith('list')||'${name}'==='staffAwardsCandidates')return [];return null;}`).join('\n');
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{window.fixture={calls:[],delay:0,fail:false,unlocked:false,user:'fixture-user'};});
    await context.route('**/*',route=>{const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/js/db.js')return js(db);
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:window.fixture.user}}}export const requireSession=getSession;export async function signOut(){}');
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={auth:{onAuthStateChange(cb){window.fixture.auth=cb;return {data:{subscription:{unsubscribe(){}}}}}},rpc:async()=>({data:null,error:null})}');
      return route.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/awards.html');await page.locator('#awardsStatus').filter({hasText:'Загружаю'}).waitFor({state:'hidden'});await page.locator('#alvisaPageLoader').waitFor({state:'hidden'});
    assert.equal((await page.evaluate(()=>window.fixture.calls)).length,0,'personal tables are lazy');
    await page.locator('#tabMyYear').click();await page.locator('.personal-year-hours strong').waitFor();
    assert.equal(await page.locator('#tabMyYear').getAttribute('aria-selected'),'true');assert.equal(await page.locator('#awardsPanel').isVisible(),false);
    assert.equal(await page.locator('.personal-year-hours strong').textContent(),'220 ч');
    assert.equal(await page.locator('#personalYearPanel details').count(),0);
    assert.doesNotMatch(await page.locator('#personalYearPanel').innerText(),/Сумма известна для|подтверждено выплат|Помесячно и о расчёте|Некоторые отпускные или больничные отдельно/);
    assert.match(await page.locator('.personal-year-hours').innerText(),/Это 9 полных суток на работе\./);
    assert.doesNotMatch(await page.locator('.personal-year-hours').innerText(),/фильм/);
    const metric=title=>page.locator('.personal-year-metric').filter({has:page.getByRole('heading',{name:title,exact:true})});
    assert.equal(await metric('Ночные смены').locator('del').textContent(),'(шутка)');
    assert.match(await metric('Больничные').innerText(),/0 дн\.\s+Богатырское здоровье/);
    assert.match(await metric('Дни отпуска').innerText(),/Выгорание - зло/);
    assert.match(await metric('Работа в праздники').innerText(),/На работу как на праздник!/);
    assert.match(await metric('Баланс часов за год').innerText(),/Работа не волк, братан/);
    assert.doesNotMatch(await page.locator('#personalYearPanel').innerText(),/По сохранённым табелям:|Текущий месяц включён|эпиз\.|Соседние дни с кодом/);
    assert.equal(await page.locator('.personal-year-money>.personal-year-value').textContent(),'•••');
    assert.doesNotMatch(await page.locator('#personalYearPanel').innerText(),/72\s*000|120 шт/);
    await page.getByRole('button',{name:'Показать заработок'}).click();await page.locator('.money-pin-modal .money-pin-input').fill('0000');await page.locator('.money-pin-modal').getByRole('button',{name:'Показать',exact:true}).click();await page.getByText('Неверный PIN-код. Попробуйте ещё раз.').waitFor();assert.equal(await page.locator('.personal-year-money>.personal-year-value').textContent(),'•••');
    await page.locator('.money-pin-modal .money-pin-input').fill('1234');await page.locator('.money-pin-modal').getByRole('button',{name:'Показать',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.personal-year-money>.personal-year-value').textContent.includes('72'));assert.match(await page.locator('.personal-year-comparison').textContent(),/120 шт/);
    const screenshots=join(tmpdir(),'alvisa-personal-year');await mkdir(screenshots,{recursive:true});await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:join(screenshots,'personal-year-desktop.png'),fullPage:true});
    for(const width of [390,320]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);const tabs=await page.locator('[role=tab]').evaluateAll(tabs=>tabs.map(t=>({x:t.getBoundingClientRect().x,right:t.getBoundingClientRect().right})));assert.ok(tabs.every(t=>t.x>=0&&t.right<=width));}
    await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(screenshots,'personal-year-mobile.png'),fullPage:true});
    await page.locator('#tabMyYear').focus();await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('#tabYear').getAttribute('aria-selected'),'true');await page.keyboard.press('End');await page.locator('.personal-year-hours strong').waitFor();assert.equal(await page.locator('.personal-year-money>.personal-year-value').textContent(),'•••');
    await page.evaluate(()=>{window.fixture.variant='night';});await page.locator('#awardsRefresh').click();await page.locator('.personal-year-hours strong').waitFor();
    assert.match(await metric('Ночные смены').innerText(),/В твоём случае — 6 ч\./);
    assert.match(await metric('Больничные').innerText(),/1 дн\.\s+Здоровье важнее производственного плана/);
    assert.match(await metric('Дни отпуска').innerText(),/Работа подождала\. И правильно\./);
    await page.evaluate(()=>{window.fixture.variant='overwork';});await page.locator('#awardsRefresh').click();await page.locator('.personal-year-hours strong').waitFor();assert.match(await metric('Баланс часов за год').innerText(),/Брат, ты уже борщишь/);
    await page.evaluate(()=>{window.fixture.variant='';});
    await page.evaluate(()=>{window.fixture.delay=500;});await page.selectOption('#personalYearSelect','2025');await page.selectOption('#personalYearSelect','2026');await page.locator('.personal-year-hours strong').waitFor();await page.waitForTimeout(650);assert.match(await page.locator('.personal-year-heading h2').textContent(),/2026/);
    await page.selectOption('#personalYearSelect','2024');await page.getByRole('status').filter({hasText:'нет сохранённых'}).waitFor();assert.equal(await page.locator('.personal-year-money').count(),0);
    await page.evaluate(()=>{window.fixture.fail=true;});await page.selectOption('#personalYearSelect','2026');await page.getByRole('button',{name:'Повторить загрузку'}).waitFor();
    await page.evaluate(()=>{window.fixture.fail=false;});await page.getByRole('button',{name:'Повторить загрузку'}).click();await page.locator('.personal-year-hours strong').waitFor();
    assert.ok((await page.evaluate(()=>window.fixture.calls)).every(args=>args.length===2&&args[1].withPayload===true));
    await page.evaluate(()=>{window.fixture.branch='chateau_alvisa';});await page.locator('#awardsRefresh').click();await page.locator('.personal-year-hours strong').waitFor();
    const marks=await getProductionCalendarMonth(2026,0,{branch:'chateau_alvisa'}),expected=buildPersonalYearReview([{year:2026,month:0,payload:{dayHours:Array.from({length:31},(_,i)=>i<20?11:0),nightHours:Array(31).fill(0),...marks}}],2026,{weekly_hours:40},Date.parse('2026-12-17')).annualBalance;
    assert.equal(await page.locator('.personal-year-metric').filter({hasText:'Баланс часов за год'}).locator('strong').textContent(),`+${expected} ч`);
    await page.evaluate(()=>{window.fixture.user='another-user';window.fixture.auth('SIGNED_IN',{user:{id:'another-user'}});});assert.equal(await page.locator('.personal-year-hours').count(),0);assert.match(await page.locator('#personalYearPanel').innerText(),/Аккаунт изменился/);
    assert.deepEqual(errors,[]);
    await page.goto(base+'/awards.html?tab=review&year=2024');await page.getByRole('status').filter({hasText:'нет сохранённых'}).waitFor();assert.equal(await page.locator('#awardsPanel').isVisible(),false);
  }finally{await context.close();await browser.close();}
});
