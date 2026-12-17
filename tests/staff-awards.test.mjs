import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createAwardsDemo,demoCandidates} from '../js/features/awardsDemo.js';
import {awardGroups,canChangeAward,normalizeAwardReason} from '../js/features/awardsModel.js';
import {createAwardAudioFocus} from '../js/features/awardAudioFocus.js';
import {monthlyMessageFrame,monthlyMessageDuration} from '../js/features/monthlyAwardMessages.js';
import {annualAwardFrame} from '../js/features/annualAwardTimeline.js';
const why='Всегда помогает коллегам и внимательно выполняет свою работу.';

test('annual ceremony has deterministic chapters and immediate reduced-motion results',()=>{
  assert.equal(annualAwardFrame(0).chapter,'months');assert.equal(annualAwardFrame(11999).month,11);
  assert.equal(annualAwardFrame(12000).chapter,'departments');assert.equal(annualAwardFrame(20000).chapter,'values');
  assert.equal(annualAwardFrame(26000).chapter,'assembly');assert.equal(annualAwardFrame(32500).assembly,1);
  assert.equal(annualAwardFrame(30000).chapter,'flight');assert.equal(annualAwardFrame(32500).chapter,'rise');assert.equal(annualAwardFrame(37500).chapter,'anticipation');
  assert.notEqual(annualAwardFrame(41099).chapter,'winner');assert.equal(annualAwardFrame(41100).chapter,'winner');
  assert.equal(annualAwardFrame(56500).finished,false);assert.equal(annualAwardFrame(86400000).finished,false);
  assert.equal(annualAwardFrame(0,true).chapter,'winner');assert.equal(annualAwardFrame(0,true).finished,true);
});

test('monthly messages fade in/out, repeat the complete list and allow extra reading time for long reasons',()=>{
  const messages=[{text:'Первый текст'},{text:'Второй текст'}];
  assert.equal(monthlyMessageFrame(messages,0).opacity,0);
  assert.equal(monthlyMessageFrame(messages,1000).opacity,1);
  assert.ok(Math.abs(monthlyMessageFrame(messages,6500).opacity-.5)<.001);
  assert.equal(monthlyMessageFrame(messages,7000).index,1);
  assert.equal(monthlyMessageFrame(messages,14000).index,0);
  assert.equal(monthlyMessageFrame(messages,0,true).opacity,1);
  assert.equal(monthlyMessageFrame([],1000),null);
  assert.ok(monthlyMessageDuration({text:'a'.repeat(2000)})>80000);
});

test('demo matches monthly replacement and yearly immutability, supports rollover, ties and empty results',()=>{
  const demo=createAwardsDemo(null,new Date('2026-12-17T12:00:00+03:00')),a=demoCandidates[0].user_id,b=demoCandidates[1].user_id;
  demo.vote('month',demo.state.month,a,why,'first');demo.vote('month',demo.state.month,a,why,'first');
  assert.equal(demo.state.votes.month.changes,0);
  demo.vote('month',demo.state.month,b,why,'second');
  assert.equal(canChangeAward(demo.context().periods[0]),false);
  assert.throws(()=>demo.vote('month',demo.state.month,a,why,'third'),/MONTH_VOTE_LOCKED/);
  demo.vote('year',demo.state.year,a,why,'annual');assert.throws(()=>demo.vote('year',demo.state.year,b,why,'annual-2'),/YEAR_VOTE_LOCKED/);
  demo.nextMonth();assert.equal(demo.state.month,'2027-01-01');assert.equal(demo.state.votes.month,undefined);assert.equal(demo.state.year,'2027-01-01');assert.equal(demo.state.votes.year,undefined);
  const november=createAwardsDemo(null,new Date('2026-11-17T12:00:00+03:00'));november.vote('year',november.state.year,a,why,'annual');november.nextMonth();assert.equal(november.state.votes.year.nominee_id,a);
  demo.state.closed=true;demo.state.tie=true;assert.equal(demo.result('month').winners.length,2);
  demo.state.empty=true;assert.equal(demo.result('year').winners.length,0);
  demo.reset();assert.equal(demo.state.month,'2026-12-01');
  assert.throws(()=>demo.vote('month',demo.state.month,a,' '.repeat(60),'short'),/AWARD_REASON_REQUIRED/);
  assert.equal(normalizeAwardReason('  Помогает\n коллегам  '),'Помогает коллегам');
  assert.equal(awardGroups(demoCandidates,'Мария лаборатория')[0].people.length,1);
});

test('award audio temporarily mutes current/new players and restores their previous state',()=>{
  const target=new EventTarget();let audio={muted:false};const focus=createAwardAudioFocus(()=>audio,target);
  const dispatch=active=>{const e=new Event('alvisa:awards-audio');e.detail={active};target.dispatchEvent(e);};
  dispatch(true);assert.equal(audio.muted,true);const old=audio;audio={muted:true};focus.apply();assert.equal(old.muted,false);
  dispatch(false);assert.equal(audio.muted,true);focus.dispose();
});

test('Postgres enforces one monthly change, no annual change, private reasons and immutable closed results', {skip:!process.env.PGLITE_MODULE},async()=>{
  const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
  const ids=Array.from({length:5},(_,i)=>`00000000-0000-0000-0000-00000000000${i+1}`),[owner,voter,a,b,unassigned]=ids;
  const scalar=async(sql,args=[])=>(await db.query(sql,args)).rows[0].data;
  const as=async id=>{await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
  try{
    await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key);
      create table profiles(user_id uuid primary key,display_name text,position text,avatar_url text);
      create table departments(key text primary key,name text);
      create table department_members(user_id uuid,department_key text,created_at timestamptz default now());
      create table department_position_catalog(department_key text,position_value text,label text);
      insert into auth.users select u::uuid from unnest(array['${ids.join("','")}'])u;
      insert into profiles select id,'Сотрудник '||right(id::text,1),'operator',null from auth.users;
      insert into departments values('egais','ЕГАИС'),('lab','Лаборатория');
      insert into department_members(user_id,department_key) values('${owner}','egais'),('${voter}','egais'),('${a}','egais'),('${b}','lab');`);
    const sql=await readFile(new URL('../supabase-sql/092_staff_awards.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);
    const messagesSql=await readFile(new URL('../supabase-sql/093_monthly_award_messages.sql',import.meta.url),'utf8');await db.exec(messagesSql);await db.exec(messagesSql);
    await as(voter);const ctx=await scalar('select staff_awards_context() data'),month=ctx.periods[0].period_start,year=ctx.periods[1].period_start;
    assert.equal(ctx.eligible,true);assert.equal(ctx.periods[0].own,null);assert.equal(ctx.periods[0].total_votes,undefined);
    assert.equal((await db.query('select * from staff_awards_candidates()')).rows.length,3);
    const cast=(kind,start,nominee,reason,token)=>db.query('select staff_awards_vote($1,$2,$3,$4,$5)',[kind,start,nominee,reason,`10000000-0000-0000-0000-00000000000${token}`]);
    await assert.rejects(cast('month',month,a,'a'.repeat(29),1),/AWARD_REASON_REQUIRED/);
    await assert.rejects(cast('month',month,a,' '.repeat(50),1),/AWARD_REASON_REQUIRED/);
    await assert.rejects(cast('month',month,voter,why,1),/SELF_VOTE_DENIED/);
    await assert.rejects(cast('month',month,unassigned,why,1),/NOMINEE_NOT_FOUND/);
    await assert.rejects(cast('month','2000-01-01',a,why,1),/AWARD_PERIOD_CHANGED/);
    await cast('month',month,a,why,1);await cast('month',month,a,why,1);
    await assert.rejects(cast('month',month,b,why,1),/AWARD_REQUEST_CONFLICT/);
    await cast('month',month,b,why,2);await cast('month',month,b,why,2);
    await assert.rejects(cast('month',month,a,why,3),/MONTH_VOTE_LOCKED/);
    await cast('year',year,a,why,4);await assert.rejects(cast('year',year,b,why,5),/YEAR_VOTE_LOCKED/);
    const own=await scalar('select staff_awards_context() data');assert.equal(own.periods[0].own.changes,1);assert.equal(own.periods[0].own.nominee_id,b);
    await assert.rejects(db.exec('select * from staff_award_ballots'),/permission denied/);
    await assert.rejects(db.query('select _staff_award_result($1,$2)',['month',month]),/permission denied/);
    await assert.rejects(db.query('select staff_awards_result($1,$2)',['month',month]),/AWARD_NOT_CLOSED/);
    await assert.rejects(db.query('select * from staff_awards_month_messages($1)',[month]),/AWARD_NOT_CLOSED/);
    await as(owner);assert.equal((await scalar('select staff_awards_context() data')).periods[0].own,null);
    await db.query('select staff_awards_vote_v2($1,$2,$3,$4,$5)',['month',month,a,why,'30000000-0000-0000-0000-000000000001']);
    await db.query('select staff_awards_vote_v2($1,$2,$3,$4,$5)',['year',year,a,why,'30000000-0000-0000-0000-000000000002']);
    await assert.rejects(db.exec('select * from staff_award_ballots'),/permission denied/);
    await as(unassigned);assert.equal((await scalar('select staff_awards_context() data')).eligible,false);
    await assert.rejects(cast('month',month,a,why,6),/AWARD_MEMBERSHIP_REQUIRED/);
    await db.exec('reset role');
    assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='month'",[owner]),true);
    assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='year'",[owner]),false);
    assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='month'",[voter]),false);
    await as(owner);await cast('month',month,b,why,8);await db.exec('reset role');
    assert.equal(await scalar("select reason_public data from staff_award_ballots where voter_id=$1 and kind='month'",[owner]),false);
    const past=await scalar("select (date_trunc('month',clock_timestamp() at time zone 'Europe/Moscow')-interval '1 month')::date::text data");
    await db.query(`insert into staff_award_ballots(voter_id,kind,period_start,nominee_id,reason,request_id) values($1,'month',$2,$3,$4,'20000000-0000-0000-0000-000000000001'),($5,'month',$2,$6,$4,'20000000-0000-0000-0000-000000000002')`,[voter,past,a,why,owner,b]);
    await db.query("update staff_award_ballots set reason_public=true where period_start=$1 and voter_id=$2 and kind='month'",[past,voter]);
    // The initial context finalized the previous period empty; reset only this isolated fixture.
    await db.query('delete from staff_award_results where kind=$1 and period_start=$2',['month',past]);
    await as(voter);const result=await scalar('select staff_awards_result($1,$2) data',['month',past]);
    assert.equal(result.winners.length,2);assert.equal(result.total_votes,2);assert.equal(result.top_votes,1);
    assert.equal(JSON.stringify(result).includes('reason'),false);assert.equal(JSON.stringify(result).includes('voter'),false);
    const publicMessages=(await db.query('select * from staff_awards_month_messages($1)',[past])).rows;
    assert.equal(publicMessages.length,1);assert.deepEqual(Object.keys(publicMessages[0].staff_awards_month_messages).sort(),['nominee_name','text']);
    assert.equal(publicMessages[0].staff_awards_month_messages.text,why);
    await db.exec('reset role');
    const earlier=await scalar("select (date_trunc('month',clock_timestamp() at time zone 'Europe/Moscow')-interval '2 months')::date::text data");
    await db.query(`insert into staff_award_ballots(voter_id,kind,period_start,nominee_id,reason,request_id) values
      ($1,'month',$2,$3,$4,'40000000-0000-0000-0000-000000000001'),
      ($5,'month',$2,$3,$4,'40000000-0000-0000-0000-000000000002'),
      ($3,'month',$2,$6,$7,'40000000-0000-0000-0000-000000000003')`,[voter,earlier,a,why,owner,b,'Это текст за другого кандидата, его нельзя показывать в поздравлении победителю.']);
    await db.query('update staff_award_ballots set reason_public=true where period_start=$1',[earlier]);
    await as(voter);const onlyWinner=(await db.query('select * from staff_awards_month_messages($1)',[earlier])).rows;
    assert.equal(onlyWinner.length,1);assert.equal(onlyWinner[0].staff_awards_month_messages.text,why);
    await db.exec('reset role');await db.query("delete from staff_award_ballots where kind='month' and period_start=$1",[past]);
    await as(voter);assert.deepEqual(await scalar('select staff_awards_result($1,$2) data',['month',past]),result);
    await db.exec("reset role;select set_config('request.jwt.claim.sub','',false);set role authenticated");
    await assert.rejects(db.exec('select staff_awards_context()'),/NO_SESSION/);
    await db.exec('reset role;set role anon');await assert.rejects(db.exec('select staff_awards_context()'),/permission denied/);
  }finally{await db.close();}
});
