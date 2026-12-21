import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
test('invite preview is anonymous, read-only, narrow and distinguishes inactive links',{skip:!process.env.PGLITE_MODULE},async()=>{
  const {PGlite}=await import(process.env.PGLITE_MODULE),db=new PGlite();
  const sql=await readFile(new URL('../supabase-sql/096_department_invite_preview.sql',import.meta.url),'utf8');
  try{
    await db.exec(`create role anon;create role authenticated;create table public.departments(key text primary key,name text);
      create table public.department_invites(token text,department_key text,expires_at timestamptz,revoked_at timestamptz,max_uses int,used_count int);
      alter table public.department_invites enable row level security;
      insert into public.departments values('warehouse','Склад готовой продукции');
      insert into public.department_invites values(repeat('a',48),'warehouse',now()+interval '1 day',null,2,0),
      (repeat('b',48),'warehouse',now()-interval '1 second',null,2,0),
      (repeat('c',48),'warehouse',null,now(),2,0),(repeat('d',48),'warehouse',null,null,1,1);`);
    await db.exec(sql);await db.exec(sql);await db.exec('set role anon');
    const preview=async token=>(await db.query('select * from public.preview_department_invite($1)',[token])).rows[0];
    assert.deepEqual(await preview('a'.repeat(48)),{status:'active',department_name:'Склад готовой продукции'});
    for(const [letter,status] of [['b','expired'],['c','revoked'],['d','used_up'],['z','not_found']])assert.deepEqual(await preview(letter.repeat(48)),{status,department_name:null});
    for(const token of [null,'','short','x'.repeat(121),"'; DROP TABLE public.departments; --".repeat(2)])assert.equal((await preview(token)).status,'not_found');
    await assert.rejects(db.exec('select * from public.department_invites'),/permission denied/);
    await assert.rejects(db.exec("update public.department_invites set used_count=0"),/permission denied/);
    await db.exec('reset role');assert.equal((await db.query("select used_count from public.department_invites where token=repeat('a',48)")).rows[0].used_count,0);
    const p=(await db.query("select prosecdef,proconfig from pg_proc where oid='public.preview_department_invite(text)'::regprocedure")).rows[0];
    assert.equal(p.prosecdef,true);assert.ok(p.proconfig.includes('search_path=pg_catalog, public'));
  }finally{await db.close();}
});
