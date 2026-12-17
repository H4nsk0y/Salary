import test from 'node:test';
import assert from 'node:assert/strict';

test('test monthly ceremony preloads the real track, reveals at 12 seconds and shakes the name on bass', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{const RealContext=window.AudioContext;window.AudioContext=class extends RealContext{constructor(...args){super(...args);window.monthlyContext=this;}};});
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/monthly-music-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/awards.css"><link rel="stylesheet" href="/styles/pages/award-reveal.css"></head><body></body></html>'});return route.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/monthly-music-fixture.html');
    await page.evaluate(async()=>{const {openAwardReveal}=await import('/js/features/awardReveal.js');const {MONTHLY_AWARD_MUSIC}=await import('/js/features/monthlyAwardMusic.js');openAwardReveal({kind:'month',period_start:'2026-12-01',winners:[{display_name:'Алексей Примеров',department_name:'ЕГАИС'}]}, {music:MONTHLY_AWARD_MUSIC,musicSync:true,loadMessages:async()=>[{text:'Помогает коллегам и внимательно выполняет свою работу.'}]});});
    await page.waitForFunction(()=>['playing','paused','error'].includes(document.querySelector('.award-reveal').dataset.playback));if(await page.locator('.award-resume').isVisible())await page.locator('.award-resume').click();
    await page.waitForFunction(()=>Number(document.querySelector('.award-reveal').dataset.musicTime)>11.5);
    assert.equal(await page.locator('.award-winner-name').isVisible(),false);
    await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.phase==='3');
    const reveal=Number(await page.locator('.award-reveal').getAttribute('data-music-time'));assert.ok(reveal>=12&&reveal<12.25,`name revealed at ${reveal}s`);
    assert.equal(await page.locator('.award-winner-name').isVisible(),true);assert.equal(await page.locator('.award-winners').evaluate(n=>getComputedStyle(n).transitionDuration),'0s');
    const samples=[];
    for(let i=0;i<32;i++){await page.waitForTimeout(100);samples.push(await page.locator('.award-reveal').evaluate(n=>({time:Number(n.dataset.musicTime),scale:Number(n.style.getPropertyValue('--bass-scale'))})));}
    assert.ok(new Set(samples.map(s=>s.scale)).size>5,'name should move');
    assert.ok(samples.some(s=>s.time>13.2&&s.scale>1.008),'bass should trigger new pulses after the initial reveal');
    await page.screenshot({path:`${process.env.TEMP}/alvisa-month-music-desktop.png`});await page.setViewportSize({width:390,height:844});
    const box=await page.locator('.award-winner-name').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=391);
    await page.screenshot({path:`${process.env.TEMP}/alvisa-month-music-mobile.png`});
    await page.evaluate(()=>window.monthlyContext.suspend());await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.playback==='paused');
    const time=await page.locator('.award-reveal').getAttribute('data-music-time');await page.waitForTimeout(200);assert.equal(await page.locator('.award-reveal').getAttribute('data-music-time'),time);
    await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.award-reveal').dataset.playback==='playing');
    await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.locator('.award-winner-name').evaluate(n=>getComputedStyle(n).transform),'none');
    await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.monthlyContext.state),'closed');assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
