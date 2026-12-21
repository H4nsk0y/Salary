import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const enabled=Boolean(process.env.PLAYWRIGHT_MODULE&&process.env.BUDGET_BASE_URL);
test('large real admin grid measures editing, selection and month rendering without production data',{skip:!enabled,timeout:180000},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL;
  const html=(await readFile(new URL('../admin.html',import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  const db=await readFile(new URL('../js/db.js',import.meta.url),'utf8');
  const exports=[...db.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>match[1]);
  const mock=exports.map(name=>`export async function ${name}(){window.__dbCalls=(window.__dbCalls||0)+1;return [];}`).join('\n');
  const source=process.env.ADMIN_PERF_BASELINE==='1'?execFileSync('git',['show',`${process.env.ADMIN_PERF_BASELINE_REF||'4584a42'}:js/admin.js`],{encoding:'utf8'}):await readFile(new URL('../js/admin.js',import.meta.url),'utf8');
  const start=source.lastIndexOf('(async () => {');assert.ok(start>0);
  const harness=`
window.__bench={
  build(count,targetMonth=11){
    clearTimeout(saveTimer);year=2026;month=targetMonth;managedDepartment={key:'egais',name:'Отдел ЕГАИС'};
    currentProfile={user_id:'fixture-owner',role:'owner'};departmentViewOnly=false;
    resetMonthArrays(Array.from({length:count},(_,i)=>({user_id:'fixture-'+i,display_name:'Сотрудник Тестовый '+i,gender:'male',branch:i<count*.8?CHATEAU_ALVISA_BRANCH:ODYSSEY_BRANCH,weekly_hours:40,position:'egais_operator',employment_date:'2023-01-01'})));
    for(const state of teamStates){state.dayHours.fill(8);state.shiftComments[0]='Тестовый комментарий';}
    monthDataLoaded=true;dirty=false;dirtyUserRevisions.clear();sharedMarksRevision=0;
    const time=performance.now();buildTable();document.querySelector('.admin-matrix').getBoundingClientRect();return performance.now()-time;
  },
  edit(times=20){
    const input=teamStates[0].dayInputs[1],node=teamStates[0].summaryEl.querySelector('strong'),others=teamStates.slice(1).map(s=>s.summaryEl.innerHTML),samples=[];
    input.focus({preventScroll:true});
    for(let i=0;i<times;i++){input.value=i%2?'11':'8';const time=performance.now();input.dispatchEvent(new Event('input',{bubbles:true}));samples.push(performance.now()-time);}
    clearTimeout(saveTimer);
    return {samples,hours:teamStates[0].dayHours[1],sameNode:node===teamStates[0].summaryEl.querySelector('strong'),othersUnchanged:others.every((html,i)=>html===teamStates[i+1].summaryEl.innerHTML),changedUsers:currentSaveItems({changedOnly:true}).length};
  },
  selection(times=24){
    clearMatrixSelection();const anchor=getMatrixSelectionCell(teamStates[0].dayInputs[0]),samples=[];
    for(let i=0;i<times;i++){const target=getMatrixSelectionCell(teamStates[1+i%4].nightInputs[2+i%4]);const time=performance.now();renderMatrixSelection(anchor,target);samples.push(performance.now()-time);}
    const count=selectedMatrixCells().length,summary=document.getElementById('matrixSelectionSummary').textContent;
    clearMatrixSelection();return {samples,count,summary,cleared:selectedMatrixCells().length};
  },
  focus(times=20){const samples=[];for(let i=0;i<times;i++){const time=performance.now();handleMatrixFocusIn({target:teamStates[i%2].dayInputs[i%20]});samples.push(performance.now()-time);}return samples;},
  regress(){
    const state=teamStates[0];state.nightHours[0]=2;state.leaveType[1]='vac_paid';state.dayHours[1]=0;lockNightCell(state,1);
    renderMatrixSelection(getMatrixSelectionCell(state.dayInputs[0]),getMatrixSelectionCell(state.nightInputs[1]));
    const selected=selectedMatrixCells().length;clearSelectedMatrixCells();clearTimeout(saveTimer);
    const result={selected,day:state.dayHours[0],night:state.nightHours[0],leave:state.leaveType[1],comment:state.shiftComments[0]};clearMatrixSelection();return result;
  },
  snapshot(){return {people:teamStates.length,days:daysInMonth,inputs:document.querySelectorAll('input.input-hour').length,odysseyInputs:document.querySelectorAll('#matrixBodyOdyssey input.input-hour').length,dirty:dirtyUserRevisions.size,focused:focusedDayIndex};}
};`;
  const results=[];
  try{
    for(const mobile of [false,true])for(const count of [40,120]){
      const context=await browser.newContext({viewport:{width:mobile?390:1440,height:mobile?844:1000},hasTouch:mobile,serviceWorkers:'block'});
      await context.route('**/*',route=>{
        const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript; charset=utf-8',body});
        if(url.origin!==new URL(base).origin)return route.abort();
        if(url.pathname==='/admin.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
        if(url.pathname==='/js/admin.js')return js(source.slice(0,start)+harness);
        if(url.pathname==='/js/db.js')return js(mock);
        if(url.pathname==='/js/auth.js')return js("export async function requireSession(){return {user:{id:'fixture-owner'}}} export const getSession=requireSession;export async function signOut(){}");
        if(url.pathname==='/js/presence.js')return js('export function startPresenceHeartbeat(){}');
        if(url.pathname==='/js/performanceTelemetry.js')return js('export function beginPageTiming(){return ()=>{}}');
        if(url.pathname==='/js/productionCalendar.js')return js('export async function getProductionCalendarMonth(){return {}} export function shouldApplyProductionCalendar(){return false}');
        return route.continue();
      });
      const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
      const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
      await page.goto(base+'/admin.html');
      await page.evaluate(async()=>{
        localStorage.setItem('alvisa:timesheet-autosave-disabled','1');
        document.getElementById('alvisaPageLoader')?.remove();document.documentElement.classList.remove('alvisa-page-loading');
        document.body.classList.add('is-loaded');await import('/js/admin.js');
      });
      const render=await page.evaluate(count=>window.__bench.build(count),count);
      const edit=await page.evaluate(()=>window.__bench.edit());
      const selection=await page.evaluate(()=>window.__bench.selection());
      const focus=await page.evaluate(()=>window.__bench.focus());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if(mobile)assert.equal((await page.evaluate(()=>window.__bench.snapshot())).focused,19);
      const monthRender=await page.evaluate(count=>window.__bench.build(count,1),count);
      const snapshot=await page.evaluate(()=>window.__bench.snapshot());
      assert.equal(edit.hours,11);assert.equal(edit.othersUnchanged,true);assert.equal(edit.changedUsers,1);
      assert.equal(selection.cleared,0);assert.equal(selection.count,60);assert.match(selection.summary,/243/);
      assert.equal(snapshot.people,count);assert.equal(snapshot.days,28);assert.equal(snapshot.inputs,count*56);assert.deepEqual(errors,[]);
      assert.equal(snapshot.odysseyInputs,(count-Math.ceil(count*.8))*56);
      assert.equal(await page.evaluate(()=>window.__dbCalls||0),0);
      if(process.env.ADMIN_PERF_BASELINE!=='1')assert.equal(edit.sameNode,true,'editing should retain summary nodes');
      const p95=values=>Math.round([...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]*10)/10;
      const row={device:mobile?'mobile':'desktop',people:count,cpuSlowdown:4,renderMs:Math.round(render),monthRenderMs:Math.round(monthRender),inputP95Ms:p95(edit.samples),selectionP95Ms:p95(selection.samples),focusP95Ms:p95(focus),summaryNodesRetained:edit.sameNode};results.push(row);console.log(JSON.stringify(row));
      if(count===40){const dir=join(tmpdir(),'alvisa-admin-performance');await mkdir(dir,{recursive:true});await page.screenshot({path:join(dir,(mobile?'mobile':'desktop')+'.png')});}
      await page.locator('#matrixBody input.input-hour').first().focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.activeElement?.dataset.idx==='2');
      const regress=await page.evaluate(()=>window.__bench.regress());
      assert.deepEqual(regress,{selected:3,day:0,night:0,leave:null,comment:'Тестовый комментарий'});
      assert.equal(await page.locator('#matrixBody input.input-hour').first().getAttribute('autocomplete'),'off');
      assert.equal(await page.locator('#matrixBody input.input-hour').first().getAttribute('data-lpignore'),'true');
      await context.close();
    }
    if(process.env.ADMIN_PERF_REPORT)await writeFile(process.env.ADMIN_PERF_REPORT,JSON.stringify(results,null,2));
  }finally{await browser.close();}
});
