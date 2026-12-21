import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildTimesheetExport,exportDay,timesheetFilename} from '../js/features/timesheetExportModel.js';
import {createHrWorkbook,createSalaryWorkbook} from '../js/features/timesheetWorkbook.js';
await import('../vendor/exceljs/exceljs-4.4.0.min.js');
const ExcelJS=globalThis.ExcelJS;
test('download filenames use period-specific Russian month cases and safe department names',()=>{
  assert.equal(timesheetFilename({department:'Отдел ЕГАИС',month:11,period:'half'}),'Табель отдел ЕГАИС за первую половину ДЕКАБРЯ.xlsx');
  assert.equal(timesheetFilename({department:'Отдел ЕГАИС',month:11,period:'month'}),'Табель отдел ЕГАИС за ДЕКАБРЬ.xlsx');
  const months=['ЯНВАРЬ','ФЕВРАЛЬ','МАРТ','АПРЕЛЬ','МАЙ','ИЮНЬ','ИЮЛЬ','АВГУСТ','СЕНТЯБРЬ','ОКТЯБРЬ','НОЯБРЬ','ДЕКАБРЬ'];
  months.forEach((month,i)=>assert.equal(timesheetFilename({department:'Цех розлива',month:i,period:'month'}),`Табель Цех розлива за ${month}.xlsx`));
  assert.doesNotMatch(timesheetFilename({department:'Отдел / склад: <ГП>\\?*\u0001',month:0}),/[<>:"/\\|?*\u0000-\u001f]/);
});
export function fixture(year=2026,month=11,scope='chateau'){
  const length=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return {year,month,scope,department:'Отдел ЕГАИС',departmentKey:'egais',people:[{name:'Тестовый Сотрудник',position:'egais_operator',tabNumber:'TEST-001',gender:'male',dayHours:Array(length).fill(0),nightHours:Array(length).fill(0),leaveType:Array(length).fill(null),norm:168,halfNorm:88}]};
}
test('HR uses total calendar-date hours with nights as a subset, never a second addition',()=>{
  assert.deepEqual(exportDay(11,0,null),{code:'Я',hours:11,night:null});
  assert.deepEqual([exportDay(2,2,null),exportDay(4,7,null),exportDay(2,5,null)],
    [{code:'Н',hours:4,night:2},{code:'Н',hours:11,night:7},{code:'Н',hours:7,night:5}]);
  assert.deepEqual(exportDay(11,0,'vacation'),{code:'ОТ',hours:null,night:null});
  assert.equal(exportDay(0,0,'vac_unpaid').code,'ДО');assert.equal(exportDay(0,0,'not_employed').code,'Х');
  assert.throws(()=>exportDay(20,7,null));assert.throws(()=>exportDay('bad',0,null));assert.throws(()=>exportDay(0,0,'unknown'));
});

test('combined HR keeps five existing employees and a new Odyssey employee in distinct blocks with correct formulas',async()=>{
  const template=await readFile(new URL('../vendor/templates/hr-timesheet-v1.xlsx',import.meta.url));
  for(const [year,month] of [[2024,1],[2026,3],[2026,11]])for(const period of ['month','half']){
    const context=fixture(year,month,'all'),original=context.people[0];
    context.people=[{...structuredClone(original),name:'Новый сотрудник Одиссея',plantScope:'odyssey',branch:'contract_odyssey'},
      ...Array.from({length:5},(_,i)=>({...structuredClone(original),name:`Сотрудник Шато ${i+1}`,plantScope:'chateau'})),
      {...structuredClone(original),name:'Уволен до месяца',dismissedBeforeMonth:true,plantScope:'odyssey'}];
    context.people[0].dayHours[20]=11;context.people[0].leaveType[23]='sick';
    context.people[1].dayHours[1]=4;context.people[1].nightHours[1]=7;
    const before=structuredClone(context),model=buildTimesheetExport(context,period),book=await createHrWorkbook(ExcelJS,model,template);
    const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(await book.xlsx.writeBuffer());const sheet=reopened.getWorksheet('пример');
    assert.equal(model.people.length,6);assert.deepEqual(context,before);
    assert.equal(sheet.getCell('B9').value,'ШАТО АЛВИСА');assert.equal(sheet.getCell('B25').value,'ОДИССЕЙ');
    for(let i=0;i<5;i++){assert.equal(sheet.getCell(10+i*3,3).value,`Сотрудник Шато ${i+1}`);assert.equal(sheet.getCell(10+i*3,2).value,i+1);}
    assert.equal(sheet.getCell('C26').value,'Новый сотрудник Одиссея');assert.equal(sheet.getCell('B26').value,6);
    assert.equal(sheet.getCell('AC27').value,period==='month'?11:null);
    assert.equal(sheet.getCell('AF26').value,period==='month'?'Б':null);
    const shift=model.daysInMonth===31?1:0;
    assert.equal(sheet.getCell(26,40+shift).formula,'SUM(I27:W27)');
    assert.equal(sheet.getCell(26,48+shift).formula,period==='month'?`SUM(I27:${model.daysInMonth===31?'AM':model.daysInMonth===30?'AL':'AK'}27)`:undefined);
    assert.equal(sheet.getCell('C28').border.bottom.style,'thin');assert.match(sheet.pageSetup.printArea,/28$/);
    assert.equal(sheet.getCell('H5').value,null);
  }
});
test('half-month cuts a night at midnight on the 15th and excludes all later hours and codes',()=>{
  const context=fixture(),p=context.people[0];p.dayHours[14]=2;p.nightHours[14]=2;p.dayHours[15]=2;p.nightHours[15]=5;p.leaveType[18]='sick';
  const half=buildTimesheetExport(context,'half');assert.equal(half.people[0].total.hours,4);assert.equal(half.people[0].total.night,2);assert.equal(half.people[0].days[15].hours,null);assert.equal(half.people[0].days[18].code,'');
  assert.equal(buildTimesheetExport(context).people[0].total.hours,11);
});
test('export input is a private allowlist and invalid periods or incomplete tables cannot produce a file',()=>{
  const c=fixture();c.people[0].paySummary={actual:{net:999999}};c.people[0].userId='private-id';
  const text=JSON.stringify(buildTimesheetExport(c));assert.doesNotMatch(text,/999999|private-id|paySummary/);
  assert.throws(()=>buildTimesheetExport(c,'bad'));c.people[0].dayHours=[];assert.throws(()=>buildTimesheetExport(c));
});
test('clean shipped HR template has no employee roster, sample people, external references or error formulas',async()=>{
  const book=new ExcelJS.Workbook();await book.xlsx.load(await readFile(new URL('../vendor/templates/hr-timesheet-v1.xlsx',import.meta.url)));
  assert.equal(book.worksheets.length,6);
  book.getWorksheet('Лист1').eachRow(row=>row.eachCell(cell=>assert.ok(cell.value===null)));
  for(let r=9;r<=23;r++)for(let c=2;c<=57;c++)assert.equal(book.getWorksheet('пример').getCell(r,c).value,null);
  for(const sheet of book.worksheets)sheet.eachRow(row=>row.eachCell(cell=>{if(cell.formula)assert.doesNotMatch(cell.formula,/#REF!|\[\d+\]/);assert.ok(!cell.value?.error);}));
});
test('both workbooks survive reopening for leap February, 30 and 31 days; preserve hours, cutoffs and formulas',async()=>{
  const seed=await readFile(new URL('../vendor/templates/hr-timesheet-v1.xlsx',import.meta.url));
  for(const [year,month] of [[2024,1],[2026,3],[2026,11]])for(const period of ['month','half']){
    const c=fixture(year,month),p=c.people[0];p.dayHours[0]=11;p.dayHours[14]=2;p.nightHours[14]=2;p.dayHours[15]=2;p.nightHours[15]=5;
    p.dayHours[p.dayHours.length-1]=11;c.people.push({...structuredClone(p),name:'Второй Сотрудник',tabNumber:'TEST-002'});
    const model=buildTimesheetExport(c,period);
    for(const format of ['hr','salary']){
      const book=format==='hr'?await createHrWorkbook(ExcelJS,model,seed):createSalaryWorkbook(ExcelJS,model);
      const bytes=await book.xlsx.writeBuffer(),reopened=new ExcelJS.Workbook();await reopened.xlsx.load(bytes);
      const sheet=reopened.getWorksheet(format==='hr'?'пример':'Табель'),row=format==='hr'?9:7,first=format==='hr'?9:7;
      assert.equal(sheet.getCell(row,first).value,'Я');assert.equal(sheet.getCell(row+1,first).value,11);
      assert.equal(sheet.getCell(row,first+14).value,'Н');assert.equal(sheet.getCell(row+1,first+14).value,4);assert.equal(sheet.getCell(row+2,first+14).value,2);
      assert.equal(sheet.getCell(row+1,first+15).value,period==='half'?null:7);
      const shift=model.daysInMonth===31?1:0,total=format==='hr'?40+shift:model.daysInMonth+7;
      assert.equal(sheet.getCell(row,total).result,model.people[0].half.hours);
      if(format==='salary'){
        assert.equal(sheet.pageSetup.scale,85);assert.equal(sheet.pageSetup.fitToPage,false);
        assert.equal(sheet.pageSetup.printTitlesColumn,'B:C');
        const bottomRow=6+model.people.length*3;
        for(const r of [4,5,7,8,bottomRow]){
          assert.equal(sheet.getCell(r,total+5).border.right.style,'thick');
          assert.equal(sheet.getCell(r,total+6).border.left.style,'thick');
        }
        assert.equal(sheet.properties.defaultRowHeight,0);
        assert.ok(sheet.getRow(bottomRow).height>0);assert.equal(sheet.getRow(bottomRow+1).height,undefined);
        assert.equal(sheet.getColumn(model.daysInMonth+19).hidden,false);
        assert.equal(sheet.getColumn(model.daysInMonth+20).hidden,true);assert.equal(sheet.getColumn(16384).hidden,true);
        for(let c=2;c<=model.daysInMonth+19;c++)assert.equal(sheet.getCell(bottomRow,c).border.bottom.style,'medium');
        const person=model.people[0];
        for(const [start,stats,expectedNorm] of [[total,person.half,person.halfNorm],[total+6,person.total,person.norm]]){
          for(let c=start;c<start+6;c++)assert.equal(sheet.getCell(row,c).alignment.horizontal,'center');
          if(start===total+6&&period==='half'){
            for(let c=start;c<start+6;c++)assert.equal(sheet.getCell(row,c).value,null);
          }else{
            assert.equal(sheet.getCell(row,start).result,stats.hours);
            assert.equal(sheet.getCell(row,start+1).result,stats.hours-stats.night);
            assert.equal(sheet.getCell(row,start+2).result,stats.night);
            assert.equal(sheet.getCell(row,start+3).result,stats.days);
            assert.equal(sheet.getCell(row,start+4).value,expectedNorm);
            assert.equal(sheet.getCell(row,start+5).result,Math.round((stats.hours-expectedNorm)*100)/100);
            assert.match(sheet.getCell(row,start+5).formula,/^[A-Z]+7-[A-Z]+7$/);
            assert.match(sheet.getCell(row,start).formula,/^SUM\(/);
            assert.match(sheet.getCell(row,start+1).formula,/^[A-Z]+7-[A-Z]+7$/);
            assert.match(sheet.getCell(row,start+2).formula,/^SUM\(/);
            assert.match(sheet.getCell(row,start+3).formula,/^COUNTIF\(/);
          }
        }
        assert.equal(sheet.getCell(4,total).value,'За 1–15 число');assert.equal(sheet.getCell(4,total+6).value,'За весь месяц');
        assert.equal(sheet.getCell(5,total+5).value,'Переработка, ч');assert.equal(sheet.getCell(5,total+11).value,'Переработка, ч');
        assert.equal(sheet.getCell(5,total+12).value,'Комментарий');assert.equal(sheet.getCell(row,total+12).value,null);
      }
      if(format==='hr'){
        for(const start of [39+shift,47+shift]){
          if(start===47+shift&&period==='half')continue;
          assert.match(sheet.getCell(row,start+1).formula,/^SUM\(/);
          assert.match(sheet.getCell(row,start+3).formula,/^SUM\(/);
          assert.match(sheet.getCell(row,start).formula,/^COUNTIF\(/);
          assert.match(sheet.getCell(row,start+6).formula,/^[A-Z]+9-[A-Z]+9$/);
          for(let c=start;c<start+8;c++)assert.equal(sheet.getCell(row,c).alignment.horizontal,'center');
        }
        assert.equal(sheet.getCell('C12').value,'Второй Сотрудник');assert.equal(sheet.getCell(8,first+model.daysInMonth-1).value.getUTCDate(),model.daysInMonth);
        assert.equal(sheet.getCell(row,44+shift).value,null);assert.equal(sheet.getCell(row,46+shift).value,null);
        assert.equal(sheet.getCell(row,48+shift).value===null,period==='half');assert.equal(sheet.conditionalFormattings.length,0);
      }
      assert.equal(sheet.views[0].state,'frozen');assert.equal(sheet.pageSetup.orientation,'landscape');
      if(year===2026&&month===11&&period==='month'){
        const out=join(tmpdir(),'alvisa-export-checks');await mkdir(out,{recursive:true});await writeFile(join(out,`${format}.xlsx`),bytes);
      }
    }
  }
});

test('Salary marks weekdays and all calendar days off with gold headers and softly tinted shift cells',async()=>{
  const c=fixture();c.isHoliday=[true];c.isTransferredOff=[false,true];
  c.people.push({...structuredClone(c.people[0]),name:'Второй Сотрудник'});
  const b=createSalaryWorkbook(ExcelJS,buildTimesheetExport(c));
  const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(await b.xlsx.writeBuffer());const s=reopened.getWorksheet('Табель');
  assert.equal(s.getCell('K5').value,'5\nСБ');assert.equal(s.getCell('L5').value,'6\nВС');
  for(const col of [7,8,11,12]){
    assert.equal(s.getCell(5,col).fill.fgColor.argb,'FFC6A15B');
    for(let r=7;r<=9;r++)assert.equal(s.getCell(r,col).fill.fgColor.argb,'FFFAF1DC');
    for(let r=10;r<=12;r++)assert.equal(s.getCell(r,col).fill.fgColor.argb,'FFF0E4C9');
  }
  assert.equal(s.getCell('I5').fill.fgColor.argb,'FF731635');assert.equal(s.getCell('I7').fill.fgColor.argb,'FFFFFFFF');
});

test('Salary expands departments and groups both plants without mixing employee formulas or changing input order',async()=>{
  const c=fixture();c.departmentKey='warehouse';c.department='СГП';
  const original=c.people[0];original.name='Одиссей Первый';original.plantScope='odyssey';original.dayHours[0]=8;
  c.people.push({...structuredClone(original),name:'Шато Первый',plantScope:'chateau'},{...structuredClone(original),name:'Шато Второй',plantScope:'chateau'});
  const model=buildTimesheetExport(c);assert.equal(model.departmentFullName,'Склад готовой продукции');
  const book=createSalaryWorkbook(ExcelJS,model),bytes=await book.xlsx.writeBuffer();
  const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(bytes);const s=reopened.getWorksheet('Табель');
  assert.equal(s.getCell('D5').value,'Подразделение');assert.equal(s.getCell('E5').value,'Должность');
  assert.equal(s.getCell('B6').value,'ШАТО АЛВИСА');assert.equal(s.getCell('B13').value,'ОДИССЕЙ');
  assert.equal(s.getCell('C7').value,'Шато Первый');assert.equal(s.getCell('C10').value,'Шато Второй');assert.equal(s.getCell('C14').value,'Одиссей Первый');
  for(const row of [7,10,14]){
    assert.equal(s.getCell(row,4).value,'Склад готовой продукции');
    assert.equal(s.getCell(row,38).formula,`SUM(G${row+1}:U${row+1})`);
    assert.equal(s.getCell(row,44).formula,`SUM(G${row+1}:AK${row+1})`);
    assert.equal(s.getCell(row,49).formula,`AR${row}-AV${row}`);
  }
  for(let col=2;col<=50;col++)assert.equal(s.getCell(16,col).border.bottom.style,'medium');
  assert.equal(c.people[0].name,'Одиссей Первый');assert.equal(s.getRow(17).height,undefined);
  const out=join(tmpdir(),'alvisa-export-checks');await writeFile(join(out,'salary-plants.xlsx'),bytes);
});

test('Salary centers shift cells, grids the complete table only and separates employees with thicker borders',async()=>{
  const c=fixture();c.people[0].dayHours[0]=11;c.people[0].nightHours[1]=2;
  const book=createSalaryWorkbook(ExcelJS,buildTimesheetExport(c));
  const bytes=await book.xlsx.writeBuffer(),reopened=new ExcelJS.Workbook();await reopened.xlsx.load(bytes);
  const s=reopened.getWorksheet('Табель');
  for(const a of ['G7','G8','H7','H8','H9']){
    assert.equal(s.getCell(a).alignment.horizontal,'center');
    for(const side of ['left','right','top','bottom'])assert.ok(['thin','medium'].includes(s.getCell(a).border[side].style));
  }
  for(const a of ['G5','G9','I7','I8','I9','AP7'])for(const side of ['left','right','top','bottom'])assert.ok(s.getCell(a).border[side]?.style);
  for(const a of ['B2','B3','A7','G10','AY7'])assert.deepEqual(s.getCell(a).border??{},{});
  assert.equal(s.getCell('G9').border.bottom.style,'medium');assert.equal(s.getCell('C7').border.bottom.style,'medium');
  assert.equal(s.getCell('AX5').value,'Комментарий');assert.equal(s.getCell('AX7').value,null);
});

test('print pagination keeps employee blocks together with readable scale and repeated identity columns',async()=>{
  const c=fixture(),person=c.people[0];
  c.people=Array.from({length:36},(_,i)=>({...structuredClone(person),name:`Сотрудник ${i+1} Проверочный Оченьдлинноеотчество`,position:'Старший оператор единой государственной автоматизированной информационной системы',plantScope:i<24?'chateau':'odyssey'}));
  const b=createSalaryWorkbook(ExcelJS,buildTimesheetExport(c)),s=b.getWorksheet('Табель');
  assert.ok(s.rowBreaks.length>0);
  const allowed=new Set([5,78,...Array.from({length:24},(_,i)=>9+i*3),...Array.from({length:12},(_,i)=>82+i*3)]);
  for(const br of s.rowBreaks)assert.ok(allowed.has(br.id),`Break inside employee at ${br.id}`);
  const bytes=await b.xlsx.writeBuffer();await writeFile(join(tmpdir(),'alvisa-export-checks','salary-print.xlsx'),bytes);
});

test('HR scrolls all columns, closes fifth employee border, extends title through 31 and highlights calendar days',async()=>{
  const c=fixture();c.isHoliday=Array(31).fill(false);c.isHoliday[0]=true;
  c.isTransferredOff=Array(31).fill(false);c.isTransferredOff[1]=true;
  c.people=Array.from({length:5},(_,i)=>({...structuredClone(c.people[0]),name:`Сотрудник ${i+1}`}));
  const model=buildTimesheetExport(c),seed=await readFile(new URL('../vendor/templates/hr-timesheet-v1.xlsx',import.meta.url));
  const book=await createHrWorkbook(ExcelJS,model,seed),bytes=await book.xlsx.writeBuffer();
  const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(bytes);const s=reopened.getWorksheet('пример');
  assert.equal(s.views[0].xSplit||0,0);assert.equal(s.views[0].ySplit,8);
  assert.equal(s.getCell('C21').border.bottom.style,'thin');assert.equal(s.getCell('C23').border.bottom.style,'thin');
  assert.equal(s.getCell('AM5').master.address,'I5');assert.equal(s.getCell('AM6').fill.type,'pattern');
  assert.equal(s.getCell('AM8').fill.fgColor.argb,'FFF2F2F2');
  for(const col of [9,10,13,14])for(const row of [7,8,9,10,11,21,22,23])assert.equal(s.getCell(row,col).fill.fgColor.argb,'FFFFE699');
  assert.equal(s.getCell('K9').fill.fgColor.argb,'FFFFFFFF');
  assert.equal(s.getCell('F5').value,'Отдел ЕГАИС');assert.equal(s.getCell('H5').value,null);
  const bottling=await createHrWorkbook(ExcelJS,{...model,scope:'odyssey',department:'Цех розлива'},seed);
  assert.equal(bottling.getWorksheet('пример').getCell('F5').value,'Отдел Цеха розлива');
  assert.equal(bottling.getWorksheet('пример').getCell('H5').value,null);
});
