import {normalizeLeaveTypeLegacy} from './timesheetValues.js';
import {POSITION_OPTIONS} from './employeeProfileOptions.js';

const positions=new Map(POSITION_OPTIONS);
const leaveCodes={vac_paid:'ОТ',vac_unpaid:'ДО',vac_unpaid_required:'ДО',sick:'Б',edu_paid:'У',edu_unpaid:'УД',not_employed:'Х',dismissed:'Х'};
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const fullDepartments={egais:'Отдел единой государственной автоматизированной информационной системы',warehouse:'Склад готовой продукции',bottling:'Цех розлива',hr:'Служба персонала',accounting:'Бухгалтерия',administration:'Администрация',laboratory:'Лаборатория',operations:'Отдел эксплуатации',technology:'Технологический отдел'};
export function timesheetFilename(model){
  const months=['ЯНВАРЯ','ФЕВРАЛЯ','МАРТА','АПРЕЛЯ','МАЯ','ИЮНЯ','ИЮЛЯ','АВГУСТА','СЕНТЯБРЯ','ОКТЯБРЯ','НОЯБРЯ','ДЕКАБРЯ'];
  const fullMonths=['ЯНВАРЬ','ФЕВРАЛЬ','МАРТ','АПРЕЛЬ','МАЙ','ИЮНЬ','ИЮЛЬ','АВГУСТ','СЕНТЯБРЬ','ОКТЯБРЬ','НОЯБРЬ','ДЕКАБРЬ'];
  const department=String(model.department||'отдел').replace(/[<>:"/\\|?*\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,100).replace(/[. ]+$/g,'').replace(/^Отдел(?=\s|$)/u,'отдел')||'отдел';
  return `Табель ${department} за ${model.period==='half'?`первую половину ${months[model.month]}`:fullMonths[model.month]}.xlsx`;
}
export function exportDay(day,night,leave){
  const type=normalizeLeaveTypeLegacy(leave);
  if(type){if(!leaveCodes[type])throw new Error(`Неизвестный код отсутствия: ${type}`);return {code:leaveCodes[type],hours:null,night:null};}
  const d=Number(day??0),n=Number(night??0);
  if(![d,n].every(x=>Number.isFinite(x)&&x>=0)||d+n>24)throw new Error('В табеле есть некорректные часы. Исправьте их перед выгрузкой.');
  return {code:n>0?'Н':d>0?'Я':'',hours:d+n?round(d+n):null,night:n?round(n):null};
}
export function buildTimesheetExport(context,period='month'){
  const {year,month}=context??{};
  if(!Number.isInteger(year)||year<2000||year>2100||!Number.isInteger(month)||month<0||month>11||!['month','half'].includes(period))throw new Error('Некорректный период выгрузки.');
  const daysInMonth=new Date(Date.UTC(year,month+1,0)).getUTCDate(),end=period==='half'?15:daysInMonth;
  const people=(context.people??[]).filter(p=>!p.dismissedBeforeMonth).map(person=>{
    if(!Array.isArray(person.dayHours)||!Array.isArray(person.nightHours)||person.dayHours.length!==daysInMonth||person.nightHours.length!==daysInMonth)throw new Error('Не все табели загружены полностью. Обновите месяц перед выгрузкой.');
    const days=Array.from({length:daysInMonth},(_,i)=>i<end?exportDay(person.dayHours[i],person.nightHours[i],person.leaveType?.[i]):{code:'',hours:null,night:null});
    const stats=length=>{const selected=days.slice(0,length);return {days:selected.filter(d=>d.hours>0).length,hours:round(selected.reduce((s,d)=>s+(d.hours??0),0)),night:round(selected.reduce((s,d)=>s+(d.night??0),0))};};
    return {name:String(person.name??'').trim(),position:String(positions.get(person.position)||person.position||''),tabNumber:String(person.tabNumber??''),gender:person.gender==='female'?'Женский':person.gender==='male'?'Мужской':'',
      plantScope:person.plantScope==='odyssey'?'odyssey':person.plantScope==='chateau'?'chateau':context.scope==='odyssey'?'odyssey':'chateau',
      branch:person.branch??'',days,half:stats(15),total:stats(end),halfNorm:Number.isFinite(person.halfNorm)?person.halfNorm:null,norm:Number.isFinite(person.norm)?person.norm:null};
  });
  if(!people.length)throw new Error('Нет сотрудников для выгрузки.');
  if(people.some(p=>!p.name))throw new Error('У одного из сотрудников не указано ФИО.');
  const highlightedDays=Array.from({length:daysInMonth},(_,i)=>{
    const weekday=new Date(Date.UTC(year,month,i+1)).getUTCDay();
    return weekday===0||weekday===6||Boolean(context.isHoliday?.[i])||Boolean(context.isTransferredOff?.[i]);
  });
  return {year,month,period,daysInMonth,end,highlightedDays,scope:context.scope,department:String(context.department??''),
    departmentFullName:fullDepartments[context.departmentKey]??String(context.department??'').replace(/СГП|Склад ГП/giu,'Склад готовой продукции'),people,
    caption:`${new Date(Date.UTC(year,month,1)).toLocaleDateString('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'})}, 1–${end}`,
    missingTabNumbers:people.filter(p=>!p.tabNumber).length};
}
