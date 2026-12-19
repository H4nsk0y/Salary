import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
test('real database wrappers merge two tabs, retry CAS races and keep conflicting shifts and actuals intact',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const baseUrl=process.env.BUDGET_BASE_URL,id='fixture-user';let revision=0,race=false,writes=0;
  const initial={year:2026,month:11,dayHours:Array(31).fill(0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),shiftComments:Array(31).fill(''),isHoliday:Array(31).fill(false),isTransferredOff:Array(31).fill(false),isShortDay:Array(31).fill(false),paySummary:{actual:{net:50000}},moneySnapshot:{okladSnapshot:60000}};
  let stored=structuredClone(initial);const stamp=()=>new Date(Date.UTC(2026,11,19)+revision).toISOString();
  const client=`export const supabase={auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}}},from(table){const q={table,filters:{},single:false,select(){return this},eq(k,v){this.filters[k]=v;return this},in(k,v){this.filters[k]=v;return this},maybeSingle(){this.single=true;return this},then(ok,fail){return fetch('/cas-select',{method:'POST',body:JSON.stringify({table:this.table,filters:this.filters,single:this.single})}).then(r=>r.json()).then(ok,fail)}};return q;},rpc(name,args){return fetch('/cas-rpc',{method:'POST',body:JSON.stringify({name,args})}).then(r=>r.json())}};`;
  const context=await browser.newContext({serviceWorkers:'block'});
  try{
    await context.route('**/*',async route=>{const url=new URL(route.request().url()),js=body=>route.fulfill({contentType:'text/javascript',body}),json=body=>route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
      if(url.origin!==new URL(baseUrl).origin)return route.abort();
      if(url.pathname==='/cas-fixture.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Concurrency fixture</title>'});
      if(url.pathname==='/js/auth.js')return js(`export async function getSession(){return {user:{id:'${id}'}}}`);
      if(url.pathname==='/js/supabaseClient.js')return js(client);
      if(url.pathname==='/cas-select'){
        const request=JSON.parse(route.request().postData()),row={user_id:id,year:2026,month:11,payload:stored,updated_at:stamp()};
        return json({data:request.single?row:[row],error:null});
      }
      if(url.pathname==='/cas-rpc'){
        const {name,args}=JSON.parse(route.request().postData());
        if(race){race=false;stored.dayHours[3]=9;revision++;}
        if(name==='managed_save_department_timesheets_v2'){
          if(args.p_items.some(item=>item.expected_updated_at!==stamp()||!isDeepStrictEqual(item.expected_payload,stored)))return json({error:{message:'TIMESHEET_CONFLICT'}});
          stored=args.p_items[0].payload;revision++;writes++;return json({data:{versions:[{user_id:id,payload:stored,updated_at:stamp()}]},error:null});
        }
        if(!isDeepStrictEqual(args.p_expected_payload,stored))return json({error:{message:'TIMESHEET_CONFLICT'}});
        if(name==='save_my_timesheet_actual_v2')stored.paySummary={...stored.paySummary,...args.p_payload.paySummary};else stored=args.p_payload;
        revision++;writes++;return json({data:{payload:stored,updated_at:stamp()},error:null});
      }
      return route.continue();
    });
    const [a,b]=await Promise.all([context.newPage(),context.newPage()]);
    for(const page of [a,b]){await page.goto(baseUrl+'/cas-fixture.html');await page.evaluate(async()=>{window.api=await import('/js/db.js');});}
    const save=(page,ours,before)=>page.evaluate(async({ours,before})=>{try{return {saved:await window.api.saveTimesheet(2026,11,ours,before)}}catch(e){return {error:e.message,conflicts:e.conflicts}}},{ours,before});
    const first=structuredClone(initial);first.dayHours[0]=11;assert.ok((await save(a,first,initial)).saved);
    const second=structuredClone(initial);second.dayHours[1]=8;const combined=(await save(b,second,initial)).saved.payload;assert.deepEqual(combined.dayHours.slice(0,2),[11,8]);
    const bad=structuredClone(first);bad.dayHours[1]=6;const beforeWrites=writes,result=await save(a,bad,first);assert.equal(result.conflicts[0].day,2);assert.equal(writes,beforeWrites);assert.equal(stored.dayHours[1],8);
    const next=structuredClone(combined);next.dayHours[2]=7;race=true;const retried=(await save(b,next,combined)).saved.payload;assert.deepEqual(retried.dayHours.slice(0,4),[11,8,7,9]);
    const factBase=structuredClone(stored),actual={net:55000};stored.dayHours[5]=11;revision++;
    const actualSaved=await b.evaluate(({actual,factBase})=>window.api.saveMyTimesheetActual(2026,11,actual,'actual_confirmed',factBase),{actual,factBase});assert.equal(actualSaved.payload.dayHours[5],11);assert.equal(actualSaved.payload.paySummary.actual.net,55000);
    const departmentBase=structuredClone(stored),departmentEdit=structuredClone(departmentBase);delete departmentEdit.paySummary;delete departmentEdit.moneySnapshot;departmentEdit.dayHours[6]=11;stored.dayHours[7]=8;revision++;
    const teamSaved=await a.evaluate(({payload,base})=>window.api.managedSaveManyTimesheets('general',[{user_id:'fixture-user',year:2026,month:11,payload,base_payload:base}]),{payload:departmentEdit,base:departmentBase});assert.deepEqual(teamSaved[0].payload.dayHours.slice(6,8),[11,8]);assert.equal(stored.paySummary.actual.net,55000);assert.equal(stored.moneySnapshot.okladSnapshot,60000);
    assert.equal(writes,5);
  }finally{await context.close();await browser.close();}
});
