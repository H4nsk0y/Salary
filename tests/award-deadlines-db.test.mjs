import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const why='Всегда помогает коллегам и внимательно выполняет свою работу.';
test('award deadlines close all voting RPCs, preserve private reasons, publish new yearly reasons and compact old results', {skip:!process.env.PGLITE_MODULE},async()=>{
  const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
  const ids=[1,2,3,4].map(n=>`00000000-0000-0000-0000-00000000000${n}`),[owner,voter,a,b]=ids;
  const scalar=async(sql,args=[])=>(await db.query(sql,args)).rows[0].data;
  const as=async id=>{await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
  const at=async date=>{await db.exec('reset role');await db.query("select set_config('test.award_now',$1,false)",[date]);};
  const cast=(rpc,kind,start,nominee,token)=>db.query(`select ${rpc}($1,$2,$3,$4,$5)`,[kind,start,nominee,why,`10000000-0000-0000-0000-00000000000${token}`]);
  try{
    await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key);create table profiles(user_id uuid primary key,display_name text,position text,avatar_url text);
      create table departments(key text primary key,name text);create table department_members(user_id uuid,department_key text,created_at timestamptz default now());
      create table department_position_catalog(department_key text,position_value text,label text);
      insert into auth.users select u::uuid from unnest(array['${ids.join("','")}'])u;
      insert into profiles select id,'Сотрудник '||right(id::text,1),'operator',null from auth.users;
      insert into departments values('egais','ЕГАИС');insert into department_members(user_id,department_key) select id,'egais' from auth.users;`);
    for(const file of ['092_staff_awards.sql','093_monthly_award_messages.sql'])await db.exec(await readFile(new URL('../supabase-sql/'+file,import.meta.url),'utf8'));
    await db.query(`insert into staff_award_ballots(voter_id,kind,period_start,nominee_id,reason,request_id) values
      ($1,'month','2026-10-01',$3,$5,'20000000-0000-0000-0000-000000000001'),
      ($1,'month','2026-11-01',$4,$5,'20000000-0000-0000-0000-000000000002'),
      ($1,'month','2026-12-01',$3,$5,'20000000-0000-0000-0000-000000000003'),
      ($1,'year','2026-01-01',$3,$5,'10000000-0000-0000-0000-000000000004'),
      ($2,'year','2025-01-01',$4,$5,'20000000-0000-0000-0000-000000000005')`,[voter,owner,a,b,why]);
    await at('2026-12-17T10:00:00+03:00');
    const raw=await readFile(new URL('../supabase-sql/094_award_deadlines_and_retention.sql',import.meta.url),'utf8');
    const sql=raw.replace('select clock_timestamp() $$',()=>"select current_setting('test.award_now')::timestamptz $$");assert.notEqual(sql,raw);
    await db.exec(sql);await db.exec(sql);
    assert.equal(await scalar("select _staff_award_deadline('month','2028-02-01')::text data"),'2028-02-29 09:00:00+00');
    assert.equal(await scalar("select count(*)::int data from staff_award_history where kind='month' and period_start='2026-10-01'"),1);
    await as(voter);let ctx=await scalar('select staff_awards_context() data');assert.equal(ctx.periods[0].closed,false);assert.equal(ctx.periods[0].previous_result.period_start,'2026-11-01');
    await assert.rejects(db.exec('select _staff_awards_maintain()'),/permission denied/);await assert.rejects(db.exec('select * from staff_award_history'),/permission denied/);
    await cast('staff_awards_vote_v3','year','2026-01-01',a,4);
    await db.exec('reset role');assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='year'",[voter]),false,'retry must not republish a previously private vote');
    await as(owner);await cast('staff_awards_vote_v3','year','2026-01-01',a,5);await cast('staff_awards_vote_v3','month','2026-12-01',b,6);
    await db.exec('reset role');assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='year' and period_start='2026-01-01'",[owner]),true);
    await at('2026-12-28T11:59:59+03:00');await as(owner);await assert.rejects(db.query("select staff_awards_result('month','2026-12-01')"),/AWARD_NOT_CLOSED/);
    await at('2026-12-28T12:00:00+03:00');await as(owner);ctx=await scalar('select staff_awards_context() data');
    assert.equal(ctx.periods[0].closed,true);assert.equal(ctx.periods[1].closed,false);assert.equal(ctx.periods[0].previous_result.period_start,'2026-12-01');assert.equal(ctx.periods[0].previous_result.winners.length,2);
    for(const rpc of ['staff_awards_vote','staff_awards_vote_v2','staff_awards_vote_v3'])await assert.rejects(cast(rpc,'month','2026-12-01',a,7),/AWARD_CLOSED/);
    const texts=(await db.query("select * from staff_awards_messages('month','2026-12-01')")).rows;assert.equal(texts.length,1);assert.equal(texts[0].staff_awards_messages.nominee_name,'Сотрудник 4');
    await assert.rejects(db.query("select staff_awards_result('month','2026-11-01')"),/AWARD_RESULT_EXPIRED/);
    await db.exec('reset role');const history=await scalar("select winners data from staff_award_history where kind='month' and period_start='2026-11-01'");assert.deepEqual(history,[{display_name:'Сотрудник 4'}]);
    assert.equal(await scalar("select count(*)::int data from staff_award_ballots where kind='month' and period_start<'2026-12-01'"),0);
    await at('2026-12-29T11:59:59+03:00');await as(owner);await assert.rejects(db.query("select staff_awards_messages('year','2026-01-01')"),/AWARD_NOT_CLOSED/);
    await at('2026-12-29T12:00:00+03:00');await as(owner);ctx=await scalar('select staff_awards_context() data');assert.equal(ctx.periods[1].closed,true);
    assert.equal((await db.query("select * from staff_awards_messages('year','2026-01-01')")).rows.length,1);
    await assert.rejects(cast('staff_awards_vote_v3','year','2026-01-01',b,8),/AWARD_CLOSED/);
    await db.exec('reset role');await db.query('update profiles set avatar_url=$1 where user_id=$2',[`${a}/photo.webp`,a]);
    await as(owner);ctx=await scalar('select staff_awards_context() data');assert.equal(ctx.periods[1].previous_result.winners[0].avatar_url,`${a}/photo.webp`);
    await at('2027-01-01T00:00:00+03:00');await as(owner);ctx=await scalar('select staff_awards_context() data');assert.equal(ctx.periods[0].closed,false);assert.equal(ctx.periods[1].closed,false);assert.equal(ctx.periods[0].previous_result.period_start,'2026-12-01');
    await cast('staff_awards_vote_v3','month','2027-01-01',a,9);
    await at('2027-01-31T12:00:00+03:00');await as(owner);ctx=await scalar('select staff_awards_context() data');assert.equal(ctx.periods[0].previous_result.period_start,'2027-01-01');
    await db.exec('reset role');assert.equal(await scalar("select count(*)::int data from staff_award_ballots where kind='month' and period_start='2026-12-01'"),0);
    assert.equal(await scalar("select count(*)::int data from staff_award_history where kind='month' and period_start='2026-12-01'"),1);
    await db.exec("select set_config('request.jwt.claim.sub','',false);set role authenticated");await assert.rejects(db.exec('select staff_awards_context()'),/NO_SESSION/);
    await db.exec('reset role;set role anon');await assert.rejects(db.exec('select staff_awards_context()'),/permission denied/);
  }finally{await db.close();}
});
