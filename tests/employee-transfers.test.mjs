import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('dated transfers preserve history, lock terms, apply atomically and protect RPC/table access in Postgres', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  const owner = '00000000-0000-0000-0000-000000000001', worker = '00000000-0000-0000-0000-000000000002', editor = '00000000-0000-0000-0000-000000000003';
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0].data;
  const as = async id => { await db.exec('reset role; set role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)", [id]); };
  const service = async () => { await db.exec('reset role'); await db.exec("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claim.role','',false)"); };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
      create table auth.users(id uuid primary key);
      create table profiles(user_id uuid primary key,role text,position text,branch text,oklad numeric,gender text,weekly_hours numeric,employment_date date);
      create table departments(key text primary key,name text);
      create table department_members(user_id uuid,department_key text,created_at timestamptz default now());
      create table department_editors(user_id uuid,department_key text);
      create table department_position_catalog(department_key text,position_value text,label text,is_leader_position boolean default false);
      create table timesheets(user_id uuid,year integer,month integer,payload jsonb,primary key(user_id,year,month));
      create table owner_audit_log(actor_user_id uuid,target_user_id uuid,action text,details jsonb);
      create function is_owner() returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select coalesce((select role='owner' from profiles where user_id=auth.uid()),false) $$;
      create function can_edit_department(dept text) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select is_owner() or exists(select 1 from department_editors where user_id=auth.uid() and department_key=dept) $$;
      create function _owner_write_audit(actor uuid,target uuid,act text,info jsonb) returns void language sql as $$ insert into owner_audit_log values(actor,target,act,info) $$;
      create function get_my_app_context() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$ select jsonb_build_object('profile',to_jsonb(p)) from profiles p where user_id=auth.uid() $$;
      grant select,update on profiles,timesheets,department_members to authenticated;
      grant delete on department_members to authenticated;
      grant insert on timesheets to authenticated;
      insert into auth.users values('${owner}'),('${worker}'),('${editor}');
      insert into profiles values('${owner}','owner','director','chateau_alvisa',100000,'male',40,'2020-01-01'),
        ('${worker}','user','loader','chateau_alvisa',40390,'male',40,'2023-02-13'),('${editor}','user','egais_operator','chateau_alvisa',56000,'male',40,'2020-01-01');
      insert into departments values('warehouse','Склад'),('egais','ЕГАИС');
      insert into department_members(user_id,department_key) values('${worker}','warehouse');
      insert into department_editors values('${worker}','warehouse'),('${editor}','egais');
      insert into department_position_catalog values('warehouse','loader','Грузчик',false),('egais','egais_operator','Оператор ЕГАИС',false),('egais','egais_head','Руководитель',true);`);
    const sql = await readFile(new URL('../supabase-sql/090_dated_employee_transfers.sql', import.meta.url), 'utf8');
    await db.exec(sql); await db.exec(sql);
    const ref = await scalar("select jsonb_build_object('date',((now() at time zone 'Europe/Moscow')::date+6)::text,'y',extract(year from now() at time zone 'Europe/Moscow')::integer,'m',extract(month from now() at time zone 'Europe/Moscow')::integer-1) data");
    const target = new Date(ref.date + 'T12:00:00Z'), y = target.getUTCFullYear(), m = target.getUTCMonth();
    const prior = new Date(Date.UTC(y, m - 1, 1));
    const payload = { year: y, month: m, dayHours: Array(31).fill(0), nightHours: Array(31).fill(0), leaveType: Array(31).fill(null), shiftComments: Array(31).fill(''),
      moneySnapshot: { okladSnapshot: 40390.25, hazardRateSnapshot: .04 }, paySummary: { calculated: { net: 111 }, actual: { confirmedAt: '2026-01-01', advance: 500 } } };
    await db.query('insert into timesheets values($1,$2,$3,$4)', [worker, y, m, JSON.stringify(payload)]);
    await db.query('insert into timesheets values($1,$2,$3,$4)', [worker, prior.getUTCFullYear(), prior.getUTCMonth(), JSON.stringify({ ...payload, month: prior.getUTCMonth() })]);
    await as(worker);
    await assert.rejects(db.query('select owner_schedule_employee_transfer($1,$2,$3,$4,$5,$6)', [worker, ref.date, 'egais', 'egais_operator', 'contract_odyssey', 56000]), /ACCESS_DENIED/);
    await assert.rejects(db.query('select * from employee_transfers'), /permission denied/);
    await as(owner);
    const schedule = () => scalar('select owner_schedule_employee_transfer($1,$2,$3,$4,$5,$6,40) data', [worker, ref.date, 'egais', 'egais_operator', 'contract_odyssey', 56000]);
    const transfer = await schedule();
    assert.equal(transfer.before_terms.oklad, 40390); assert.equal(transfer.after_terms.hazardRate, 0);
    assert.equal(await scalar('select oklad data from profiles where user_id=$1', [worker]), '40390');
    const affected = await scalar('select payload data from timesheets where user_id=$1 and year=$2 and month=$3', [worker, y, m]);
    assert.equal(affected.payPeriods.at(-1).oklad, 56000);
    assert.equal(affected.payPeriods[0].oklad, 40390.25); // Preserve the saved month's precise salary.
    assert.deepEqual(affected.dayHours, payload.dayHours); assert.deepEqual(affected.paySummary.actual, payload.paySummary.actual);
    assert.equal(affected.paySummary.calculated, undefined);
    const old = await scalar('select payload data from timesheets where user_id=$1 and year=$2 and month=$3', [worker, prior.getUTCFullYear(), prior.getUTCMonth()]);
    assert.equal(old.payPeriods, undefined); assert.equal(old.paySummary.calculated.net, 111);
    await assert.rejects(schedule(), /TRANSFER_ALREADY_SCHEDULED/);
    await assert.rejects(db.query('update profiles set oklad=56000 where user_id=$1', [worker]), /USE_DATED_TRANSFER/);
    await assert.rejects(db.query('delete from department_members where user_id=$1', [worker]), /USE_DATED_TRANSFER/);
    await as(worker);
    assert.equal((await scalar('select get_my_app_context() data')).profile.has_salary_periods, true);
    assert.equal((await scalar('select get_my_timesheet_pay_periods($1,$2) data', [y, m])).at(-1).oklad, 56000);
    const forged = structuredClone(affected);
    forged.payPeriods[0].oklad = 999999;
    forged.transferMoneySnapshot = { okladSnapshot: 999999, hazardRateSnapshot: 1 };
    await db.query('update timesheets set payload=$4 where user_id=$1 and year=$2 and month=$3', [worker, y, m, JSON.stringify(forged)]);
    assert.equal((await scalar('select payload data from timesheets where user_id=$1 and year=$2 and month=$3', [worker, y, m])).payPeriods[0].oklad, 40390.25);
    await assert.rejects(db.query('select apply_due_employee_transfers()'), /permission denied/);
    await assert.rejects(db.query('select owner_cancel_employee_transfer($1)', [transfer.id]), /ACCESS_DENIED/);
    await as(editor);
    const changed = structuredClone(affected); changed.dayHours[0] = 11;
    await assert.rejects(db.query('update timesheets set payload=$4 where user_id=$1 and year=$2 and month=$3', [worker, y, m, JSON.stringify(changed)]), /TRANSFER_PERIOD_ACCESS_DENIED/);
    await as(owner);
    await db.query('select owner_cancel_employee_transfer($1)', [transfer.id]);
    assert.equal((await scalar('select payload data from timesheets where user_id=$1 and year=$2 and month=$3', [worker, y, m])).payPeriods, undefined);
    const second = await schedule();
    await service();
    assert.equal(await scalar('select apply_due_employee_transfers() data'), 0);
    // Make the scheduled row due in the isolated database, not on a real account.
    await db.query("update employee_transfers set effective_on=(now() at time zone 'Europe/Moscow')::date where id=$1", [second.id]);
    assert.equal(await scalar('select apply_due_employee_transfers() data'), 1);
    assert.equal(await scalar('select apply_due_employee_transfers() data'), 0);
    const current = await scalar('select to_jsonb(p) data from profiles p where user_id=$1', [worker]);
    assert.equal(current.oklad, 56000); assert.equal(current.position, 'egais_operator'); assert.equal(current.branch, 'contract_odyssey');
    assert.equal(current.employment_date, '2023-02-13');
    assert.equal(await scalar('select department_key data from department_members where user_id=$1', [worker]), 'egais');
    assert.equal(await scalar('select count(*)::integer data from department_editors where user_id=$1', [worker]), 0);
    assert.ok(await scalar("select count(*)::integer data from owner_audit_log where action='employee_transfer_applied'"));
    const today = await scalar("select (now() at time zone 'Europe/Moscow')::date::text data");
    const [cy, cm, cd] = today.split('-').map(Number);
    await db.query('delete from timesheets where user_id=$1 and year=$2 and month=$3', [worker, cy, cm - 1]);
    const fresh = { dayHours: Array(31).fill(0), nightHours: Array(31).fill(0), leaveType: Array(31).fill(null), shiftComments: Array(31).fill('') };
    await as(editor);
    if (cd > 1) {
      fresh.dayHours[0] = 11;
      await assert.rejects(db.query('insert into timesheets values($1,$2,$3,$4)', [worker, cy, cm - 1, JSON.stringify(fresh)]), /TRANSFER_PERIOD_ACCESS_DENIED/);
      fresh.dayHours[0] = 0;
    }
    fresh.dayHours[cd - 1] = 11;
    await db.query('insert into timesheets values($1,$2,$3,$4)', [worker, cy, cm - 1, JSON.stringify(fresh)]);
    assert.equal((await scalar('select payload data from timesheets where user_id=$1 and year=$2 and month=$3', [worker, cy, cm - 1])).payPeriods.at(-1).oklad, 56000);
  } finally { await db.close(); }
});
