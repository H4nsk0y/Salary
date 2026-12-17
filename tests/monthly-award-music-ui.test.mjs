import test from 'node:test';
import assert from 'node:assert/strict';

test('test monthly ceremony preloads the real track, reveals at 12 seconds and pulses on mapped accents', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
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
    for(let i=0;i<32;i++){await page.waitForTimeout(100);samples.push(await page.locator('.award-reveal').evaluate(n=>({time:Number(n.dataset.musicTime),pulse:Number(n.style.getPropertyValue('--beat-pulse')),light:Number(n.style.getPropertyValue('--beat-light'))})));}
    assert.ok(new Set(samples.map(s=>s.pulse)).size>5,'name should respond to accents');
    assert.ok(samples.every(s=>s.pulse>=0&&s.pulse<=1),'no overshoot or shaking');
    assert.ok(samples.some(s=>s.time>13.2&&s.pulse>.08),'mapped accents should trigger after the initial reveal');
    assert.ok(samples.some(s=>s.pulse===0&&s.light>0),'surroundings should react without moving the name on light beats');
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

test('bass motion never changes scroll extents with two or three winners on desktop and phone', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{const RealContext=window.AudioContext;window.musicTime=0;window.AudioContext=class extends RealContext{
      get currentTime(){return window.musicTime;}
      createAnalyser(){const analyser=super.createAnalyser();analyser.getByteFrequencyData=array=>array.fill(window.musicTime%1<.15?220:60);return analyser;}
    };});
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/monthly-tie-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/awards.css"><link rel="stylesheet" href="/styles/pages/award-reveal.css"></head><body></body></html>'});return route.continue();});
    const page=await context.newPage();await page.goto(base+'/monthly-tie-fixture.html');
    for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:844,height:390}])for(const count of [2,3]){
      await page.setViewportSize(viewport);
      await page.evaluate(async count=>{window.musicTime=0;const {openAwardReveal}=await import('/js/features/awardReveal.js');const {MONTHLY_AWARD_MUSIC}=await import('/js/features/monthlyAwardMusic.js');
        const names=['Алексей Александрович Примеров','Мария Александровна Образцова','Руслан Владимирович Демонстрационный'];
        openAwardReveal({kind:'month',period_start:'2026-12-01',winners:names.slice(0,count).map(display_name=>({display_name,department_name:'ЕГАИС'}))},{music:MONTHLY_AWARD_MUSIC,musicSync:true});
      },count);
      await page.waitForFunction(()=>['playing','paused'].includes(document.querySelector('.award-reveal').dataset.playback));if(await page.locator('.award-resume').isVisible())await page.locator('.award-resume').click();
      const sizes=[];
      for(const time of [12,12.08,12.18,12.28,12.48,12.7,13,13.1,13.3]){
        await page.evaluate(time=>{window.musicTime=time;},time);await page.waitForFunction(time=>Number(document.querySelector('.award-reveal').dataset.musicTime)>=time,time);
        sizes.push(await page.locator('.award-winners').evaluate(n=>({width:n.scrollWidth,height:n.scrollHeight,clientWidth:n.clientWidth,clientHeight:n.clientHeight})));
      }
      assert.ok(sizes.every(s=>JSON.stringify(s)===JSON.stringify(sizes[0])),'moving text must not change the scroll range');
      assert.equal(sizes[0].width,sizes[0].clientWidth,'no horizontal scrolling');
      assert.equal(sizes[0].height,sizes[0].clientHeight,`${count} winners should fit without vertical scrolling at ${viewport.width}x${viewport.height}`);
      assert.equal(await page.locator('.award-winners').evaluate(n=>getComputedStyle(n).scrollbarWidth),'none');
      await page.mouse.wheel(0,1200);assert.equal(await page.locator('.award-reveal').evaluate(n=>n.scrollTop),0);
      await page.screenshot({path:`${process.env.TEMP}/alvisa-month-heavy-${viewport.width}-${count}.png`});await page.keyboard.press('Escape');
    }
  }finally{await context.close();await browser.close();}
});
