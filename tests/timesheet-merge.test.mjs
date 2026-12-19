import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeTimesheet,TimesheetConflictError} from '../js/features/timesheetMerge.js';
const make=()=>({year:2026,month:11,dayHours:Array(31).fill(0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),shiftComments:Array(31).fill(''),isHoliday:Array(31).fill(false),isTransferredOff:Array(31).fill(false),isShortDay:Array(31).fill(false),paySummary:{actual:{net:50000,confirmedAt:'2026-12-10'},calculated:{net:50000},status:'actual_confirmed'},moneySnapshot:{okladSnapshot:60000},payPeriods:[{from:'2026-12-01',through:'2026-12-31',oklad:60000}]});
test('distinct dates merge without changing originals, dropping paid amounts or copying a stale calculation',()=>{
  const base=make(),local=structuredClone(base),remote=structuredClone(base);local.dayHours[0]=11;remote.dayHours[1]=8;
  const result=mergeTimesheet(base,local,remote);
  assert.deepEqual(result.conflicts,[]);assert.deepEqual(result.payload.dayHours.slice(0,2),[11,8]);
  assert.equal(result.payload.paySummary.actual.net,50000);assert.equal(result.payload.paySummary.calculated,null);assert.equal(result.payload.paySummary.status,'changed_after_confirm');
  assert.equal(base.dayHours[0],0);assert.equal(remote.dayHours[0],0);
});
test('same date values conflict as one day/night/absence unit; identical edits are idempotent',()=>{
  const base=make(),l=structuredClone(base),r=structuredClone(base);l.dayHours[4]=11;r.dayHours[4]=8;
  const result=mergeTimesheet(base,l,r,{name:'Тестовый сотрудник'});assert.equal(result.conflicts[0].day,5);
  assert.match(new TimesheetConflictError(result.conflicts).message,/5-е число.*11.*8/);
  r.dayHours[4]=11;assert.deepEqual(mergeTimesheet(base,l,r).conflicts,[]);
  r.dayHours[4]=0;r.leaveType[4]='vac_paid';assert.equal(mergeTimesheet(base,l,r).conflicts.length,1);
  r.leaveType[4]=null;r.nightHours[4]=7;assert.equal(mergeTimesheet(base,l,r).conflicts.length,1);
});
test('calendar choices conflict per date but comments are independent of shift hours',()=>{
  const b=make(),l=structuredClone(b),r=structuredClone(b);l.isHoliday[0]=true;r.isShortDay[0]=true;
  assert.equal(mergeTimesheet(b,l,r).conflicts[0].field,'календарь');
  l.isHoliday[0]=false;l.shiftComments[2]='Комментарий';r.dayHours[2]=11;
  const m=mergeTimesheet(b,l,r);assert.deepEqual(m.conflicts,[]);assert.equal(m.payload.shiftComments[2],'Комментарий');assert.equal(m.payload.dayHours[2],11);
});
test('department saves retain hidden pay metadata and actual-only saves never overwrite a schedule',()=>{
  const b=make(),l=structuredClone(b),r=structuredClone(b);delete l.paySummary;delete l.moneySnapshot;delete l.payPeriods;l.dayHours[0]=11;
  const result=mergeTimesheet(b,l,r,{department:true});assert.equal(result.payload.paySummary.actual.net,50000);assert.deepEqual(result.payload.moneySnapshot,r.moneySnapshot);assert.deepEqual(result.payload.payPeriods,r.payPeriods);
  const actual=structuredClone(b);actual.paySummary.actual.net=55000;r.dayHours[10]=8;
  const m=mergeTimesheet(b,actual,r,{actualOnly:true});assert.equal(m.payload.dayHours[10],8);assert.equal(m.payload.paySummary.actual.net,55000);assert.equal(m.payload.paySummary.status,'changed_after_confirm');
  r.paySummary.actual.net=52000;assert.equal(mergeTimesheet(b,actual,r,{actualOnly:true}).conflicts[0].field,'фактические выплаты');
});
test('baseline of the submitted view protects unseen remote changes during a slow save',()=>{
  const base=make(),submitted=structuredClone(base),remote=structuredClone(base);submitted.dayHours[0]=11;remote.dayHours[1]=8;
  const saved=mergeTimesheet(base,submitted,remote).payload,inFlight=structuredClone(submitted);inFlight.dayHours[2]=7;
  const next=mergeTimesheet(submitted,inFlight,saved);assert.deepEqual(next.conflicts,[]);assert.deepEqual(next.payload.dayHours.slice(0,3),[11,8,7]);
  inFlight.dayHours[1]=10;assert.equal(mergeTimesheet(submitted,inFlight,saved).conflicts[0].day,2);
});
test('JSON object key order and empty actual defaults do not generate false conflicts',()=>{
  const b=make(),l=structuredClone(b),r=structuredClone(b);b.normSnapshot={weeklyHours:40,baseDayHours:8};l.normSnapshot={baseDayHours:8,weeklyHours:40};r.normSnapshot={weeklyHours:40,baseDayHours:8};
  delete b.paySummary; l.paySummary={actual:{net:null,confirmedAt:null}};r.paySummary={actual:{net:12345,confirmedAt:'2026-12-10'}};
  const m=mergeTimesheet(b,l,r);assert.deepEqual(m.conflicts,[]);assert.equal(m.payload.paySummary.actual.net,12345);
});
test('hydrated per-branch calendars are not mistaken for a changed employment period',()=>{
  const b=make(),l=structuredClone(b),r=structuredClone(b);b.payPeriods[0].calendar={isHoliday:Array(31).fill(false)};l.paySummary.status='actual_confirmed';l.paySummary.actual.net=55000;
  const merged=mergeTimesheet(b,l,r,{actualOnly:true});assert.equal(merged.payload.paySummary.status,'actual_confirmed');assert.deepEqual(merged.conflicts,[]);
});
test('malformed stored hours cannot turn into nulls or zeros while merging',()=>{
  const base=make(),remote=structuredClone(base);remote.dayHours[2]='broken';assert.throws(()=>mergeTimesheet(base,base,remote),/некорректные часы за 3-е число/);
});
