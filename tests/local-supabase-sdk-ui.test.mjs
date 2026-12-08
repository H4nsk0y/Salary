import test from "node:test";
import assert from "node:assert/strict";
import {SUPABASE_URL,SUPABASE_ANON_KEY} from "../js/config.js";

test("real auth and database modules restore the existing session with every external CDN blocked",{
  skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL,
},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const context=await browser.newContext({serviceWorkers:"block"});
  const base=process.env.BUDGET_BASE_URL;
  const user={id:"00000000-0000-0000-0000-000000000001",aud:"authenticated",role:"authenticated",email:"sdk-test@example.test",user_metadata:{},app_metadata:{provider:"email",providers:["email"]},created_at:"2026-01-01T00:00:00Z"};
  const exp=Math.floor(Date.now()/1000)+3600;
  const token=Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url")+"."+Buffer.from(JSON.stringify({sub:user.id,role:"authenticated",exp})).toString("base64url")+".fixture-signature";
  const session={access_token:token,refresh_token:"fixture-refresh-token",expires_at:exp,expires_in:3600,token_type:"bearer",user};
  const calls=[];
  const external=[];
  await context.addInitScript(session=>{
    localStorage.setItem("sb-lwxrorxqikwlrbaxoygv-auth-token",JSON.stringify(session));
  },session);
  await context.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===new URL(SUPABASE_URL).origin){
      calls.push({path:url.pathname,authorization:request.headers().authorization,apikey:request.headers().apikey});
      let data=[];
      if(url.pathname==="/rest/v1/rpc/get_my_app_context")data={profile:{user_id:user.id,role:"owner",display_name:"Тестовый владелец",position:"egais_operator",weekly_hours:40,oklad:60000},membership_department_key:"egais",editor_department_key:"egais",managed_department:{key:"egais",name:"ЕГАИС"}};
      if(url.pathname==="/auth/v1/user")data=user;
      if(url.pathname==="/auth/v1/token")data=session;
      if(url.pathname==="/rest/v1/rpc/owner_update_user_profile_v2")return route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({code:"42501",message:"ACCESS_DENIED"})});
      return route.fulfill({contentType:"application/json",body:JSON.stringify(data)});
    }
    if(url.origin!==new URL(base).origin){external.push(url.origin);return route.abort();}
    if(url.pathname==="/sdk-fixture.html")return route.fulfill({contentType:"text/html",body:'<!doctype html><html data-page-loading="local"><body>SDK fixture</body></html>'});
    return route.continue();
  });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  try{
    await page.goto(base+"/sdk-fixture.html");
    const result=await page.evaluate(async()=>{
      const {getSession}=await import("/js/auth.js");
      const session=await getSession();
      const {getMyProfile}=await import("/js/db.js");
      const profile=await getMyProfile();
      const {supabase}=await import("/js/supabaseClient.js");
      const denied=await supabase.rpc("owner_update_user_profile_v2",{});
      return {id:session?.user?.id,profileId:profile?.user_id,weeklyHours:profile?.weekly_hours,deniedCode:denied.error?.code};
    });
    assert.equal(result.id,user.id);assert.equal(result.profileId,user.id);assert.equal(result.weeklyHours,40);
    assert.equal(result.deniedCode,"42501");
    assert.ok(calls.some(call=>call.path==="/rest/v1/rpc/get_my_app_context"));
    for(const call of calls){assert.equal(call.authorization,`Bearer ${token}`);assert.equal(call.apikey,SUPABASE_ANON_KEY);}
    assert.deepEqual(external,[]);
    await page.reload();
    assert.equal(await page.evaluate(async()=>{const {getSession}=await import("/js/auth.js");return (await getSession())?.user?.id;}),user.id);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});

test("the service worker precaches the pinned SDK and imports it with the network offline",{
  skip:!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL,
},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const context=await browser.newContext();
  try{
    const page=await context.newPage();
    await page.goto(process.env.BUDGET_BASE_URL+"/offline.html");
    await page.evaluate(async()=>{
      await navigator.serviceWorker.register("./service-worker.js");
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    assert.equal(await page.evaluate(async()=>!!await caches.match(new URL("./vendor/supabase/supabase-js-2.120.0.min.js",location.href).href)),true);
    await context.setOffline(true);
    assert.equal(await page.evaluate(async()=>typeof (await import("./vendor/supabase/supabase-js-2.120.0.min.js")).createClient),"function");
  }finally{await context.close();await browser.close();}
});
