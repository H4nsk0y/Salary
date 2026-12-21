import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('handover RPCs enforce isolation, acceptance, expiry, automatic completion and idempotence in Postgres', { skip: !process.env.PGLITE_MODULE }, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  const uid = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const as = async n => { await db.exec('reset role; set role authenticated'); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid(n)]); };
  const scalar = async (sql, args = []) => (await db.query(sql, args)).rows[0].data;
  const seed = async (n, date, d, night = 0) => {
    const [year, month, day] = date.split('-').map(Number);
    await db.query(`insert into timesheets(user_id,year,month,payload) values($1,$2,$3,jsonb_build_object('dayHours','[]'::jsonb,'nightHours','[]'::jsonb)) on conflict do nothing`, [uid(n), year, month - 1]);
    const row = (await db.query('select payload from timesheets where user_id=$1 and year=$2 and month=$3', [uid(n), year, month - 1])).rows[0].payload;
    while (row.dayHours.length < 31) { row.dayHours.push(0); row.nightHours.push(0); }
    row.dayHours[day - 1] = d; row.nightHours[day - 1] = night;
    await db.query('update timesheets set payload=$4 where user_id=$1 and year=$2 and month=$3', [uid(n), year, month - 1, JSON.stringify(row)]);
  };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key);
      create table profiles(user_id uuid primary key,display_name text,position text,branch text);
      create table departments(key text primary key,name text);
      create table department_members(user_id uuid,department_key text,created_at timestamptz default now());
      create table department_editors(user_id uuid,department_key text,is_leader boolean,created_at timestamptz default now());
      create table department_position_catalog(department_key text,position_value text,label text);
      create table timesheets(user_id uuid,year integer,month integer,payload jsonb,unique(user_id,year,month));
      create table user_notifications(id bigint generated always as identity,user_id uuid,actor_user_id uuid,department_key text,type text,title text,body text,url text,expires_at timestamptz,created_at timestamptz default now(),push_sent_at timestamptz);
      create function is_owner() returns boolean language sql as $$select false$$;
      insert into departments values('egais','ЕГАИС'),('warehouse','Склад');
      insert into department_position_catalog values('warehouse','storekeeper','Кладовщик'),('warehouse','loader','Грузчик');`);
    const base = (await read('supabase-sql/032_shift_checklists.sql')).split('-- Reuse the already configured')[0];
    await db.exec(base);
    await db.exec(await read('supabase-sql/034_shift_handover_notifications.sql'));
    const migration = await read('supabase-sql/089_shift_handover_tasks.sql');
    await db.exec(migration); await db.exec(migration);
    const outgoingMigration = await read('supabase-sql/098_outgoing_handover_status.sql');
    await db.exec(outgoingMigration); await db.exec(outgoingMigration);
    for (let n = 1; n <= 8; n++) {
      await db.query('insert into auth.users values($1)', [uid(n)]);
      await db.query('insert into profiles values($1,$2,$3,$4)', [uid(n), 'User ' + n, n === 5 ? 'loader' : n === 3 ? 'Кладовщик' : 'storekeeper', n === 4 ? 'odyssey' : 'chateau_alvisa']);
      await db.query('insert into department_members(user_id,department_key) values($1,$2)', [uid(n), n === 6 ? 'egais' : 'warehouse']);
    }
    const time = (await db.query("select (now() at time zone 'Europe/Moscow')::date::text date, extract(hour from now() at time zone 'Europe/Moscow')::integer as hour_value")).rows[0];
    const dateAfter = (date, offset) => new Date(Date.parse(date + 'T12:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
    const day = time.date, tomorrow = dateAfter(day, 1), yesterday = dateAfter(day, -1);
    let target;
    if (time.hour_value >= 8 && time.hour_value < 20) {
      await seed(1, day, 11); target = day + 'T20:00:00+03:00';
      for (let n = 2; n <= 8; n++) { await seed(n, day, 2, 2); await seed(n, tomorrow, 2, 5); }
    } else {
      const start = time.hour_value < 8 ? yesterday : day, end = dateAfter(start, 1);
      await seed(1, start, 2, 2); await seed(1, end, 2, 5); target = end + 'T08:00:00+03:00';
      for (let n = 2; n <= 8; n++) await seed(n, end, 11);
    }
    // User 8 has a later next shift and is not one of the actual immediate successors.
    await db.query('delete from timesheets where user_id=$1', [uid(8)]);
    await seed(8, dateAfter(target.slice(0, 10), 1), 11);
    await as(1);
    const ownChecklist = await scalar('select start_my_shift_checklist($1,false) data', [JSON.stringify([{ id: 'sender-task', text: 'Своя задача', done: false, source: 'custom' }])]);
    assert.ok(ownChecklist.shift_ends_at);
    await assert.rejects(db.query('select start_my_shift_checklist($1,false)', [JSON.stringify(ownChecklist.items)]), /ACTIVE_CHECKLIST_EXISTS/);
    const req = uid(100);
    const sent = await scalar('select send_my_shift_handover($1,$2,$3) data', [req, JSON.stringify(['Прокачать после 00:00']), 'Стикеров на 50 палет']);
    assert.equal(sent.recipients, 3); // 2, 3 and 7: same branch, same canonical position, same shift.
    const outgoing = await scalar('select get_my_outgoing_shift_handovers() data');
    assert.equal(outgoing.length, 1);
    assert.deepEqual(outgoing[0].recipients.map(row => row.name), ['User 2', 'User 3', 'User 7']);
    assert.equal(outgoing[0].recipients.every(row => row.accepted_at === null), true);
    assert.equal('tasks' in outgoing[0], false);
    assert.equal('user_id' in outgoing[0].recipients[0], false);
    assert.equal((await scalar('select send_my_shift_handover($1,$2,$3) data', [req, '[]', 'Повтор'])).id, sent.id);
    await assert.rejects(db.query('select * from shift_handover_messages'), /permission denied/);
    await assert.rejects(db.query('select _complete_shift_checklist(1,false)'), /permission denied/);
    await as(4); assert.deepEqual((await scalar('select get_my_shift_handovers() data')).incoming, []);
    assert.deepEqual(await scalar('select get_my_outgoing_shift_handovers() data'), []);
    await as(5); assert.deepEqual((await scalar('select get_my_shift_handovers() data')).incoming, []);
    await as(3);
    const ownReceipt = (await scalar('select get_my_shift_handovers() data')).incoming[0].id;
    await db.exec('reset role'); await db.query("update profiles set branch='odyssey' where user_id=$1", [uid(3)]);
    await as(3);
    assert.deepEqual((await scalar('select get_my_shift_handovers() data')).incoming, []);
    await assert.rejects(db.query('select accept_my_shift_handover($1)', [ownReceipt]), /HANDOVER_NOT_AVAILABLE/);
    await db.exec('reset role'); await db.query("update profiles set branch='chateau_alvisa' where user_id=$1", [uid(3)]);
    await as(2);
    const inbox = await scalar('select get_my_shift_handovers() data');
    const receipt = inbox.incoming[0].id;
    assert.equal(inbox.incoming[0].note, 'Стикеров на 50 палет');
    await assert.rejects(db.query('select accept_my_shift_handover($1)', [receipt]), /HANDOVER_SHIFT_NOT_STARTED/);
    await db.exec('reset role');
    // Set up a real current recipient shift to test acceptance without changing the server clock.
    const currentWindow = await scalar('select to_jsonb(w) data from _checklist_shift_window($1,now()) w', [uid(1)]);
    if (time.hour_value >= 8 && time.hour_value < 20) await seed(2, day, 11);
    else {
      const start = time.hour_value < 8 ? yesterday : day;
      await seed(2, start, 2, 2); await seed(2, dateAfter(start, 1), 2, 5);
    }
    await db.query('update shift_handover_receipts set starts_at=$2,ends_at=$3 where id=$1', [receipt, currentWindow.starts_at, currentWindow.ends_at]);
    await as(2);
    const accepted = await scalar('select accept_my_shift_handover($1) data', [receipt]);
    await as(1);
    assert.ok((await scalar('select get_my_outgoing_shift_handovers() data'))[0].recipients.find(row => row.name === 'User 2').accepted_at);
    await as(2);
    assert.equal(accepted.active.items.length, 1); assert.equal(accepted.active.items[0].done, false);
    assert.equal((await scalar('select accept_my_shift_handover($1) data', [receipt])).active.items.length, 1);
    const id = accepted.active.id;
    await scalar('select update_my_shift_checklist($1,$2,false) data', [id, JSON.stringify([{ id: 'local', text: 'Мой пункт', done: true, source: 'custom' }])]);
    const saved = await scalar('select get_my_shift_checklist_state() data');
    assert.equal(saved.active.items.length, 2); // Stale tab cannot silently discard received work.
    await as(3); await assert.rejects(db.query('select accept_my_shift_handover($1)', [receipt]), /HANDOVER_NOT_AVAILABLE/);
    await assert.rejects(db.query('select finish_my_shift_checklist($1)', [id]), /CHECKLIST_NOT_FOUND/);
    await db.exec('reset role');
    await db.query("update shift_checklists set shift_ends_at=now()-interval '1 second' where id=$1", [id]);
    await as(2);
    await assert.rejects(db.query('select update_my_shift_checklist($1,$2,false)', [id, JSON.stringify(saved.active.items)]), /SHIFT_ENDED/);
    const ended = await scalar('select get_my_shift_checklist_state() data');
    assert.equal(ended.active, null); assert.equal(ended.latest_completed.auto_completed, true);
    assert.equal(ended.latest_completed.completion_percent, 50);
    await db.exec('reset role');
    await db.query("update shift_handover_receipts set ends_at=now()-interval '1 second',starts_at=now()-interval '2 hours' where message_id=$1", [sent.id]);
    await as(2); assert.deepEqual((await scalar('select get_my_shift_handovers() data')).incoming, []);
    await db.exec('reset role; select maintain_shift_handovers()');
    assert.equal(await scalar('select count(*)::integer data from shift_handover_messages'), 0);
    assert.equal(await scalar('select count(*)::integer data from shift_handover_receipts'), 0);
    if (time.hour_value >= 8 && time.hour_value < 20) {
      await seed(2, day, 2, 2); await seed(2, tomorrow, 2, 5);
    } else await seed(2, target.slice(0, 10), 11);
    // EGAIS recipients are not restricted by branch or job title within the department.
    await db.query("update department_members set department_key='egais' where user_id=any($1::uuid[])", [[1, 2, 4, 5].map(uid)]);
    await as(1);
    const egais = await scalar('select send_my_shift_handover($1,$2,$3) data', [uid(101), '["Общая задача"]', 'ЕГАИС']);
    assert.equal(egais.recipients, 4);
    await as(4);
    assert.equal((await scalar('select get_my_shift_handovers() data')).incoming.length, 1);
    await db.exec('reset role');
    // Exact Moscow windows, midnight, consecutive nights, and month/year rollover.
    await seed(7, '2026-12-31', 2, 2); await seed(7, '2027-01-01', 4, 7); await seed(7, '2027-01-02', 2, 5);
    const window = await scalar("select to_jsonb(w) data from _checklist_shift_window($1,'2027-01-01T04:00:00+03:00') w", [uid(7)]);
    assert.equal(Date.parse(window.starts_at), Date.parse('2026-12-31T20:00:00+03:00'));
    assert.equal(Date.parse(window.ends_at), Date.parse('2027-01-01T08:00:00+03:00'));
    const next = await scalar("select to_jsonb(w) data from _checklist_shift_window($1,'2027-01-01T20:00:00+03:00') w", [uid(7)]);
    assert.equal(Date.parse(next.starts_at), Date.parse('2027-01-01T20:00:00+03:00'));
    assert.equal((await db.query("select * from _checklist_shift_window($1,'2027-01-01T08:00:00+03:00')", [uid(7)])).rows.length, 0);
    await seed(7, '2027-01-03', 7.2);
    const reduced = await scalar("select to_jsonb(w) data from _checklist_shift_window($1,'2027-01-03T10:00:00+03:00') w", [uid(7)]);
    assert.equal(Date.parse(reduced.ends_at), Date.parse('2027-01-03T17:00:00+03:00'));
    const early = await scalar("insert into shift_checklists(user_id,items,started_at) values($1,$2,'2027-01-03T07:00:00+03:00') returning to_jsonb(shift_checklists) data", [uid(7), JSON.stringify([{ id: 'early', text: 'Подготовка', done: false, source: 'custom' }])]);
    assert.equal(Date.parse(early.shift_ends_at), Date.parse('2027-01-03T17:00:00+03:00'));
    await seed(7, '2027-01-04', 2, 2);
    assert.equal((await db.query("select * from _checklist_shift_window($1,'2027-01-04T22:00:00+03:00')", [uid(7)])).rows.length, 0);
    assert.equal(await scalar("select has_function_privilege('authenticated','_start_my_shift_checklist_legacy(jsonb,boolean)','EXECUTE') data"), false);
  } finally { await db.close(); }
});

test('handover maintenance, privileges and reminder expiry guards are wired', async () => {
  const sql = await read('supabase-sql/089_shift_handover_tasks.sql');
  assert.match(sql, /'\* \* \* \* \*'/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /from public,anon,authenticated/);
  assert.match(sql, /delete from public\.shift_handover_receipts where ends_at<=now\(\)/);
  assert.match(await read('supabase/functions/send-shift-checklist-reminders/index.ts'), /maintain_shift_handovers/);
});
