import {buildTimesheetExport,timesheetFilename} from './timesheetExportModel.js';
import {getSession} from '../auth.js';

let library;
export function loadExcelLibrary(){
  if(window.ExcelJS)return Promise.resolve(window.ExcelJS);
  if(!library)library=new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=new URL('../../vendor/exceljs/exceljs-4.4.0.min.js',import.meta.url).href;
    const fail=()=>{clearTimeout(timer);script.remove();library=null;reject(new Error('Не удалось загрузить модуль Excel. Проверьте соединение и повторите.'));};
    const timer=setTimeout(fail,15000);script.onerror=fail;
    script.onload=()=>{clearTimeout(timer);if(window.ExcelJS)resolve(window.ExcelJS);else fail();};document.head.append(script);
  });
  return library;
}
function download(bytes,name){
  const blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function exportTimesheet(context,period,format,isAllowed=()=>true){
  const model=buildTimesheetExport(context,period);
  const [ExcelJS,builders]=await Promise.all([loadExcelLibrary(),import('./timesheetWorkbook.js')]);
  let workbook;
  if(format==='hr'){
    const response=await fetch(new URL('../../vendor/templates/hr-timesheet-v1.xlsx',import.meta.url));
    if(!response.ok)throw new Error('Не удалось загрузить кадровый бланк. Повторите выгрузку.');
    workbook=await builders.createHrWorkbook(ExcelJS,model,await response.arrayBuffer());
  }else if(format==='salary')workbook=builders.createSalaryWorkbook(ExcelJS,model);
  else throw new Error('Неизвестный формат выгрузки.');
  if(!(await isAllowed()))throw new Error('Табель или аккаунт изменился. Откройте выгрузку заново.');
  const bytes=await workbook.xlsx.writeBuffer();
  if(!(await isAllowed()))throw new Error('Табель или аккаунт изменился. Откройте выгрузку заново.');
  download(bytes,timesheetFilename(model));
  return model;
}

export function initTimesheetExport({getContext,signature,userId,isCurrentUser=()=>true}){
  const dialog=document.createElement('dialog');dialog.className='timesheet-snapshot-dialog timesheet-export-dialog';dialog.setAttribute('aria-labelledby','timesheetExportTitle');
  dialog.innerHTML=`<div class="schedule-tools-head"><h2 id="timesheetExportTitle">Выгрузка табеля</h2><button type="button" class="schedule-tools-button" data-close aria-label="Закрыть">×</button></div>
    <div class="schedule-tools-body"><p data-export-caption></p><fieldset><legend>Период</legend>
    <label><input type="radio" name="exportPeriod" value="month" checked> Весь месяц</label>
    <label><input type="radio" name="exportPeriod" value="half"> Первая половина, 1–15</label></fieldset>
    <label data-export-combine-row hidden><input type="checkbox" data-export-combine> Объединить 2 подразделения</label>
    <p data-export-warning hidden></p><p data-export-status role="status" aria-live="polite"></p>
    <button type="button" class="schedule-tools-button schedule-tools-button-primary" data-export-download>Скачать Excel</button></div>`;
  document.body.append(dialog);const find=s=>dialog.querySelector(s);
  let active=null,busy=false;
  const status=text=>{find('[data-export-status]').textContent=text;};
  const contextForExport=()=>active?.format==='hr'&&find('[data-export-combine]').checked?active.combinedContext:active.context;
  function preview(){
    const context=contextForExport(),model=buildTimesheetExport(context);
    const scope=context.scope;
    find('[data-export-caption]').textContent=`${context.department} · ${active.format==='salary'||scope==='all'?'Все филиалы':scope==='odyssey'?'Одиссей':'Шато'} · ${model.caption} · Сотрудников: ${model.people.length}`;
    const warning=find('[data-export-warning]');warning.hidden=active.format!=='hr'||!model.missingTabNumbers;warning.textContent=`Не указан табельный номер у ${model.missingTabNumbers} сотрудников. В файле эти ячейки останутся пустыми.`;
  }
  find('[data-export-combine]').addEventListener('change',()=>{
    if(!active||busy)return;
    try{preview();status('');}catch(error){status(error.message);}
  });
  find('[data-close]').addEventListener('click',()=>{if(!busy)dialog.close();});
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  find('[data-export-download]').addEventListener('click',async()=>{
    if(busy||!active)return;
    const context=contextForExport(),fresh=getContext(context.scope,active.format);
    if(!isCurrentUser()||!fresh||signature()!==active.signature||fresh.year!==active.year||fresh.month!==active.month){status('Табель изменился. Закройте окно и откройте выгрузку заново.');return;}
    const buttons=dialog.querySelectorAll('button,input');busy=true;buttons.forEach(b=>b.disabled=true);status('Готовлю файл…');
    try{
      const period=find('input[name=exportPeriod]:checked').value,model=buildTimesheetExport(context,period);
      const allowed=async()=>isCurrentUser()&&signature()===active.signature&&(!userId||(await getSession())?.user?.id===userId);
      if(!(await allowed()))throw new Error('Аккаунт изменился. Обновите страницу.');
      await exportTimesheet(context,period,active.format,allowed);
      status(`Файл готов. Сотрудников: ${model.people.length}. Период: 1–${model.end}.`);
    }catch(error){status(error?.message||'Не удалось сформировать Excel. Табель не изменён.');}
    finally{busy=false;buttons.forEach(b=>b.disabled=false);}
  });
  document.querySelectorAll('[data-timesheet-export]').forEach(button=>button.addEventListener('click',()=>{
    if(busy)return;
    const scope=button.closest('[data-schedule-scope]')?.dataset.scheduleScope||'chateau',context=getContext(scope,button.dataset.timesheetExport);
    if(!context||!isCurrentUser())return;
    try{
      buildTimesheetExport(context);active={format:button.dataset.timesheetExport,scope,year:context.year,month:context.month,signature:signature(),context:structuredClone(context)};
      if(active.format==='hr'){
        const combined=getContext('all','hr');
        if(!combined||combined.year!==active.year||combined.month!==active.month)throw new Error('Не удалось получить табели обоих подразделений. Обновите месяц.');
        active.combinedContext=structuredClone(combined);
      }
      find('[data-export-combine]').checked=false;
      find('[data-export-combine-row]').hidden=active.format!=='hr';
      find('#timesheetExportTitle').textContent=active.format==='hr'?'Кадровый бланк':'Табель ALVISA SALARY';
      preview();
      status('');dialog.showModal();
    }catch(error){active=null;status(error.message);dialog.showModal();}
  }));
}
