const copy=value=>structuredClone(value??{});
const column=n=>{let s='';for(;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;};
const parse=address=>{const [,letters,row]=address.match(/^([A-Z]+)(\d+)$/);return {row:Number(row),col:[...letters].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)};};
const formula=(cell,expression,result)=>{cell.value={formula:expression,result};cell.numFmt='General';};
const gridBorder=()=>Object.fromEntries(['top','bottom','left','right'].map(side=>[side,{style:'thin',color:{argb:'FF9EA6AD'}}]));
function sumCells(sheet,start,end,row,result){return {formula:`SUM(${column(start)}${row}:${column(end)}${row})`,result};}
function summary(sheet,start,row,stats,norm,end){
  const first=9,last=first+end-1;
  for(let c=start;c<start+8;c++)sheet.getCell(row,c).alignment={horizontal:'center',vertical:'middle',wrapText:true};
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
  if(shift){sheet.spliceColumns(39,0,[]);sheet.getColumn(39).width=sheet.getColumn(38).width;for(let r=5;r<=11;r++)sheet.getCell(r,39).style=copy(sheet.getCell(r,38).style);}
  const bodyMerges=merges.filter(range=>parse(range.split(':')[0]).row>=9&&parse(range.split(':').at(-1)).row<=11).map(translated);
  for(const merge of merges.filter(range=>parse(range.split(':').at(-1)).row<9)){
    let target=translated(merge);if(shift&&/^I5:AL[56]$/.test(merge))target=merge.replace(':AL',':AM');sheet.mergeCells(target);
  }
  const lastColumn=55+shift,styles=Array.from({length:3},(_,r)=>Array.from({length:lastColumn},(_,c)=>copy(sheet.getCell(9+r,c+1).style)));
  const heights=[9,10,11].map(r=>sheet.getRow(r).height??18);
  sheet.spliceRows(9,Math.max(0,sheet.rowCount-8));
  sheet.conditionalFormattings=[];
  sheet.getCell('D5').value=new Date(Date.UTC(model.year,model.month,1)).toLocaleDateString('ru-RU',{month:'long',timeZone:'UTC'});
  const department=model.department.trim();
  sheet.getCell('F5').value=/^отдел(?:\s|$)/iu.test(department)?department:/^цех\s/iu.test(department)?department.replace(/^цех\s/iu,'Отдел Цеха '):`Отдел «${department}»`;
  sheet.getCell('H5').value=null;
  for(let i=0;i<30+shift;i++){
    for(const row of [7,8]){const cell=sheet.getCell(row,9+i);cell.style=copy(cell.style);cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:model.highlightedDays[i]?'FFFFE699':'FFF2F2F2'}};cell.font={...cell.font,color:{argb:'FF222222'}};}
    const date=i<model.daysInMonth?new Date(Date.UTC(model.year,model.month,i+1)):null;
    sheet.getCell(7,9+i).value=date?date.toLocaleDateString('ru-RU',{weekday:'short',timeZone:'UTC'}).toUpperCase():null;
    sheet.getCell(8,9+i).value=date;sheet.getCell(8,9+i).numFmt='d.m.yy';
  }
  let nextRow=9,index=0;
  const groups=model.scope==='all'
    ? [['ШАТО АЛВИСА',model.people.filter(person=>person.plantScope!=='odyssey')],['ОДИССЕЙ',model.people.filter(person=>person.plantScope==='odyssey')]]
    : [[null,model.people]];
  for(const [title,people] of groups){
    if(!people.length)continue;
    if(title){
      sheet.mergeCells(nextRow,2,nextRow,lastColumn);
      const cell=sheet.getCell(nextRow,2);cell.value=title;
      cell.font={name:'Calibri',size:11,bold:true,color:{argb:'FFDFCA96'}};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF25292D'}};
      cell.alignment={horizontal:'left',vertical:'middle',indent:1};
      cell.border={top:{style:'medium'},bottom:{style:'medium'}};
      sheet.getRow(nextRow).height=24;nextRow++;
    }
    for(const person of people){
    const row=nextRow;nextRow+=3;
    for(let r=0;r<3;r++)for(let c=1;c<=lastColumn;c++){const cell=sheet.getCell(row+r,c);cell.style=copy(styles[r][c-1]);cell.value=null;sheet.getRow(row+r).height=heights[r];}
    for(const merge of bodyMerges){const target=merge.split(':').map(a=>{const p=parse(a);return `${column(p.col)}${p.row+row-9}`;}).join(':');sheet.mergeCells(target);}
    for(let c=2;c<=lastColumn;c++){
      const cell=sheet.getCell(row+2,c);cell.border={...copy(cell.border),bottom:{style:'thin',color:{argb:'FF222222'}}};
    }
    const fields=[index+1,person.name,person.tabNumber,person.position,model.department,person.gender];fields.forEach((value,i)=>{sheet.getCell(row,2+i).value=value;});
    ['Вид времени','Явка','Ночные часы'].forEach((value,i)=>{sheet.getCell(row+i,8).value=value;});
    person.days.forEach((day,i)=>{sheet.getCell(row,9+i).value=day.code||null;sheet.getCell(row+1,9+i).value=day.hours;sheet.getCell(row+2,9+i).value=day.night;
      for(let r=0;r<3;r++){const cell=sheet.getCell(row+r,9+i);cell.numFmt='General';cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:model.highlightedDays[i]?'FFFFE699':'FFFFFFFF'}};cell.font={...cell.font,color:{argb:'FF222222'}};}});
    summary(sheet,39+shift,row,person.half,person.halfNorm,15);
    if(model.period==='month')summary(sheet,47+shift,row,person.total,person.norm,model.daysInMonth);
    index++;
    }
  }
  const lastRow=nextRow-1;
  sheet.views=[{state:'frozen',xSplit:0,ySplit:8,showGridLines:false}];
  sheet.pageSetup={...sheet.pageSetup,orientation:'landscape',paperSize:8,fitToPage:true,fitToWidth:1,fitToHeight:0,printArea:`B1:${column(lastColumn)}${lastRow}`,printTitlesRow:'1:8'};
  book.views=[{activeTab:book.worksheets.indexOf(sheet)}];
  return book;
}

export function createSalaryWorkbook(ExcelJS,model){
  const book=new ExcelJS.Workbook();workbookMetadata(book);const sheet=book.addWorksheet('Табель');
  const first=7,last=first+model.daysInMonth-1,total=last+1,monthTotal=total+6,comment=total+12;
  sheet.getCell('B2').value='ALVISA SALARY';sheet.getCell('B2').font={name:'Georgia',size:22,color:{argb:'FF731635'}};
  sheet.getCell('B3').value=`${model.department}, ${model.caption}`;sheet.getCell('B3').font={name:'Calibri',size:11,color:{argb:'FF59616A'}};
  const labels={2:'№',3:'Сотрудник',4:'Подразделение',5:'Должность',6:'Вид времени',[comment]:'Комментарий'};
  for(const start of [total,monthTotal])['Всего, ч','Дневные часы','Ночные часы','Дней явки','Норма, ч','Переработка, ч'].forEach((label,i)=>{labels[start+i]=label;});
  for(let c=2;c<=comment;c++){
    const cell=sheet.getCell(5,c);cell.value=labels[c]??(c-first+1);cell.font={name:'Calibri',size:10,bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF731635'}};cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
    cell.border=gridBorder();
  }
  for(let i=0;i<model.daysInMonth;i++){
    const cell=sheet.getCell(5,first+i),date=new Date(Date.UTC(model.year,model.month,i+1));
    cell.value=`${i+1}\n${date.toLocaleDateString('ru-RU',{weekday:'short',timeZone:'UTC'}).toUpperCase()}`;
    if(model.highlightedDays[i]){
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFC6A15B'}};
      cell.font={...cell.font,color:{argb:'FF24292E'}};
    }
  }
  for(const [start,title] of [[total,'За 1–15 число'],[monthTotal,'За весь месяц']]){
    sheet.mergeCells(4,start,4,start+5);const cell=sheet.getCell(4,start);
    cell.value=title;cell.font={name:'Calibri',size:11,bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF731635'}};cell.alignment={horizontal:'center',vertical:'middle'};cell.border=gridBorder();
  }
  sheet.getRow(4).height=24;
  sheet.getRow(5).height=38;sheet.getColumn(1).width=2;sheet.getColumn(2).width=5;sheet.getColumn(3).width=32;sheet.getColumn(4).width=35;sheet.getColumn(5).width=25;sheet.getColumn(6).width=14;
  for(let c=first;c<=last;c++)sheet.getColumn(c).width=5;
  for(let c=total;c<comment;c++)sheet.getColumn(c).width=13;
  sheet.getColumn(comment).width=32;
  const entries=[];let nextRow=6;
  for(const [scope,title] of [['chateau','ШАТО АЛВИСА'],['odyssey','ОДИССЕЙ']]){
    const people=model.people.filter(person=>person.plantScope===scope);if(!people.length)continue;
    sheet.mergeCells(nextRow,2,nextRow,comment);const heading=sheet.getCell(nextRow,2);
    heading.value=title;heading.font={name:'Calibri',size:11,bold:true,color:{argb:'FFEAD3A5'}};
    heading.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF24292E'}};
    heading.alignment={horizontal:'left',vertical:'middle',indent:1};heading.border=gridBorder();sheet.getRow(nextRow++).height=25;
    for(const person of people){entries.push({person,row:nextRow});nextRow+=3;}
  }
  for(const [index,{person,row}] of entries.entries()){
    const textLengths=[person.name,model.departmentFullName||'',person.position].map(text=>String(text).length);
    const lineCounts=textLengths.map((length,i)=>Math.ceil(length/[27,30,21][i]));
    const employeeRowHeight=Math.max(22,Math.ceil(Math.max(...lineCounts)*14/3));
    for(let r=row;r<row+3;r++)for(let c=2;c<=comment;c++){
      const cell=sheet.getCell(r,c);cell.font={name:'Calibri',size:10,color:{argb:'FF24292E'}};cell.numFmt='General';
      const offDay=c>=first&&c<=last&&model.highlightedDays[c-first];
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:offDay?(index%2?'FFF0E4C9':'FFFAF1DC'):index%2?'FFF2F4F5':'FFFFFFFF'}};
      cell.alignment={vertical:'middle',horizontal:c>=first&&c<comment?'center':'left',wrapText:true};sheet.getRow(r).height=employeeRowHeight;
    }
    [2,3,4,5,...Array.from({length:13},(_,i)=>total+i)].forEach(c=>sheet.mergeCells(row,c,row+2,c));
    sheet.getCell(row,2).value=index+1;sheet.getCell(row,3).value=person.name;sheet.getCell(row,3).font={...sheet.getCell(row,3).font,bold:true};
    sheet.getCell(row,4).value=model.departmentFullName;sheet.getCell(row,5).value=person.position;
    ['Код','Всего часов','Из них ночных'].forEach((value,i)=>{sheet.getCell(row+i,6).value=value;});
    person.days.forEach((day,i)=>{sheet.getCell(row,first+i).value=day.code||null;sheet.getCell(row+1,first+i).value=day.hours;sheet.getCell(row+2,first+i).value=day.night;});
    for(const [start,stats,personalNorm,length] of [[total,person.half,person.halfNorm,15],[monthTotal,person.total,person.norm,model.daysInMonth]]){
      if(start===monthTotal&&model.period==='half')continue;
      const end=first+length-1;
      sheet.getCell(row,start).value=sumCells(sheet,first,end,row+1,stats.hours);
      formula(sheet.getCell(row,start+1),`${column(start)}${row}-${column(start+2)}${row}`,Math.round((stats.hours-stats.night)*100)/100);
      sheet.getCell(row,start+2).value=sumCells(sheet,first,end,row+2,stats.night);
      formula(sheet.getCell(row,start+3),`COUNTIF(${column(first)}${row+1}:${column(end)}${row+1},">0")`,stats.days);
      sheet.getCell(row,start+4).value=personalNorm;
      if(personalNorm!==null)formula(sheet.getCell(row,start+5),`${column(start)}${row}-${column(start+4)}${row}`,Math.round((stats.hours-personalNorm)*100)/100);
      for(let c=start;c<start+6;c++){
        const cell=sheet.getCell(row,c);cell.style=copy(cell.style);
        cell.alignment={horizontal:'center',vertical:'middle',wrapText:true};
      }
    }
    sheet.getCell(row,comment).alignment={horizontal:'left',vertical:'middle',wrapText:true};
    for(let r=row;r<row+3;r++)for(let c=2;c<=comment;c++){
      const cell=sheet.getCell(r,c);cell.style=copy(cell.style);
      const border=gridBorder();
      if(r===row||cell.isMerged)border.top={style:'medium',color:{argb:'FF707982'}};
      if(r===row+2||cell.isMerged)border.bottom={style:'medium',color:{argb:'FF707982'}};
      cell.border=border;
    }
  }
  const lastRow=nextRow-1;
  let printedHeight=0;
  for(let r=1;r<=5;r++)printedHeight+=sheet.getRow(r).height||18;
  let previousEnd=5;
  for(const {row} of entries){
    const start=row-previousEnd===2?row-1:row;
    let height=0;for(let r=start;r<row+3;r++)height+=sheet.getRow(r).height||18;
    if(printedHeight+height>590){sheet.getRow(start-1).addPageBreak();printedHeight=62;}
    printedHeight+=height;previousEnd=row+2;
  }
  const divider={style:'thick',color:{argb:'FF24292E'}};
  for(let r=4;r<=lastRow;r++){
    if(r>=6&&sheet.getCell(r,monthTotal).master.col===2)continue;
    for(const [c,side] of [[monthTotal-1,'right'],[monthTotal,'left']]){
      const cell=sheet.getCell(r,c);cell.style=copy(cell.style);cell.border={...cell.border,[side]:copy(divider)};
    }
  }
  sheet.getCell(4,total).border={...sheet.getCell(4,total).border,right:copy(divider)};
  // Hide unused rows without materializing a million empty row records.
  sheet.properties.defaultRowHeight=0;
  for(let r=1;r<=lastRow;r++)if(!sheet.getRow(r).height)sheet.getRow(r).height=r===2?30:18;
  for(let c=comment+1;c<=16384;c++)sheet.getColumn(c).hidden=true;
  sheet.views=[{state:'frozen',xSplit:6,ySplit:5,showGridLines:false}];
  sheet.pageSetup={orientation:'landscape',paperSize:8,fitToPage:false,scale:85,fitToWidth:0,fitToHeight:0,
    margins:{left:.25,right:.25,top:.35,bottom:.35,header:.15,footer:.15},pageOrder:'overThenDown',
    printArea:`B2:${column(comment)}${lastRow}`,printTitlesRow:'4:5',printTitlesColumn:'B:C'};
  sheet.headerFooter={oddFooter:'&LALVISA SALARY&C&P / &N&R'+model.year};
  return book;
}
