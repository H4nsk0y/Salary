import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createEmployeeSearchIndex, employeeSearchWords, matchesEmployeeSearch} from '../js/features/employeeSearch.js';
import {preparePersonalYearReview} from '../js/features/preparePersonalYearReview.js';
import {buildPersonalYearReview} from '../js/features/personalYearStats.js';

test('preloaded offline controller version matches the offline document',async()=>{
  const html=await readFile(new URL('../offline.html',import.meta.url),'utf8'),sw=await readFile(new URL('../service-worker.js',import.meta.url),'utf8');
  const source=html.match(/src="(\.\/js\/offline\.js\?v=[^"]+)"/)[1];assert.ok(sw.includes('"'+source+'"'));
});

test('employee search indexes once and matches all words in any order, including ё and position labels',()=>{
  let calls=0;
  const index=createEmployeeSearchIndex(row=>{calls++;return [row.name,'Старший оператор ЕГАИС'];});
  const row={name:'Казанфаров  Семён Амир'};
  for(const query of ['семен КАЗАНФАРОВ','амир оператор','  егаис  семён '])assert.equal(matchesEmployeeSearch(index(row),employeeSearchWords(query)),true);
  assert.equal(matchesEmployeeSearch(index(row),employeeSearchWords('амир склад')),false);
  assert.equal(calls,1);
});
test('shared annual preparation preserves calculation inputs and does not invent calendars',async()=>{
  const month={year:2025,month:1,payload:{dayHours:Array(28).fill(0),nightHours:Array(28).fill(0),leaveType:Array(28).fill(null),isHoliday:Array(28).fill(false),isShortDay:Array(28).fill(false),isTransferredOff:Array(28).fill(false),moneySnapshot:{oklad:60000},paySummary:{actual:{advance:35000,remaining:45000,confirmedAt:'2025-03-10'}}}};
  month.payload.dayHours[0]=11;month.payload.leaveType[1]='edu_paid';
  const before=structuredClone(month),profile={weekly_hours:40,branch:'contract_odyssey'},now=Date.parse('2026-12-21');
  const prepared=await preparePersonalYearReview([month],2025,profile,{now,loadCalendar:()=>{throw new Error('must use complete saved calendar');}});
  assert.deepEqual(prepared,buildPersonalYearReview([month],2025,profile,now));assert.deepEqual(month,before);
  const incomplete=structuredClone(month);delete incomplete.payload.isHoliday;
  const missing=await preparePersonalYearReview([incomplete],2025,profile,{now,loadCalendar:()=>{throw new Error('network');}});
  assert.equal(missing.missingCalendarMonths,1);assert.equal(missing.annualBalance,null);
});

test('database diagnostics are owner-only and branch overview inherits original access checks',{skip:!process.env.PGLITE_MODULE},async()=>{
  const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function public.is_owner() returns boolean language sql stable as $$select current_setting('request.jwt.claim.sub',true)='00000000-0000-0000-0000-000000000001'$$;
      create table profiles(user_id uuid,branch text);insert into profiles values('00000000-0000-0000-0000-000000000002','chateau_alvisa');
      create function public.list_department_shift_overview(text,date,integer) returns table(target_date date,display_name text,user_id uuid) language plpgsql security definer as $$begin
        if auth.uid() is null then raise exception 'NO_SESSION';end if;
        if $1<>'allowed' then raise exception 'ACCESS_DENIED';end if;
        return query select $2,'Коллега'::text,'00000000-0000-0000-0000-000000000002'::uuid;end;$$;`);
    for (const file of ['097_schedule_branch_labels.sql','099_owner_database_tables.sql']){
      const sql=await readFile(new URL('../supabase-sql/'+file,import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
    }
    await db.exec('set role anon');await assert.rejects(db.exec('select owner_get_database_tables()'),/permission denied/);
    await assert.rejects(db.exec("select list_department_shift_overview_v2('allowed',current_date,2)"),/permission denied/);
    await db.exec('reset role;set role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",['00000000-0000-0000-0000-000000000002']);
    await assert.rejects(db.exec('select owner_get_database_tables()'),/ACCESS_DENIED/);
    await assert.rejects(db.exec("select list_department_shift_overview_v2('denied',current_date,2)"),/ACCESS_DENIED/);
    const rows=(await db.query("select list_department_shift_overview_v2('allowed',current_date,2) data")).rows[0].data;
    assert.equal(rows[0].branch,'chateau_alvisa');assert.equal(rows.length,1);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",['00000000-0000-0000-0000-000000000001']);
    const tables=(await db.query('select * from owner_get_database_tables()')).rows;assert.ok(tables.length<=8);assert.ok(tables.find(row=>row.table_name==='profiles'));
    await assert.rejects(db.exec('select * from profiles'),/permission denied/);
  }finally{await db.close();}
});
