import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const skip = !process.env.PGLITE_MODULE;
const alice = '00000000-0000-0000-0000-000000000001';
const bob = '00000000-0000-0000-0000-000000000002';

test('isolated Postgres consent lifecycle, anonymous denial, cross-user RLS and immutable versions', {skip}, async () => {
  const { PGlite } = await import(process.env.PGLITE_MODULE);
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
      insert into auth.users(id) values ('${alice}'),('${bob}');`);
    await db.exec(await readFile(new URL('../supabase-sql/102_privacy_consent_preparation.sql',import.meta.url),'utf8'));
    const as = async (role,user='') => { await db.exec(`reset role; set role ${role}; select set_config('request.jwt.claim.sub','${user}',false);`); };
    const scalar = async sql => (await db.query(sql)).rows[0];
    await db.exec(`insert into public.privacy_documents(version,purpose,policy_text,consent_text) values('v1','ordinary_account_data',repeat('Synthetic policy. ',20),repeat('Synthetic consent. ',20));`);
    await as('anon');
    await assert.rejects(db.exec("select public.record_privacy_consent('v1')"),/permission denied/i);
    await assert.rejects(db.exec('select * from public.privacy_requests'),/permission denied/i);
    await as('authenticated',alice);
    await assert.rejects(db.exec("select public.record_privacy_consent('v1')"),/INACTIVE/);
    await as('postgres');
    await db.exec("update public.privacy_documents set active=true where version='v1'");
    await assert.rejects(db.exec("update public.privacy_documents set consent_text=repeat('changed',30) where version='v1'"),/IMMUTABLE/);
    await as('authenticated',alice);
    await db.exec("select public.record_privacy_consent('v1'); select public.record_privacy_consent('v1');");
    assert.equal((await scalar('select count(*)::int as n from public.privacy_consent_events')).n,1);
    assert.equal((await scalar("select public.my_privacy_consent('v1') as state")).state.accepted,true);
    await assert.rejects(db.exec(`insert into public.privacy_consent_events(user_id,version,decision,source) values('${bob}','v1','accepted','account')`),/permission denied/i);
    await assert.rejects(db.exec("select public.submit_privacy_request('invalid','')"),/INVALID_PRIVACY_REQUEST/);
    await assert.rejects(db.query("select public.submit_privacy_request('correction',$1)",['x'.repeat(2001)]),/INVALID_PRIVACY_REQUEST/);
    await db.exec("select public.submit_privacy_request('withdrawal','Synthetic request'); select public.submit_privacy_request('withdrawal','Synthetic request');");
    assert.equal((await scalar("select public.my_privacy_consent('v1') as state")).state.accepted,false);
    assert.equal((await scalar('select count(*)::int as n from public.privacy_requests')).n,1);
    await as('authenticated',bob);
    assert.equal((await scalar('select count(*)::int as n from public.privacy_consent_events')).n,0);
    assert.equal((await scalar('select count(*)::int as n from public.privacy_requests')).n,0);
    await as('postgres');
    await assert.rejects(db.exec("insert into auth.users(id) values('00000000-0000-0000-0000-000000000003')"),/PRIVACY_CONSENT_REQUIRED/);
    await db.exec(`insert into auth.users(id,raw_user_meta_data) values('00000000-0000-0000-0000-000000000003','{"pd_consent_given":true,"pd_consent_version":"v1"}');`);
    assert.equal((await scalar("select count(*)::int as n from public.privacy_consent_events where source='registration'")).n,1);
    assert.equal((await scalar('select count(*)::int as n from auth.users')).n,3);
  } finally { await db.close(); }
});
