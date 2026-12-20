import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const skip=!process.env.PLAYWRIGHT_MODULE||!process.env.BUDGET_BASE_URL;
test('both export buttons are scoped, show native period dialog and download real workbooks on desktop/mobile',{skip},async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const base=process.env.BUDGET_BASE_URL,html=(await readFile(new URL('../admin.html',import.meta.url),'utf8')).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'');
  let libraryRequests=0;
  const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try{
    await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==new URL(base).origin)return route.abort();
      if(url.pathname==='/admin.html')return route.fulfill({contentType:'text/html',body:html});
      if(url.pathname==='/js/auth.js')return route.fulfill({contentType:'text/javascript',body:'export async function getSession(){return {user:{id:window.fixture.user}}}'});
      if(url.pathname.includes('exceljs-4.4.0'))libraryRequests++;
      return route.continue();
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base+'/admin.html');
    await page.evaluate(async()=>{
      document.getElementById('alvisaPageLoader')?.remove();document.querySelectorAll('.admin-schedule-actions').forEach(n=>n.classList.remove('hidden'));
      window.fixture={user:'fixture-user',revision:0,people:[{name:'Тестовый Сотрудник',position:'egais_operator',tabNumber:'TEST-001',gender:'male',dayHours:Array(31).fill(0),nightHours:Array(31).fill(0),leaveType:Array(31).fill(null),norm:168,halfNorm:88}]};
      window.fixture.people[0].dayHours[18]=2;window.fixture.people[0].nightHours[18]=2;
      window.fixture.people[0].plantScope='chateau';window.fixture.people.push({...structuredClone(window.fixture.people[0]),name:'Сотрудник Одиссея',plantScope:'odyssey'});
      const {initTimesheetExport}=await import('/js/features/timesheetExport.js');
      initTimesheetExport({userId:'fixture-user',signature:()=>String(window.fixture.revision),getContext:(scope,format)=>({year:2026,month:11,scope,department:'Отдел ЕГАИС',departmentKey:'egais',people:window.fixture.people.filter(p=>format==='salary'||p.plantScope===scope)})});
    });
    assert.equal(libraryRequests,0);
    for(const key of ['odysseyChateau3','odysseyChateau4','alternating'])assert.equal(await page.locator(`[data-schedule-tool="${key}"]`).first().isVisible(),false);
    const modal=page.locator('.timesheet-export-dialog'),root=page.locator('[data-schedule-scope="chateau"]');
    await root.locator('[data-timesheet-export="hr"]').click();await modal.waitFor();assert.equal(libraryRequests,0);
    const imageDir=join(tmpdir(),'alvisa-export-ui');await mkdir(imageDir,{recursive:true});
    for(const size of [{width:1440,height:1000},{width:390,height:844},{width:320,height:568},{width:844,height:390}]){
      await page.setViewportSize(size);const box=await modal.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=size.width&&box.y+box.height<=size.height);
      assert.equal(await modal.evaluate(n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+12));}),true);
    }
    await page.setViewportSize({width:390,height:844});await page.screenshot({path:join(imageDir,'mobile.png'),animations:'disabled'});
    await modal.getByLabel('Первая половина, 1–15').check();const hrDownload=page.waitForEvent('download');await modal.locator('[data-export-download]').click();const hr=await hrDownload;assert.equal(hr.suggestedFilename(),'Табель отдел ЕГАИС за первую половину ДЕКАБРЯ.xlsx');await hr.saveAs(join(imageDir,'hr-half.xlsx'));await modal.getByText('Файл готов.',{exact:false}).waitFor();await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
    assert.equal(libraryRequests,1);
    const other=page.locator('[data-schedule-scope="odyssey"]');await other.locator('[data-timesheet-export="salary"]').click();await modal.getByLabel('Весь месяц').check();const salaryDownload=page.waitForEvent('download');await modal.locator('[data-export-download]').click();const salary=await salaryDownload;assert.equal(salary.suggestedFilename(),'Табель отдел ЕГАИС за ДЕКАБРЬ.xlsx');await salary.saveAs(join(imageDir,'salary-month.xlsx'));await modal.getByText('Файл готов.',{exact:false}).waitFor();await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
    await import('../vendor/exceljs/exceljs-4.4.0.min.js');
    const hrBook=new globalThis.ExcelJS.Workbook(),salaryBook=new globalThis.ExcelJS.Workbook();
    await hrBook.xlsx.load(await readFile(join(imageDir,'hr-half.xlsx')));await salaryBook.xlsx.load(await readFile(join(imageDir,'salary-month.xlsx')));
    assert.equal(hrBook.getWorksheet('пример').getCell('C9').value,'Тестовый Сотрудник');assert.equal(hrBook.getWorksheet('пример').getCell('C12').value,null);
    const combined=salaryBook.getWorksheet('Табель');assert.equal(combined.getCell('B6').value,'ШАТО АЛВИСА');assert.equal(combined.getCell('B10').value,'ОДИССЕЙ');assert.equal(combined.getCell('C11').value,'Сотрудник Одиссея');
    await root.locator('[data-timesheet-export="salary"]').click();await page.evaluate(()=>window.fixture.revision++);await modal.locator('[data-export-download]').click();await modal.getByText('Табель изменился.',{exact:false}).waitFor();assert.equal(libraryRequests,1);await modal.getByRole('button',{name:'Закрыть',exact:true}).click();
    await root.locator('[data-timesheet-export="salary"]').click();await page.evaluate(()=>window.fixture.user='another-user');await modal.locator('[data-export-download]').click();await modal.getByText('Аккаунт изменился.',{exact:false}).waitFor();
    assert.deepEqual(errors,[]);
  }finally{await context.close();await browser.close();}
});
