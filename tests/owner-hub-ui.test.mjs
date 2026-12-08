import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const enabled=Boolean(process.env.PLAYWRIGHT_MODULE && process.env.BUDGET_BASE_URL);
test("owner hub has large actions, safe searchable departments and an accessible top-layer dialog",{skip:!enabled},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const base=process.env.BUDGET_BASE_URL;
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:"block"});
  const dbSource=await readFile(new URL("../js/db.js",import.meta.url),"utf8");
  const names=[...dbSource.matchAll(/export\s+(?:async\s+)?function\s+(\w+)/g)].map(match=>match[1]);
  const db=names.map(name=>`export async function ${name}(...args){
    if('${name}'==='getMyProfile')return {user_id:'hub-test',role:window.fixture.role,display_name:'Тестовый владелец',position:'egais_operator',gender:'male',branch:'chateau_alvisa',employment_date:'2023-01-01',oklad:60000};
    if('${name}'==='listAllDepartments'){window.fixture.departmentReads++;if(window.fixture.failDepartments)throw new Error('Test connection failure');return window.fixture.departments;}
    if('${name}'==='ownerListDepartmentMembers'||'${name}'==='ownerListAvailableProfiles'||'${name}'==='ownerListDepartmentEditors'){window.fixture.managementReads.push(args[0]);return [];}
    if('${name}'==='ownerBroadcastProductUpdate'||'${name}'==='sendPushNotifications'){window.fixture.writes++;throw new Error('No writes in this test');}
    return null;}`).join("\n");
  await context.addInitScript(()=>{
    window.fixture={role:new URLSearchParams(location.search).get("role")||"owner",failDepartments:new URLSearchParams(location.search).has("fail"),departmentReads:0,managementReads:[],writes:0,
      departments:[{key:"egais",name:"Отдел ЕГАИС"},{key:"warehouse",name:"Склад готовой продукции"},{key:"lab",name:"Лаборатория контроля качества продукции и производственных процессов"},
        {key:"escaped&key",name:'<img src=x onerror="window.__xss=true">'},...Array.from({length:15},(_,i)=>({key:"department-"+i,name:"Производственный отдел "+(i+1)}))]};
  });
  await context.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(base).origin)return route.abort();
    if(url.pathname==="/js/db.js")return route.fulfill({contentType:"text/javascript",body:db});
    if(url.pathname==="/js/auth.js")return route.fulfill({contentType:"text/javascript",body:"export async function requireSession(){return {user:{id:'hub-test'}};}export const getSession=requireSession;"});
    if(url.pathname==="/js/presence.js")return route.fulfill({contentType:"text/javascript",body:"export function startPresenceHeartbeat(){}"});
    if(url.pathname==="/admin.html")return route.fulfill({contentType:"text/html",body:"<!doctype html><title>Test timesheet destination</title>"});
    return route.continue();
  });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  try{
    await page.goto(base+"/owner.html",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>document.querySelector("#statusPill").textContent==="Готово");
    await page.waitForFunction(()=>!document.querySelector("#alvisaPageLoader"));
    assert.equal(await page.locator(".owner-action").count(),7);
    assert.equal(await page.locator("#departmentsDialog").isVisible(),false);
    assert.equal(await page.locator(".owner-action-title").filter({hasText:"Пользователи"}).isVisible(),true);
    const sizes=await page.locator(".owner-action").evaluateAll(items=>items.map(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,overflow:el.scrollWidth>el.clientWidth+1})));
    assert.ok(sizes.every(size=>size.width>250&&size.height>=190&&!size.overflow));
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-owner-hub-1440.png",fullPage:true});
    const launch=page.getByRole("button",{name:/Табели отделов/});
    await launch.click();
    await page.locator("#departmentsDialog").waitFor({state:"visible"});
    assert.equal(await page.locator("#departmentsDialog select").count(),0);
    assert.equal(await page.locator("#departmentsDialog img").count(),0);
    assert.equal(await page.evaluate(()=>window.__xss),undefined);
    assert.equal(await page.locator("#departmentSearch").evaluate(el=>document.activeElement===el),true);
    const literal=page.locator(".owner-department-choice a").filter({hasText:"<img"});
    assert.equal(await literal.getAttribute("href"),"admin.html?department=escaped%26key");
    await page.locator("#departmentSearch").fill("склад");
    assert.equal(await page.locator(".owner-department-choice:visible").count(),1);
    assert.equal(await page.getByRole("link",{name:"Открыть табель: Склад готовой продукции"}).getAttribute("href"),"admin.html?department=warehouse");
    await page.locator("#departmentSearch").fill("такого отдела нет");
    assert.match(await page.locator("#departmentPickerStatus").textContent(),/не найден/);
    await page.locator("#departmentSearch").fill("");
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-owner-picker-1440.png"});
    await page.keyboard.press("Escape");
    await page.locator("#departmentsDialog").waitFor({state:"hidden"});
    assert.equal(await launch.evaluate(el=>document.activeElement===el),true);
    assert.notEqual(await page.evaluate(()=>document.body.style.overflow),"hidden");
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-owner-hub-390.png",fullPage:true});
    await launch.click();
    const geometry=await page.locator("#departmentsDialog").evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};});
    assert.ok(geometry.left>=8&&geometry.right<=geometry.width-8&&geometry.top>=8&&geometry.bottom<=geometry.height-8,JSON.stringify(geometry));
    const close=page.getByRole("button",{name:"Закрыть выбор отдела"});
    assert.equal(await close.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}),true);
    assert.equal(await page.locator(".owner-department-choices").evaluate(el=>el.scrollHeight>el.clientHeight),true);
    await page.locator("#departmentSearch").fill("склад");
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-owner-picker-390.png"});
    await page.getByRole("button",{name:"Управлять составом: Склад готовой продукции",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector("#departmentManagerTitle").textContent.includes("Склад готовой продукции"));
    assert.equal(await page.locator("#departmentsDialog").isVisible(),false);
    assert.deepEqual(await page.evaluate(()=>window.fixture.managementReads),["warehouse","warehouse","warehouse"]);
    await launch.click();await page.locator("#departmentSearch").fill("склад");
    await page.getByRole("link",{name:"Открыть табель: Склад готовой продукции"}).click();
    await page.waitForURL(/admin\.html\?department=warehouse/);
    await page.goto(base+"/owner.html?fail=1",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>document.querySelector("#statusPill").textContent.includes("Ошибка"));
    await page.waitForFunction(()=>!document.querySelector("#alvisaPageLoader"));
    await launch.click();
    await page.getByRole("button",{name:"Повторить загрузку"}).waitFor();
    await page.evaluate(()=>window.fixture.failDepartments=false);
    await page.getByRole("button",{name:"Повторить загрузку"}).click();
    await page.waitForFunction(()=>document.querySelectorAll(".owner-department-choice").length===19);
    assert.equal(await page.locator("#retryDepartmentsBtn").isVisible(),false);
    await page.goto(base+"/owner.html?role=user",{waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>document.querySelector("#statusPill").textContent==="Доступ запрещён");
    assert.equal(await page.locator("#ownerActions").isVisible(),false);
    assert.equal(await page.evaluate(()=>window.fixture.departmentReads),0);
    assert.equal(await page.evaluate(()=>window.fixture.writes),0);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
