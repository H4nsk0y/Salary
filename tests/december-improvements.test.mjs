import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createSleighSchedule, takeSleighFlight, isLocalSleighPreview } from '../js/features/festiveSleighModel.js';
import { chooseFestiveTrack, FESTIVE_TRACKS } from '../js/features/festivePlaylist.js';
import { stat } from 'node:fs/promises';
const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('sleigh is optional per page, has no five-minute guarantee and never flies more than three times', () => {
  assert.equal(isLocalSleighPreview('http://127.0.0.1:5500/index.html?sleigh-preview=1'), true);
  assert.equal(isLocalSleighPreview('https://h4nsk0y.ru/index.html?sleigh-preview=1'), false);
  assert.equal(isLocalSleighPreview('http://localhost/index.html'), false);
  const absent=createSleighSchedule(1000,()=>1);assert.equal(absent.dueAt,Infinity);assert.equal(takeSleighFlight(absent,1e15),false);
  const draws=[.1,.9];assert.ok(createSleighSchedule(0,()=>draws.shift()).dueAt>300000);
  const state = createSleighSchedule(1000, () => 0);
  assert.equal(state.dueAt, 91000);
  assert.equal(takeSleighFlight(state, 90999), false);
  assert.equal(takeSleighFlight(state, 91000, false), false);
  assert.equal(takeSleighFlight(state, 91000, true, true), false);
  assert.equal(takeSleighFlight(state, 91000, true, false, () => 0), true);
  assert.equal(takeSleighFlight(state, 181000, true, false, () => 0), true);
  assert.equal(takeSleighFlight(state, 271000, true, false, () => 0), true);
  assert.equal(takeSleighFlight(state, 9999999), false);
  assert.equal(state.flights, 3);
  assert.equal(createSleighSchedule(0, () => 0).flights, 0);
});
test('playlist changes by Moscow day or activation while keeping stable track identities', () => {
  const tracks = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  const start = Date.parse('2026-12-02T00:00:00+03:00');
  assert.equal(chooseFestiveTrack(start, 0, 'daily', tracks).id, chooseFestiveTrack(start + 86399999, 99, 'daily', tracks).id);
  assert.notEqual(chooseFestiveTrack(start - 1, 0, 'daily', tracks).id, chooseFestiveTrack(start, 0, 'daily', tracks).id);
  assert.equal(chooseFestiveTrack(start, 1, 'activation', tracks).id, 'two');
  assert.equal(chooseFestiveTrack(start, 4, 'activation', tracks).id, 'two');
  assert.equal(chooseFestiveTrack(start, 0, 'daily', []), null);
});
test('all six festive tracks exist and the five new compressed files stay under 10 MB in total', async () => {
  assert.equal(FESTIVE_TRACKS.length, 6);
  assert.equal(new Set(FESTIVE_TRACKS.map(track => track.id)).size, 6);
  let newBytes = 0;
  for (const track of FESTIVE_TRACKS) {
    const info = await stat(new URL(track.src, new URL('../js/features/festivePlaylist.js', import.meta.url)));
    assert.ok(info.size > 100000);
    if (track.id !== 'festive-original') newBytes += info.size;
  }
  assert.ok(newBytes < 10000000);
});
test('own profile has no personnel-number field and mobile auxiliary scrollbar is disabled', async () => {
  assert.doesNotMatch(await read('profile.html'), /for="tabNumber|id="tabNumber|Табельный номер/);
  assert.match(await read('styles/pages/admin.css'), /@media \(hover: none\) and \(pointer: coarse\) \{\s*\.top-table-scroll \{\s*display: none/);
  assert.match(await read('styles/pages/admin.css'), /any-pointer: coarse/);
});

test('weekly norm migration preserves validation functions and supports 36 in every write path', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  try {
    await db.exec(`create table profiles(weekly_hours numeric constraint profiles_weekly_hours_check check(weekly_hours in (35,40)));
      create function validate_profile_write() returns trigger language plpgsql as $$begin
        if new.weekly_hours not in (35,40) then raise exception 'INVALID_WEEKLY_HOURS'; end if; return new; end$$;
      create trigger validate before insert or update on profiles for each row execute function validate_profile_write();
      create function owner_update_user_profile(uuid,text,text,text,text,text,date,p_weekly_hours numeric) returns numeric language plpgsql as $$
      declare v_weekly_hours numeric := case when p_weekly_hours = 35 then 35 when p_weekly_hours = 40 then 40 else null end;
      begin if p_weekly_hours not in (35, 40) then raise exception 'INVALID_WEEKLY_HOURS'; end if; return v_weekly_hours; end$$;
      create function leader_update_department_user(uuid,p_patch jsonb) returns numeric language plpgsql as $$begin
        if (p_patch->>'weekly_hours')::numeric not in (35,40) then raise exception 'INVALID_WEEKLY_HOURS'; end if;
        return (p_patch->>'weekly_hours')::numeric; end$$;`);
    const sql = await read('supabase-sql/084_weekly_hours_36.sql');
    await db.exec(sql); await db.exec(sql);
    await db.exec('insert into profiles values(35),(36),(40)');
    assert.equal((await db.query("select owner_update_user_profile(null,null,null,null,null,null,null,36) value")).rows[0].value, '36');
    assert.equal((await db.query(`select leader_update_department_user(null,'{"weekly_hours":36}') value`)).rows[0].value, '36');
    await assert.rejects(db.exec('insert into profiles values(34)'), /INVALID_WEEKLY_HOURS/);
  } finally { await db.close(); }
});

test('department candidates cannot be stolen or added across position boundaries; hidden order slots survive', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table profiles(user_id uuid primary key, role text default 'user', display_name text,position text,branch text);
      create table department_editors(department_key text,user_id uuid);
      create table department_members(department_key text,user_id uuid,sort_order int,created_at timestamptz default now(),primary key(department_key,user_id));
      create table department_position_catalog(department_key text,position_value text,label text);
      create table owner_audit_log(actor_user_id uuid,target_user_id uuid,action text,details jsonb);
      create function can_edit_department(text) returns boolean language sql stable security definer as $$select exists(select 1 from department_editors where department_key=$1 and user_id=auth.uid())$$;
      insert into department_editors values('warehouse','${id(1)}'),('egais','${id(2)}');
      insert into department_position_catalog values('warehouse','loader','Грузчик'),('egais','egais_operator','Оператор ЕГАИС');
      insert into profiles(user_id,display_name,position) values
        ('${id(3)}','A','loader'),('${id(4)}','Hidden','loader'),('${id(5)}','B','loader'),
        ('${id(6)}','Candidate','loader'),('${id(7)}','Wrong department','egais_operator'),('${id(8)}','Legacy','Грузчик');
      insert into department_members values('warehouse','${id(3)}',10,now()),('warehouse','${id(4)}',20,now()),('warehouse','${id(5)}',30,now());`);
    const sql = await read('supabase-sql/085_department_staffing_and_order.sql');
    await db.exec(sql); await db.exec(sql);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id(1)}',false);`);
    const candidates = (await db.query("select managed_list_department_candidates('warehouse') result")).rows[0].result;
    assert.deepEqual(candidates.map(user => user.display_name), ['Candidate', 'Legacy']);
    assert.equal((await db.query("select managed_list_department_candidates('warehouse','грузч') result")).rows[0].result.length, 2);
    await db.exec(`select set_department_member_order('warehouse',array['${id(5)}','${id(3)}']::uuid[])`);
    await db.exec('reset role');
    assert.deepEqual((await db.query('select user_id from department_members order by sort_order')).rows.map(row => row.user_id), [id(5), id(4), id(3)]);
    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${id(1)}',false);`);
    await assert.rejects(db.exec(`select managed_add_department_candidate('warehouse','${id(7)}')`), /POSITION_MISMATCH/);
    await db.exec(`select managed_add_department_candidate('warehouse','${id(6)}')`);
    await assert.rejects(db.exec(`select managed_add_department_candidate('warehouse','${id(6)}')`), /ALREADY_ASSIGNED/);
    await assert.rejects(db.exec(`select managed_list_department_candidates('egais')`), /ACCESS_DENIED/);
    await assert.rejects(db.exec(`select set_department_member_order('warehouse',array['${id(7)}']::uuid[])`), /MISMATCH/);
    await assert.rejects(db.exec(`select set_department_member_order('warehouse',array['${id(3)}','${id(3)}']::uuid[])`), /DUPLICATE/);
    await db.exec(`select set_config('request.jwt.claim.sub','${id(8)}',false);`);
    await assert.rejects(db.exec(`select managed_add_department_candidate('warehouse','${id(8)}')`), /ACCESS_DENIED/);
  } finally { await db.close(); }
});

test('owner alerts fire only on new registrations and critical errors, deduplicate and remain service-only', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite(); const owner = '00000000-0000-0000-0000-000000000001', user = '00000000-0000-0000-0000-000000000002';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
      insert into auth.users(id) values('${owner}'),('${user}');
      create table profiles(user_id uuid primary key,role text,display_name text);
      insert into profiles values('${owner}','owner','Owner'),('${user}','user','User');
      create table user_notifications(id bigserial primary key,user_id uuid,actor_user_id uuid,type text,title text,body text,url text,created_at timestamptz default now(),expires_at timestamptz,push_sent_at timestamptz);
      create table client_error_logs(id bigserial primary key,user_id uuid,kind text,message text,page text);`);
    const sql = await read('supabase-sql/086_owner_system_alerts.sql');
    await db.exec(sql); await db.exec(sql);
    await db.exec(`insert into auth.users(id) values('00000000-0000-0000-0000-000000000003'); update auth.users set raw_user_meta_data='{"display_name":"New"}' where id='${user}';`);
    assert.equal((await db.query("select count(*)::int count from user_notifications where type='owner_user_registered'")).rows[0].count, 1);
    await db.exec(`insert into client_error_logs(user_id,kind,message,page) values
      ('${user}','window_error','Cannot read properties of null','/table.html'),
      ('${user}','window_error','Cannot read properties of null','/table.html'),
      ('${user}','unhandled_rejection','Failed to fetch','/table.html'),
      ('${user}','validation','Please fill a field','/profile.html');`);
    assert.equal((await db.query("select count(*)::int count from user_notifications where type='owner_client_error'")).rows[0].count, 1);
    await db.exec('set role authenticated');
    await assert.rejects(db.exec("select * from claim_owner_system_push('owner_client_error',null,10)"), /permission denied/);
    await assert.rejects(db.exec('select _queue_owner_system_push()'), /permission denied/);
    await db.exec('reset role; set role service_role;');
    assert.equal((await db.query("select * from claim_owner_system_push('owner_client_error',$1,10)", [user])).rows.length, 0);
    assert.equal((await db.query("select * from claim_owner_system_push('owner_client_error',$1,10)", [owner])).rows.length, 1);
    assert.equal((await db.query("select * from claim_owner_system_push('owner_client_error',null,10)")).rows.length, 0);
    assert.equal((await db.query("select * from claim_owner_system_push('owner_login',null,10)")).rows.length, 0);
    await db.exec('reset role; alter table user_notifications rename to temporarily_unavailable_notifications');
    await db.exec(`insert into auth.users(id) values('00000000-0000-0000-0000-000000000004')`);
    assert.equal((await db.query('select count(*)::int count from auth.users')).rows[0].count, 4);
  } finally { await db.close(); }
});
