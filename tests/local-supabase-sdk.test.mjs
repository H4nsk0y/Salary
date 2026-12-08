import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {createClient} from "../vendor/supabase/supabase-js-2.120.0.min.js";

const read=file=>readFile(new URL(`../${file}`,import.meta.url),"utf8");
test("Supabase is pinned, self-contained, licensed and included in offline assets",async()=>{
  const manifest=JSON.parse(await read("vendor/supabase/manifest.json"));
  const bundle=await readFile(new URL(`../vendor/supabase/${manifest.file}`,import.meta.url));
  assert.equal(manifest.version,"2.120.0");
  assert.equal(createHash("sha256").update(bundle).digest("hex"),manifest.sha256);
  assert.ok(bundle.length<300000);
  assert.ok(manifest.packages.every(pkg=>pkg.name&&pkg.version&&pkg.license));
  assert.match(await read("vendor/supabase/LICENSES.txt"),/Permission is hereby granted/);
  const client=await read("js/supabaseClient.js");
  assert.match(client,/from "\.\.\/vendor\/supabase\/supabase-js-2\.120\.0\.min\.js"/);
  assert.doesNotMatch(client,/https:\/\/cdn\./);
  assert.match(client,/persistSession: true, autoRefreshToken: true, detectSessionInUrl: true/);
  assert.match(await read("service-worker.js"),/vendor\/supabase\/supabase-js-2\.120\.0\.min\.js/);
  assert.equal(JSON.parse(await read("package.json")).dependencies["@supabase/supabase-js"],manifest.version);
});

test("local SDK preserves RPC, filtered reads and the current session storage key",async()=>{
  const calls=[];
  const client=createClient("https://lwxrorxqikwlrbaxoygv.supabase.co","test-anon",{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:async(url,init)=>{
      calls.push({url:String(url),headers:new Headers(init.headers),method:init.method,body:init.body});
      return new Response(JSON.stringify(String(url).includes("/rpc/")?{ok:true}:[{user_id:"test-user"}]),{headers:{"Content-Type":"application/json"}});
    }},
  });
  assert.equal(client.auth.storageKey,"sb-lwxrorxqikwlrbaxoygv-auth-token");
  const rpc=await client.rpc("get_my_app_context");assert.equal(rpc.error,null);assert.deepEqual(rpc.data,{ok:true});
  const rows=await client.from("profiles").select("user_id").eq("user_id","test-user");
  assert.equal(rows.error,null);assert.deepEqual(rows.data,[{user_id:"test-user"}]);
  assert.match(calls[0].url,/\/rest\/v1\/rpc\/get_my_app_context$/);
  assert.equal(calls[0].headers.get("apikey"),"test-anon");
  assert.match(calls[1].url,/user_id=eq\.test-user/);
  await client.removeAllChannels();
  await client.auth.stopAutoRefresh();
});
