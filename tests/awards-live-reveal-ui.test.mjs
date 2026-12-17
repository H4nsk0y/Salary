import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {demoCandidates} from '../js/features/awardsDemo.js';

test('ordinary users get the same musical monthly ceremony on the live page, only after results exist', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,names=[...(await readFile(new URL('../js/db.js',import.meta.url),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
  const result={kind:'month',period_start:'2026-12-01',winners:demoCandidates.slice(0,2),total_votes:10};
  const db=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'ordinary-user',role:'user',display_name:'Сотрудник'};
    if('${name}'==='staffAwardsCandidates')return ${JSON.stringify(demoCandidates)};
    if('${name}'==='staffAwardsContext')return {eligible:true,server_now:'2026-12-17T12:00:00+03:00',periods:['month','year'].map(kind=>({kind,period_start:kind==='month'?'2026-12-01':'2026-01-01',period_end:kind==='month'?'2027-01-01':'2027-01-01',reveal_at:kind==='month'?'2026-12-28T12:00:00+03:00':'2026-12-29T12:00:00+03:00',closed:window.fixture.closed,own:null,previous_result:kind==='month'&&window.fixture.closed?${JSON.stringify(result)}:null}))};
    if('${name}'==='staffAwardsMessages'){window.fixture.messages=args;return [{text:'Спасибо за внимательность и поддержку команды.',nominee_name:'Алексей Примеров'}];}
    if('${name}'==='staffAwardsVote')throw new Error('Votes are not part of this fixture');
    if('${name}'.startsWith('list')||'${name}'.startsWith('ownerList'))return [];return null;}`).join('\n');
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{window.fixture={closed:false,audioTime:0};const RealContext=window.AudioContext;window.AudioContext=class extends RealContext{get currentTime(){return window.fixture.audioTime;}};});
    await context.route('**/*',route=>{const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body});
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/js/db.js')return js(db);
      if(url.pathname==='/js/auth.js')return js('export async function getSession(){return {user:{id:"ordinary-user"}}}export const requireSession=getSession;export async function signOut(){}');
      if(url.pathname==='/js/supabaseClient.js')return js('export const supabase={rpc:async()=>({data:null,error:null})}');
      return route.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/awards.html');
    await page.waitForFunction(()=>document.querySelectorAll('.awards-person').length===6);await page.locator('#alvisaPageLoader').waitFor({state:'detached'});
    assert.equal(await page.getByRole('button',{name:'Экран поздравления'}).count(),0);
    await page.evaluate(()=>{window.fixture.closed=true;});await page.locator('#awardsRefresh').click();
    await page.getByRole('button',{name:'Экран поздравления'}).click();await page.waitForFunction(()=>['playing','paused'].includes(document.querySelector('.award-reveal')?.dataset.playback));
    if(await page.locator('.award-resume').isVisible())await page.locator('.award-resume').click();
    assert.equal(await page.locator('.award-reveal').getAttribute('data-music-sync'),'true');assert.equal(await page.locator('.award-winner-name').first().isVisible(),false);
    await page.evaluate(()=>{window.fixture.audioTime=11.99;});await page.waitForFunction(()=>Number(document.querySelector('.award-reveal').dataset.musicTime)>=11.99);assert.equal(await page.locator('.award-winner-name').first().isVisible(),false);
    await page.evaluate(()=>{window.fixture.audioTime=12.016;});await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.phase==='3');
    assert.equal(await page.locator('.award-winner-name').count(),2);assert.equal(await page.locator('.award-winner-name').first().isVisible(),true);
    assert.ok(Number(await page.locator('.award-reveal').evaluate(n=>n.style.getPropertyValue('--beat-pulse')))>.8);
    assert.deepEqual(await page.evaluate(()=>window.fixture.messages),['month','2026-12-01']);
    await page.evaluate(()=>{window.fixture.audioTime=13.1;});await page.waitForFunction(()=>document.querySelector('.award-monthly-message').textContent.includes('Спасибо за внимательность'));
    await page.keyboard.press('Escape');assert.equal(await page.locator('.award-reveal').count(),0);assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
