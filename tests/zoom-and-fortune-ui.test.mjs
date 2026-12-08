import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const enabled=Boolean(process.env.PLAYWRIGHT_MODULE && process.env.BUDGET_BASE_URL);
test("department zoom fits the entire month, preserves editing and stays desktop-only",{skip:!enabled},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:"block"});
  const base=process.env.BUDGET_BASE_URL;
  const html=(await readFile(new URL("../admin.html",import.meta.url),"utf8")).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,"");
  await context.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(base).origin)return route.abort();
    if(url.pathname==="/admin.html")return route.fulfill({contentType:"text/html",body:html});
    return route.continue();
  });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const chooseZoom=async value=>{
    await page.locator("#tableZoomButton").click();
    await page.getByRole("option",{name:value==="fit"?"Весь месяц":`${value}%`,exact:true}).click();
  };
  try{
    await page.goto(base+"/admin.html");
    await page.evaluate(()=>{
      document.querySelector("#alvisaPageLoader").remove();
      document.querySelector(".admin-shell").style.paddingTop="24px";
      const head=document.querySelector("#headerRow");
      for(let i=0;i<33;i++){const cell=document.createElement("th");cell.textContent=i===0?"Сотрудник":i===32?"Итоги":String(i);head.append(cell);}
      const body=document.querySelector("#matrixBody");
      for(let j=0;j<4;j++){const row=body.insertRow();for(let i=0;i<33;i++){const cell=row.insertCell();if(i===0){cell.className="label-cell";cell.textContent="Тестовый сотрудник "+j;}else{const input=document.createElement("input");input.className="input-hour";input.value="11";cell.append(input);}}}
      document.querySelector('[data-plant-section="odyssey"]').hidden=true;
    });
    await page.addScriptTag({type:"module",url:base+"/js/features/adminTableZoom.js"});
    await page.waitForFunction(()=>document.querySelector(".admin-matrix").style.zoom==="0.8");
    await chooseZoom("fit");
    await page.waitForFunction(()=>{const el=document.querySelector("#tableScrollable");return el.scrollWidth<=el.clientWidth+3;});
    await page.locator("#matrixBody input").first().fill("7.2");
    assert.equal(await page.locator("#matrixBody input").first().inputValue(),"7.2");
    await chooseZoom("80");
    await page.locator("#tableScrollable").dispatchEvent("wheel",{deltaY:-100,ctrlKey:true});
    assert.equal(await page.locator("#tableZoom").inputValue(),"90");
    await page.locator("#tableScrollable").dispatchEvent("wheel",{deltaY:100,shiftKey:true});
    assert.equal(await page.locator("#tableZoom").inputValue(),"80");
    assert.equal(await page.evaluate(()=>localStorage.getItem("alvisa.admin.table-zoom")),"80");
    await chooseZoom("fit");
    await page.locator("#tableZoomButton").click();
    assert.equal(await page.locator("#tableZoomMenu").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(21, 25, 29)");
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-zoom-menu-1440.png"});
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#tableZoomMenu").isVisible(),false);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#tableZoom").inputValue(),"40");
    await chooseZoom("fit");
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-zoom-1440.png",fullPage:true});
    await page.setViewportSize({width:1920,height:1080});
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(()=>{const el=document.querySelector("#tableScrollable");return el.scrollWidth<=el.clientWidth+3;}),true);
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.querySelector(".admin-matrix").style.zoom==="1");
    assert.equal(await page.locator(".admin-zoom").isVisible(),false);
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});

test("fortune polyhedron renders, moves, answers and fits desktop and phone",{skip:!enabled},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:"block"});
  const base=process.env.BUDGET_BASE_URL;
  await context.route("**/*",route=>{
    const url=new URL(route.request().url());
    if(url.origin!==new URL(base).origin)return route.abort();
    if(["/js/auth.js","/js/db.js"].includes(url.pathname))return route.fulfill({contentType:"text/javascript",body:"await new Promise(()=>{});export function getSession(){} export function getMyProfile(){}"});
    return route.continue();
  });
  const page=await context.newPage();
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const pixels=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    const source=document.querySelector("#fortuneScene canvas"),copy=document.createElement("canvas");copy.width=source.width;copy.height=source.height;
    const ctx=copy.getContext("2d");ctx.drawImage(source,0,0);
    const data=ctx.getImageData(0,0,copy.width,copy.height).data;
    let count=0,sum=0,minX=copy.width,maxX=0;
    for(let i=0;i<data.length;i+=4){if(data[i+3]>100&&(data[i]+data[i+1]+data[i+2])>40){count++;sum=(sum+data[i]*(i%991)+data[i+1])%1000000007;const x=(i/4)%copy.width;minX=Math.min(minX,x);maxX=Math.max(maxX,x);}}
    resolve({count,sum,minX,maxX,width:copy.width});
  })));
  try{
    await page.goto(base+"/fortune.html",{waitUntil:"domcontentloaded"});
    await page.locator("#fortuneScene canvas").waitFor();
    await page.waitForTimeout(250);
    const first=await pixels();assert.ok(first.count>1000,JSON.stringify(first));assert.ok(first.minX>5&&first.maxX<first.width-5);
    await page.waitForTimeout(350);const second=await pixels();assert.notEqual(first.sum,second.sum);
    await page.locator("#fortuneQuestion").fill("Будет хороший день?");
    await page.locator("#fortuneAsk").click();assert.equal(await page.locator("#fortuneAsk").isDisabled(),true);
    await page.waitForFunction(()=>!document.querySelector("#fortuneAsk").disabled);
    const reply=await page.locator("#fortuneAnswer").textContent();assert.ok(reply&&reply!=="…");
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-fortune-1440.png"});
    await page.setViewportSize({width:390,height:844});await page.waitForTimeout(150);
    const mobile=await pixels();assert.ok(mobile.count>1000);assert.ok(mobile.minX>5&&mobile.maxX<mobile.width-5);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    const positions=await page.evaluate(()=>({scene:document.querySelector("#fortuneScene").getBoundingClientRect().bottom,form:document.querySelector("#fortuneForm").getBoundingClientRect().top}));assert.ok(positions.form>=positions.scene);
    await page.screenshot({path:"C:/Users/Hanskoy/AppData/Local/Temp/alvisa-fortune-390.png",fullPage:true});
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.locator("#fortuneAsk").click();await page.waitForFunction(()=>!document.querySelector("#fortuneAsk").disabled);
    assert.ok(["Да","Нет","Скорее да","Скорее нет","Возможно","Точно нет!","Точно да!","Спроси еще раз","Увольняйся"].includes(await page.locator("#fortuneAnswer").textContent()));
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
