import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('winner portraits preload before month/year celebrations, fail safely and annual messages cycle', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  const photo=await readFile(new URL('../images/favicon-180.png',import.meta.url));let release;
  const result={kind:'month',period_start:'2026-12-01',winners:[{user_id:'00000000-0000-0000-0000-000000000011',display_name:'Проверка Аватарки',department_name:'ЕГАИС'}]};
  try{
    await context.addInitScript(()=>{const RealContext=window.AudioContext;window.testMusicTime=0;window.AudioContext=class extends RealContext{get currentTime(){return window.testMusicTime;}};});
    await context.route('**/*',async route=>{const url=new URL(route.request().url());
      if(url.pathname.includes('/storage/v1/object/public/avatars/')){
        if(url.pathname.endsWith('failed.webp'))return route.abort();
        await new Promise(resolve=>{release=resolve;});return route.fulfill({contentType:'image/png',body:photo});
      }
      if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/portrait-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/awards.css"><link rel="stylesheet" href="/styles/pages/award-reveal.css"><link rel="stylesheet" href="/styles/pages/annual-award.css"></head><body></body></html>'});return route.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/portrait-fixture.html');
    await page.evaluate(async result=>{const {openAwardReveal}=await import('/js/features/awardReveal.js');result.winners[0].avatar_url=result.winners[0].user_id+'/month.webp';openAwardReveal(result,{loadMessages:async()=>[{text:'Спасибо за внимательность и помощь коллегам.'}]});},result);
    await page.waitForTimeout(200);assert.equal(await page.locator('.award-reveal').getAttribute('data-ready'),'false');assert.equal(await page.locator('.award-loading').isVisible(),true);
    release();await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.ready==='true');
    assert.equal(await page.locator('.award-winner-avatar').isVisible(),true);assert.equal(await page.locator('.award-winner-monogram').isVisible(),false);
    await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.phase==='3');await page.waitForTimeout(900);
    assert.equal(await page.locator('.award-winner-avatar').evaluate(n=>n.complete&&n.naturalWidth>0),true);
    const name=await page.locator('.award-winners').boundingBox(),message=await page.locator('.award-monthly-messages').boundingBox();assert.ok(name.y+name.height<=message.y);
    await page.screenshot({path:`${process.env.TEMP}/alvisa-month-avatar-mobile.png`});await page.keyboard.press('Escape');
    await page.evaluate(async result=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');result.kind='year';result.winners[0].avatar_url=result.winners[0].user_id+'/year.webp';openAnnualAwardReveal(result,{loadMessages:async()=>[{text:'Первое обоснование для сотрудника года.'},{text:'Второе обоснование: всегда помогает своей команде.'}]});},result);
    await page.waitForTimeout(200);assert.equal(await page.locator('.annual-award').getAttribute('data-playback'),'loading');release();
    await page.waitForFunction(()=>['playing','paused'].includes(document.querySelector('.annual-award').dataset.playback));if(await page.locator('.annual-start').isVisible())await page.locator('.annual-start').click();
    await page.evaluate(()=>{window.testMusicTime=43;});await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='winner');
    assert.equal(await page.locator('.annual-avatar').isVisible(),true);assert.equal(await page.locator('.annual-monogram').isVisible(),false);assert.match(await page.locator('.annual-messages').textContent(),/Первое обоснование/);
    const first=await page.locator('.annual-messages').textContent();await page.evaluate(()=>{window.testMusicTime=51;});await page.waitForFunction(text=>document.querySelector('.annual-messages').textContent!==text,first);
    await page.screenshot({path:`${process.env.TEMP}/alvisa-year-avatar-mobile.png`});await page.keyboard.press('Escape');
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(async result=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');result.winners[0].avatar_url=result.winners[0].user_id+'/failed.webp';openAnnualAwardReveal(result,{music:''});},result);
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='winner');assert.equal(await page.locator('.annual-monogram').isVisible(),true);assert.equal(await page.locator('.annual-avatar').count(),0);
    await page.keyboard.press('Escape');assert.deepEqual(errors,[]);
  }finally{release?.();await context.close();await browser.close();}
});
