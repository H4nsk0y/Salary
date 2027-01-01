import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import path from 'node:path';

const enabled=Boolean(process.env.PLAYWRIGHT_MODULE);
test('training input, lessons, storage and seasonal boundaries in a real browser',{skip:!enabled},async t=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const root=path.resolve(new URL('..',import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,''));
  const mime={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',webp:'image/webp',png:'image/png',otf:'font/otf'};
  const server=createServer(async(req,res)=>{try{const file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://local').pathname));if(!file.startsWith(root+path.sep))throw Error();res.setHeader('content-type',mime[file.split('.').pop()]||'application/octet-stream');res.end(await readFile(file));}catch{res.statusCode=404;res.end();}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  try{
    const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
    await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();if(['/js/db.js','/js/auth.js'].includes(u.pathname))return r.fulfill({contentType:'text/javascript',body:'await new Promise(()=>{});'});return r.continue();});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.install({time:new Date('2027-01-11T00:00:01+03:00')});
    const open=async()=>{await page.goto(base+'/timesheet-training.html');await page.locator('#primaryLessonBtn').click();};
    const day=i=>page.locator(`[data-row="day"][data-day-index="${i}"]`),night=i=>page.locator(`[data-row="night"][data-day-index="${i}"]`);
    await t.test('bad input stays visible and cannot complete a lesson',async()=>{
      await open();await night(0).fill('-2');await night(0).blur();assert.equal(await night(0).inputValue(),'-2');assert.equal(await night(0).getAttribute('aria-invalid'),'true');
      await page.locator('#primaryLessonBtn').click();assert.match(await page.locator('#feedbackBox').textContent(),/ошиб/i);
      await day(0).fill('1e1');await day(0).blur();assert.equal(await day(0).inputValue(),'1e1');
    });
    await t.test('correct answer waits for an explicit next action',async()=>{
      await page.locator('#resetLessonBtn').click();for(let i=0;i<5;i++)await day(i).fill('8');
      await page.locator('#primaryLessonBtn').click();assert.match(await page.locator('#feedbackBox').textContent(),/правильно/);
      await page.clock.runFor(2500);assert.match(await page.locator('#lessonTitle').textContent(),/пятидневка/);
      await page.locator('#primaryLessonBtn').click();assert.match(await page.locator('#lessonTitle').textContent(),/День, ночь/);
    });
    await t.test('codes lock night cells and removing dismissal restores later entries',async()=>{
      await day(3).fill('11');await day(0).focus();await page.locator('#trainingCodePicker').selectOption('ОТ');assert.equal(await night(0).isDisabled(),true);
      await page.locator('#trainingCodePicker').selectOption('УВ');assert.equal(await day(3).isDisabled(),true);
      await page.locator('#trainingCodePicker').selectOption('');assert.equal(await day(3).isDisabled(),false);assert.equal(await day(3).inputValue(),'11');
    });
    await t.test('combined hours are checked and comma fractions normalise',async()=>{
      await day(0).fill('20');await night(0).fill('7');assert.match(await page.locator('#trainingInputStatus').textContent(),/24/);
      await day(0).fill('7,2');await day(0).blur();assert.equal(await day(0).inputValue(),'7.2');
    });
    await t.test('mobile layout keeps controls on screen',async()=>{
      await page.setViewportSize({width:390,height:844});
      const box=await page.locator('#trainingCodePicker').boundingBox();assert.ok(box.width<=390);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await mkdir(path.join(process.env.TEMP||root,'alvisa-training-review'),{recursive:true});
      await page.screenshot({path:path.join(process.env.TEMP||root,'alvisa-training-review','mobile.png'),fullPage:true});
      await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:path.join(process.env.TEMP||root,'alvisa-training-review','desktop.png'),fullPage:true});
    });
    await t.test('seasonal effects stop at Moscow midnight on an already open page',async()=>{
      await page.clock.setSystemTime(new Date('2027-01-10T23:59:58+03:00'));await page.goto(base+'/timesheet-training.html');
      await page.locator('.festive-controls').waitFor();await page.clock.runFor(2200);
      assert.equal(await page.locator('.festive-controls,.festive-snow,.festive-sleigh,.festive-find').count(),0);
    });
    await t.test('loader, screensaver building and playing event music revert at the same boundary',async()=>{
      const ctx=await browser.newContext({serviceWorkers:'block'});
      await ctx.addInitScript(()=>{
        localStorage.setItem('alvisa.festive2026.music','1');window.testAudio=[];
        window.Audio=class {constructor(){this.paused=true;this.currentTime=0;window.testAudio.push(this);}addEventListener(){}play(){this.paused=false;return Promise.resolve();}pause(){this.paused=true;}};
      });
      await ctx.route('**/*',r=>{
        const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
        if(u.pathname==='/__loader.html')return r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div class="alvisa-page-loader"><img class="alvisa-page-loader-icon"></div><script type="module" src="/js/features/festiveBootstrap.js"></script></body></html>'});
        if(['/js/db.js','/js/auth.js'].includes(u.pathname))return r.fulfill({contentType:'text/javascript',body:'await new Promise(()=>{});'});
        return r.continue();
      });
      const p=await ctx.newPage();await p.clock.install({time:new Date('2027-01-10T23:59:58+03:00')});await p.goto(base+'/__loader.html');
      await p.locator('.festive-controls').waitFor();assert.match(await p.locator('img').getAttribute('src'),/festive-loader/);
      assert.equal(await p.evaluate(()=>testAudio.some(a=>!a.paused)),true);
      await p.clock.runFor(2200);assert.match(await p.locator('img').getAttribute('src'),/app-icon-512/);
      assert.equal(await p.evaluate(()=>testAudio.every(a=>a.paused)),true);assert.equal(await p.locator('link[href*="festive-event.css"]').count(),0);
      const q=await ctx.newPage();const requests=[];q.on('request',r=>requests.push(new URL(r.url()).pathname));
      await q.clock.install({time:new Date('2027-01-10T23:59:58+03:00')});await q.goto(base+'/screen-saver.html?mode=building');
      await q.locator('.festive-controls').waitFor();assert.ok(requests.some(p=>p.endsWith('/festive-loader-v1.webp')));
      const image=q.waitForResponse(r=>r.url().endsWith('/app-icon-512.png'));await q.clock.runFor(2200);await image;
      assert.equal(await q.locator('.festive-controls').count(),0);await ctx.close();
    });
    await t.test('all lessons pass in both norm modes; finishing the exam alone cannot finish the course',async()=>{
      const fill=async(p,d,n=[],marks={})=>{
        for(let i=0;i<7;i++){
          const input=p.locator(`[data-row="day"][data-day-index="${i}"]`);
          if(await input.isEnabled())await input.fill(d[i]==null?'':String(d[i]));
          await input.blur();
          const night=p.locator(`[data-row="night"][data-day-index="${i}"]`);
          if(await night.isEnabled())await night.fill(n[i]==null?'':String(n[i]));
          await night.blur();
        }
        for(const [index,mark] of Object.entries(marks)){await p.locator(`th[data-day-index="${index}"]`).click();await p.locator(`[data-mark="${mark}"]`).click();}
        await p.locator('#primaryLessonBtn').click();assert.match(await p.locator('#feedbackBox').textContent(),/правильно|100%/);
      };
      for(const mode of ['standard','female']){
        const p=await context.newPage();await p.clock.setFixedTime(new Date('2027-01-11T12:00:00+03:00'));
        await p.goto(base+'/timesheet-training.html');await p.evaluate(()=>localStorage.removeItem('alvisa.timesheetTraining.v1'));await p.reload();
        if(mode==='female')await p.locator('[data-mode="female"]').click();
        await p.locator('#primaryLessonBtn').click();
        const regular=mode==='female'?7.2:8,long=mode==='female'?10.2:11,close=mode==='female'?1:2,continuous=mode==='female'?3:4,short=mode==='female'?6.2:7;
        for(const [d,n,m] of [
          [[regular,regular,regular,regular,regular]],
          [[long,2,close,long,2,close],[null,2,5,null,2,5]],
          [[2,continuous,continuous,close],[2,7,7,5]],
          [['ОТ','ОТ','Б','У','ОД']],
          [[],[],{1:'holiday',3:'transferred',4:'short'}],
          [['НТ','НТ',regular,regular,'УВ','УВ','УВ']],
        ]){await fill(p,d,n,m);await p.locator('#primaryLessonBtn').click();}
        // Deterministic first exam variant, including a code and a calendar mark.
        await p.evaluate(()=>{localStorage.setItem('alvisa.timesheetTraining.v1',JSON.stringify({current:7,completed:[],finished:false}));});
        await p.addInitScript(()=>{Math.random=()=>0;});await p.reload();
        if(mode==='female')await p.locator('[data-mode="female"]').click();
        await fill(p,[long,2,close,'ОТ',short],[null,2,5],{4:'short'});
        await p.locator('#primaryLessonBtn').click();assert.equal(await p.locator('#completionPanel').isVisible(),false);assert.match(await p.locator('#lessonTitle').textContent(),/Как устроены/);
        await p.close();
      }
    });
    await t.test('blocked browser storage does not break the trainer',async()=>{
      await page.addInitScript(()=>{for(const key of ['getItem','setItem','removeItem'])Storage.prototype[key]=()=>{throw new Error('Storage disabled');};});
      await page.goto(base+'/timesheet-training.html');await page.locator('#primaryLessonBtn').click();await day(0).fill('8');await page.locator('#primaryLessonBtn').click();
      assert.equal(await day(0).inputValue(),'8');
    });
    await t.test('annual tab and keyboard navigation respect the season; manager trainer uses strict input',async()=>{
      const ctx=await browser.newContext({serviceWorkers:'block'});
      const names=async file=>[...(await readFile(path.join(root,file),'utf8')).matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(m=>m[1]);
      const db=(await names('js/db.js')).map(n=>`export async function ${n}(){return ${n==='getMyProfile'?"{user_id:'fixture',role:'owner'}":n==='getMyManagedDepartment'?"{key:'egais'}":n==='staffAwardsContext'?"{eligible:true,server_now:new Date().toISOString(),periods:['month','year'].map(kind=>({kind,period_start:kind==='month'?'2027-01-01':'2027-01-01',period_end:'2028-01-01',reveal_at:'2027-12-29T09:00:00Z',closed:false,own:null,previous_result:null}))}":'[]'};}`).join('\n');
      const auth=(await names('js/auth.js')).map(n=>`export async function ${n}(){return {user:{id:'fixture'}};}`).join('\n');
      await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();if(u.pathname==='/js/db.js'||u.pathname==='/js/auth.js')return r.fulfill({contentType:'text/javascript',body:u.pathname==='/js/db.js'?db:auth});return r.continue();});
      const p=await ctx.newPage();await p.clock.setFixedTime(new Date('2027-01-15T12:00:00+03:00'));
      await p.goto(base+'/awards.html?tab=year');await p.locator('#awardsStatus').filter({hasText:'Загружаю'}).waitFor({state:'hidden'});
      assert.equal(await p.locator('#tabYear').isVisible(),false);assert.equal(await p.locator('#tabMonth').getAttribute('aria-selected'),'true');
      await p.locator('#tabMonth').focus();await p.keyboard.press('ArrowRight');assert.equal(await p.locator('#tabMyYear').getAttribute('aria-selected'),'true');
      await p.clock.setFixedTime(new Date('2027-12-01T00:00:00+03:00'));await p.reload();await p.locator('#tabYear').waitFor({state:'visible'});
      await p.clock.setFixedTime(new Date('2027-01-15T12:00:00+03:00'));await p.goto(base+'/timesheet-training.html?track=manager');
      await p.locator('.manager-input').first().waitFor();const input=p.locator('.manager-input[inputmode="decimal"]').first();
      await input.fill('-2');await input.blur();assert.equal(await input.inputValue(),'-2');assert.match(await p.locator('#managerFeedback').textContent(),/0 до 24/);
      await ctx.close();
    });
    assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});
