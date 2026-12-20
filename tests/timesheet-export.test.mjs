import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildTimesheetExport,exportDay,timesheetFilename} from '../js/features/timesheetExportModel.js';
import {createHrWorkbook,createSalaryWorkbook} from '../js/features/timesheetWorkbook.js';
await import('../vendor/exceljs/exceljs-4.4.0.min.js');
const ExcelJS=globalThis.ExcelJS;
test('download filenames use Russian periods, spaces and uppercase genitive months with safe department names',()=>{
  assert.equal(timesheetFilename({department:'Отдел ЕГАИС',month:11,period:'half'}),'Табель отдел ЕГАИС за первую половину ДЕКАБРЯ.xlsx');
  assert.equal(timesheetFilename({department:'Отдел ЕГАИС',month:11,period:'month'}),'Табель отдел ЕГАИС за ДЕКАБРЯ.xlsx');
  const months=['ЯНВАРЯ','ФЕВРАЛЯ','МАРТА','АПРЕЛЯ','МАЯ','ИЮНЯ','ИЮЛЯ','АВГУСТА','СЕНТЯБРЯ','ОКТЯБРЯ','НОЯБРЯ','ДЕКАБРЯ'];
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
      const sheet=reopened.getWorksheet(format==='hr'?'пример':'Табель'),row=format==='hr'?9:6,first=format==='hr'?9:6;
      assert.equal(sheet.getCell(row,first).value,'Я');assert.equal(sheet.getCell(row+1,first).value,11);
      assert.equal(sheet.getCell(row,first+14).value,'Н');assert.equal(sheet.getCell(row+1,first+14).value,4);assert.equal(sheet.getCell(row+2,first+14).value,2);
      assert.equal(sheet.getCell(row+1,first+15).value,period==='half'?null:7);
      const shift=model.daysInMonth===31?1:0,total=format==='hr'?40+shift:model.daysInMonth+6;
      assert.equal(sheet.getCell(row,total).result,model.people[0].half.hours);
      if(format==='salary'){
        const person=model.people[0];
        for(const [start,stats,expectedNorm] of [[total,person.half,person.halfNorm],[total+5,person.total,person.norm]]){
          for(let c=start;c<start+5;c++)assert.equal(sheet.getCell(row,c).alignment.horizontal,'center');
          if(start===total+5&&period==='half'){
            for(let c=start;c<start+5;c++)assert.equal(sheet.getCell(row,c).value,null);
          }else{
            assert.equal(sheet.getCell(row,start).result,stats.hours);
            assert.equal(sheet.getCell(row,start+1).result,stats.hours-stats.night);
            assert.equal(sheet.getCell(row,start+2).result,stats.night);
            assert.equal(sheet.getCell(row,start+3).result,stats.days);
            assert.equal(sheet.getCell(row,start+4).value,expectedNorm);
            assert.match(sheet.getCell(row,start).formula,/^SUM\(/);
            assert.match(sheet.getCell(row,start+1).formula,/^[A-Z]+6-[A-Z]+6$/);
            assert.match(sheet.getCell(row,start+2).formula,/^SUM\(/);
            assert.match(sheet.getCell(row,start+3).formula,/^COUNTIF\(/);
          }
        }
        assert.equal(sheet.getCell(4,total).value,'За 1–15 число');assert.equal(sheet.getCell(4,total+5).value,'За весь месяц');
        assert.equal(sheet.getCell(5,total+10).value,'Комментарий');assert.equal(sheet.getCell(row,total+10).value,null);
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

test('Salary centers shift cells, grids the complete table only and separates employees with thicker borders',async()=>{
  const c=fixture();c.people[0].dayHours[0]=11;c.people[0].nightHours[1]=2;
  const book=createSalaryWorkbook(ExcelJS,buildTimesheetExport(c));
  const bytes=await book.xlsx.writeBuffer(),reopened=new ExcelJS.Workbook();await reopened.xlsx.load(bytes);
  const s=reopened.getWorksheet('Табель');
  for(const a of ['F6','F7','G6','G7','G8']){
    assert.equal(s.getCell(a).alignment.horizontal,'center');
    for(const side of ['left','right','top','bottom'])assert.ok(['thin','medium'].includes(s.getCell(a).border[side].style));
  }
  for(const a of ['F5','F8','H6','H7','H8','AO6'])for(const side of ['left','right','top','bottom'])assert.ok(s.getCell(a).border[side]?.style);
  for(const a of ['B2','B3','A6','F9','AV6'])assert.deepEqual(s.getCell(a).border??{},{});
  assert.equal(s.getCell('F8').border.bottom.style,'medium');assert.equal(s.getCell('C6').border.bottom.style,'medium');
  assert.equal(s.getCell('AU5').value,'Комментарий');assert.equal(s.getCell('AU6').value,null);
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
