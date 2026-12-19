const copy=value=>structuredClone(value??{});
const column=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const parse=address=>{const [,letters,row]=address.match(/^([A-Z]+)(\d+)$/);return {row:Number(row),col:[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)};};
const formula=(cell,expression,result)=>{cell.value={formula:expression,result};cell.numFmt='General';};
function sumCells(sheet,start,end,row,result){return {formula:`SUM(${column(start)}${row}:${column(end)}${row})`,result};}
function summary(sheet,start,row,stats,norm,end){
  const first=9,last=first+end-1;
  formula(sheet.getCell(row,start),`COUNTIF(${column(first)}${row+1}:${column(last)}${row+1},">0")`,stats.days);
  sheet.getCell(row,start+1).value=sumCells(sheet,first,last,row+1,stats.hours);
  formula(sheet.getCell(row,start+2),`${column(start+1)}${row}-${column(start+3)}${row}`,Math.round((stats.hours-stats.night)*100)/100);
  sheet.getCell(row,start+3).value=sumCells(sheet,first,last,row+2,stats.night);
  sheet.getCell(row,start+4).value=norm;
  sheet.getCell(row,start+5).value=null;
  if(norm!==null)formula(sheet.getCell(row,start+6),`${column(start+1)}${row}-${column(start+4)}${row}`,Math.round((stats.hours-norm)*100)/100);
  sheet.getCell(row,start+7).value=null;
}
function workbookMetadata(book){book.creator='ALVISA SALARY';book.lastModifiedBy='ALVISA SALARY';book.calcProperties={fullCalcOnLoad:true};}

export async function createHrWorkbook(ExcelJS,model,bytes){
  const book=new ExcelJS.Workbook();await book.xlsx.load(bytes);workbookMetadata(book);
  const sheet=book.getWorksheet('пример');if(!sheet)throw new Error('В кадровом бланке отсутствует лист «пример».');
  const shift=model.daysInMonth===31?1:0,merges=[...sheet.model.merges];
  const translated=range=>range.split(':').map(address=>{const p=parse(address);return `${column(p.col>=39?p.col+shift:p.col)}${p.row}`;}).join(':');
  for(const merge of merges)sheet.unMergeCells(merge);
  if(shift){sheet.spliceColumns(39,0,[]);sheet.getColumn(39).width=sheet.getColumn(38).width;for(let r=7;r<=11;r++)sheet.getCell(r,39).style=copy(sheet.getCell(r,38).style);}
  const bodyMerges=merges.filter(range=>parse(range.split(':')[0]).row>=9&&parse(range.split(':').at(-1)).row<=11).map(translated);
  for(const merge of merges.filter(range=>parse(range.split(':').at(-1)).row<9)){
    let target=translated(merge);if(shift&&merge==='I5:AL5')target='I5:AM5';sheet.mergeCells(target);
  }
  const lastColumn=55+shift,styles=Array.from({length:3},(_,r)=>Array.from({length:lastColumn},(_,c)=>copy(sheet.getCell(9+r,c+1).style)));
  const heights=[9,10,11].map(r=>sheet.getRow(r).height??18);
  sheet.spliceRows(9,Math.max(0,sheet.rowCount-8));
  sheet.conditionalFormattings=[];
  sheet.getCell('D5').value=new Date(Date.UTC(model.year,model.month,1)).toLocaleDateString('ru-RU',{month:'long',timeZone:'UTC'});
  sheet.getCell('H5').value=model.department;
  if(model.scope==='odyssey')sheet.getCell('F5').value='Контрактное производство «Одиссей»';
  for(let i=0;i<30+shift;i++){
    for(const row of [7,8]){const cell=sheet.getCell(row,9+i);cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF2F2F2'}};cell.font={...cell.font,color:{argb:'FF222222'}};}
    const date=i<model.daysInMonth?new Date(Date.UTC(model.year,model.month,i+1)):null;
    sheet.getCell(7,9+i).value=date?date.toLocaleDateString('ru-RU',{weekday:'short',timeZone:'UTC'}).toUpperCase():null;
    sheet.getCell(8,9+i).value=date;sheet.getCell(8,9+i).numFmt='d.m.yy';
  }
  for(const [index,person] of model.people.entries()){
    const row=9+index*3;
    for(let r=0;r<3;r++)for(let c=1;c<=lastColumn;c++){const cell=sheet.getCell(row+r,c);cell.style=copy(styles[r][c-1]);cell.value=null;sheet.getRow(row+r).height=heights[r];}
    for(const merge of bodyMerges){const target=merge.split(':').map(a=>{const p=parse(a);return `${column(p.col)}${p.row+index*3}`;}).join(':');sheet.mergeCells(target);}
    const fields=[index+1,person.name,person.tabNumber,person.position,model.department,person.gender];fields.forEach((value,i)=>{sheet.getCell(row,2+i).value=value;});
    ['Вид времени','Явка','Ночные часы'].forEach((value,i)=>{sheet.getCell(row+i,8).value=value;});
    person.days.forEach((day,i)=>{sheet.getCell(row,9+i).value=day.code||null;sheet.getCell(row+1,9+i).value=day.hours;sheet.getCell(row+2,9+i).value=day.night;
      for(let r=0;r<3;r++){const cell=sheet.getCell(row+r,9+i);cell.numFmt='General';cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFFFFF'}};cell.font={...cell.font,color:{argb:'FF222222'}};}});
    summary(sheet,39+shift,row,person.half,person.halfNorm,15);
    if(model.period==='month')summary(sheet,47+shift,row,person.total,person.norm,model.daysInMonth);
  }
  const lastRow=8+model.people.length*3;
  sheet.views=[{state:'frozen',xSplit:8,ySplit:8,showGridLines:false}];
  sheet.pageSetup={...sheet.pageSetup,orientation:'landscape',paperSize:8,fitToPage:true,fitToWidth:1,fitToHeight:0,printArea:`B1:${column(lastColumn)}${lastRow}`,printTitlesRow:'1:8'};
  book.views=[{activeTab:book.worksheets.indexOf(sheet)}];
  return book;
}

export function createSalaryWorkbook(ExcelJS,model){
  const book=new ExcelJS.Workbook();workbookMetadata(book);const sheet=book.addWorksheet('Табель');
  const first=6,last=first+model.daysInMonth-1,total=last+1,night=last+2,worked=last+3,norm=last+4,balance=last+5;
  sheet.getCell('B2').value='ALVISA SALARY';sheet.getCell('B2').font={name:'Georgia',size:22,color:{argb:'FF731635'}};
  sheet.getCell('B3').value=`${model.department}, ${model.caption}`;sheet.getCell('B3').font={name:'Calibri',size:11,color:{argb:'FF59616A'}};
  const labels={2:'№',3:'Сотрудник',4:'Должность',5:'Вид времени',[total]:'Всего, ч',[night]:'Ночные, ч',[worked]:'Дней явки',[norm]:'Норма, ч',[balance]:'Баланс, ч'};
  for(let c=2;c<=balance;c++){
    const cell=sheet.getCell(5,c);cell.value=labels[c]??(c-first+1);cell.font={name:'Calibri',size:10,bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF731635'}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
  }
  sheet.getRow(5).height=32;sheet.getColumn(1).width=2;sheet.getColumn(2).width=5;sheet.getColumn(3).width=32;sheet.getColumn(4).width=25;sheet.getColumn(5).width=14;
  for(let c=first;c<=last;c++)sheet.getColumn(c).width=5;
  for(let c=total;c<=balance;c++)sheet.getColumn(c).width=13;
  for(const [index,person] of model.people.entries()){
    const row=6+index*3;
    for(let r=row;r<row+3;r++)for(let c=2;c<=balance;c++){
      const cell=sheet.getCell(r,c);cell.font={name:'Calibri',size:10,color:{argb:'FF24292E'}};cell.numFmt='General';
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:index%2?'FFF2F4F5':'FFFFFFFF'}};
      cell.alignment={vertical:'middle',horizontal:c>=first?'right':'left',wrapText:true};sheet.getRow(r).height=22;
      if(r===row+2)cell.border={bottom:{style:'thin',color:{argb:'FFD8DDE1'}}};
    }
    [2,3,4,...Array.from({length:5},(_,i)=>total+i)].forEach(c=>sheet.mergeCells(row,c,row+2,c));
    sheet.getCell(row,2).value=index+1;sheet.getCell(row,3).value=person.name;sheet.getCell(row,3).font={...sheet.getCell(row,3).font,bold:true};sheet.getCell(row,4).value=person.position;
    ['Код','Всего часов','Из них ночных'].forEach((value,i)=>{sheet.getCell(row+i,5).value=value;});
    person.days.forEach((day,i)=>{sheet.getCell(row,first+i).value=day.code||null;sheet.getCell(row+1,first+i).value=day.hours;sheet.getCell(row+2,first+i).value=day.night;});
    const end=first+model.end-1,personalNorm=model.period==='half'?person.halfNorm:person.norm;
    sheet.getCell(row,total).value=sumCells(sheet,first,end,row+1,person.total.hours);
    sheet.getCell(row,night).value=sumCells(sheet,first,end,row+2,person.total.night);
    formula(sheet.getCell(row,worked),`COUNTIF(${column(first)}${row+1}:${column(end)}${row+1},">0")`,person.total.days);
    sheet.getCell(row,norm).value=personalNorm;
    if(personalNorm!==null)formula(sheet.getCell(row,balance),`${column(total)}${row}-${column(norm)}${row}`,Math.round((person.total.hours-personalNorm)*100)/100);
  }
  sheet.views=[{state:'frozen',xSplit:5,ySplit:5,showGridLines:false}];
  sheet.pageSetup={orientation:'landscape',paperSize:8,fitToPage:true,fitToWidth:1,fitToHeight:0,printArea:`B2:${column(balance)}${5+model.people.length*3}`,printTitlesRow:'2:5'};
  return book;
}
