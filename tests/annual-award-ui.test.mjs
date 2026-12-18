import test from 'node:test';
import assert from 'node:assert/strict';

test('annual ceremony shows every chapter, forms a moving nonblank year and fits desktop/mobile without scrolling', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  const result={kind:'year',period_start:'2026-01-01',winners:[{user_id:'00000000-0000-0000-0000-000000000011',display_name:'Алексей Примеров',department_name:'ЕГАИС'}]};
  try{
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/annual-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/awards.css"><link rel="stylesheet" href="/styles/pages/award-reveal.css"><link rel="stylesheet" href="/styles/pages/annual-award.css"></head><body></body></html>'});return route.continue();});
    const page=await context.newPage(),errors=[],failed=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('requestfailed',r=>failed.push(`${r.url()} ${r.failure()?.errorText}`));
    await page.goto(base+'/annual-fixture.html');
    try {await page.evaluate(async result=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');window.closeAnnual=openAnnualAwardReveal(result,{departments:['ЕГАИС','Лаборатория','Склад ГП','Цех розлива','ИТ-служба','Бухгалтерия']});},result);}
    catch(e){throw new Error(`${e.message}\n${failed.join('\n')}`);}
    await page.waitForFunction(()=>['playing','paused','error'].includes(document.querySelector('.annual-award')?.dataset.playback));
    if(await page.locator('.annual-start').isVisible())await page.locator('.annual-start').click();
    await page.waitForFunction(()=>document.querySelector('.annual-award')?.dataset.chapter==='months');
    const digest=()=>page.locator('.annual-canvas').evaluate(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let pixels=0,hash=0;for(let i=3;i<d.length;i+=4)if(d[i]){pixels++;hash=(hash+i*d[i])%1000000007;}return{pixels,hash};});
    const moving=async name=>{const a=await digest();await page.waitForTimeout(240);const b=await digest();assert.ok(b.pixels>100,`${name} is blank`);assert.notEqual(a.hash,b.hash,`${name} must move continuously`);};
    await moving('calendar');await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-calendar.png`});
    assert.equal(await page.locator('.annual-finale').isVisible(),false);
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='departments');assert.equal(await page.locator('.annual-department').count(),6);
    await moving('department connections');
    await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-departments.png`});
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='values');
    assert.equal(await page.locator('.annual-value-word').isVisible(),true);
    await moving('precision');await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-precision.png`});
    await page.waitForTimeout(2100);await moving('support');await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-support.png`});
    await page.waitForTimeout(1800);await moving('responsibility');await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-responsibility.png`});
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='assembly');
    const early=await digest();await page.waitForTimeout(2800);const late=await digest();assert.ok(late.pixels>100);assert.notEqual(early.hash,late.hash);
    await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-year-desktop.png`});
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-year-mobile.png`});
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='flight');await moving('year dispersal');
    await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-flight-mobile.png`});
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='rise');
    await moving('ribbon build-up');
    assert.equal(await page.locator('.annual-department-scene').isVisible(),false);
    await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-year-mobile.png`});
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='anticipation');
    await moving('inward streaks');await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-anticipation-mobile.png`});
    assert.equal(await page.locator('.annual-finale').isVisible(),false);
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='winner');
    const revealTime=Number(await page.locator('.annual-award').getAttribute('data-music-time'));assert.ok(revealTime>=41.1&&revealTime<41.35,`name revealed at ${revealTime}s`);
    assert.equal(await page.locator('.annual-finale').evaluate(n=>getComputedStyle(n).animationName),'none');
    await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.annual-finale')).opacity)>.95);
    assert.equal(await page.locator('.annual-winner-name').textContent(),'Алексей Примеров');
    assert.equal(await page.locator('.annual-pause-caption').isVisible(),false);
    await page.waitForTimeout(900);
    for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:844,height:390}]){
      await page.setViewportSize(viewport);const name=await page.locator('.annual-winner-name').boundingBox();assert.ok(name.x>=0&&name.y>=0&&name.x+name.width<=viewport.width+1&&name.y+name.height<=viewport.height);
      await page.mouse.move(10,200);await page.mouse.wheel(0,1000);assert.equal(await page.locator('.annual-award').evaluate(n=>n.scrollTop),0);
      await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-winner-${viewport.width}.png`});
    }
    await page.getByRole('button',{name:'Посмотреть ещё раз'}).click();await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='months');
    assert.ok(Number(await page.locator('.annual-award').getAttribute('data-music-time'))<1);
    await page.keyboard.press('Escape');assert.equal(await page.locator('.annual-award').count(),0);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.evaluate(async result=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');openAnnualAwardReveal({...result,winners:[...result.winners,{...result.winners[0],display_name:'Мария Образцова',user_id:'00000000-0000-0000-0000-000000000012'}]},{music:''});},result);
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.chapter==='winner');assert.equal(await page.locator('.annual-winner').count(),1);
    assert.match(await page.locator('.annual-thanks').textContent(),/По жребию/);
    await page.getByRole('button',{name:'Закрыть',exact:true}).click();assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});

test('every animated chapter fits portrait and landscape, with no overlapping final captions', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.addInitScript(()=>{const RealContext=window.AudioContext;window.testMusicTime=0;window.AudioContext=class extends RealContext{get currentTime(){return window.testMusicTime;}};});
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/annual-layout-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/awards.css"><link rel="stylesheet" href="/styles/pages/award-reveal.css"><link rel="stylesheet" href="/styles/pages/annual-award.css"></head><body></body></html>'});return route.continue();});
    const page=await context.newPage();await page.goto(base+'/annual-layout-fixture.html');
    await page.evaluate(async()=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');openAnnualAwardReveal({period_start:'2026-01-01',winners:[{display_name:'Проверка Победителя',department_name:'ЕГАИС'}]},{departments:['ЕГАИС','Лаборатория','Склад ГП','Цех розлива','ИТ-служба','Бухгалтерия']});});
    await page.waitForFunction(()=>['playing','paused'].includes(document.querySelector('.annual-award').dataset.playback));
    if(await page.locator('.annual-start').isVisible())await page.locator('.annual-start').click();
    const scenes=[[.5,'months','.annual-month-name'],[13.3,'departments','.annual-departments'],[20.5,'values','.annual-value-word'],[22.5,'values','.annual-value-word'],[24.5,'values','.annual-value-word'],[29.9,'assembly','.annual-assembly-caption'],[31.2,'flight','.annual-assembly-caption'],[35.6,'rise','.annual-assembly-caption'],[40.5,'anticipation','.annual-pause-caption'],[41.5,'winner','.annual-winner-name'],[120,'winner','.annual-winner-name'],[300,'winner','.annual-winner-name']];
    for(const viewport of [{width:1440,height:1000},{width:390,height:844},{width:844,height:390}]){
      await page.setViewportSize(viewport);
      for(const [seconds,chapter,selector] of scenes){
        await page.evaluate(seconds=>{window.testMusicTime=seconds;},seconds);
        await page.waitForFunction(chapter=>document.querySelector('.annual-award').dataset.chapter===chapter,chapter);
        await page.waitForFunction(seconds=>Number(document.querySelector('.annual-award').dataset.musicTime)>=seconds,seconds);
        await page.waitForTimeout(100);
        const box=await page.locator(selector).boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,`${chapter} text overflows ${viewport.width}`);
        if(chapter==='values')assert.equal(await page.locator(selector).evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.clientHeight<=parseFloat(getComputedStyle(n).lineHeight)+1),true,'value word must fit a single line');
        if(chapter==='anticipation')assert.equal(await page.locator('.annual-assembly-caption').isVisible(),false);
        if(viewport.width===390||chapter==='months')await page.screenshot({path:`${process.env.TEMP}/alvisa-annual-stage-${seconds}-${viewport.width}.png`});
      }
    }
    await page.keyboard.press('Escape');
  }finally{await context.close();await browser.close();}
});

test('annual ceremony stays behind the loading screen until decoded, retries failures and pauses with the real audio context', {skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  let release,attempts=0;const held=new Promise(resolve=>{release=resolve;});
  try{
    await context.addInitScript(()=>{const RealContext=window.AudioContext;window.AudioContext=class extends RealContext{constructor(...args){super(...args);window.ceremonyAudio=this;}};});
    await context.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/annual-loading-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles/pages/award-reveal.css"><link rel="stylesheet" href="/styles/pages/annual-award.css"></head><body></body></html>'});
      if(url.pathname.endsWith('annual-test-drive-v1.m4a')&&++attempts===1){await held;return route.abort();}return route.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/annual-loading-fixture.html');
    await page.evaluate(async()=>{const {openAnnualAwardReveal}=await import('/js/features/annualAwardReveal.js');openAnnualAwardReveal({period_start:'2026-01-01',winners:[{display_name:'Проверка загрузки',department_name:'ЕГАИС'}]});});
    await page.waitForTimeout(300);assert.equal(await page.locator('.annual-award').getAttribute('data-playback'),'loading');
    assert.equal(await page.locator('.annual-award').getAttribute('data-chapter'),'loading');assert.equal(await page.locator('.annual-finale').isVisible(),false);
    assert.equal(await page.evaluate(()=>window.ceremonyAudio.state==='running'||window.ceremonyAudio.state==='suspended'),true);
    release();await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.playback==='error');
    await page.getByRole('button',{name:'Повторить загрузку'}).click();await page.waitForFunction(()=>['playing','paused'].includes(document.querySelector('.annual-award').dataset.playback));
    if(await page.locator('.annual-start').isVisible())await page.locator('.annual-start').click();
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.playback==='playing');
    await page.waitForTimeout(200);await page.evaluate(()=>window.ceremonyAudio.suspend());
    await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.playback==='paused');
    const time=await page.locator('.annual-award').getAttribute('data-music-time');await page.waitForTimeout(200);
    assert.equal(await page.locator('.annual-award').getAttribute('data-music-time'),time);
    await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.annual-award').dataset.playback==='playing');
    await page.waitForTimeout(150);assert.ok(Number(await page.locator('.annual-award').getAttribute('data-music-time'))>Number(time));
    await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.ceremonyAudio.state),'closed');assert.deepEqual(errors,[]);
  }finally{release();await context.close();await browser.close();}
});
