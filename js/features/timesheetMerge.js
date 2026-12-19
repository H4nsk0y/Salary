import {normalizeLeaveTypeLegacy,leaveTypeToCode} from './timesheetValues.js';

const equal=(a,b)=>{
  if(a==null&&b==null)return true;
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&equal(a[key],b[key]));
};
const clone=value=>structuredClone(value);
const shifts=['dayHours','nightHours','leaveType'];
const calendar=['isHoliday','isTransferredOff','isShortDay'];
const scheduleKeys=[...shifts,...calendar,'shiftComments','normSnapshot','moneySnapshot','payPeriods'];
function at(p,key,i){
  if(key==='leaveType')return normalizeLeaveTypeLegacy(p?.[key]?.[i]);
  if(key==='shiftComments')return String(p?.[key]?.[i]??'');
  if(calendar.includes(key))return Boolean(p?.[key]?.[i]);
  const n=Number(String(p?.[key]?.[i]||0).replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>24)throw new Error(`В табеле некорректные часы за ${i+1}-е число. Сохранение остановлено, данные не перезаписаны.`);
  return n;
}
const state=(p,keys,i)=>keys.map(key=>at(p,key,i));
const actual=p=>Object.fromEntries(Object.entries(p??{}).filter(([,value])=>value!==null&&value!==undefined&&value!==''&&value!==false));
const scheduleValue=(p,key)=>key==='payPeriods'?(p?.payPeriods??[]).map(({calendar:unused,...terms})=>terms):p?.[key];
export class TimesheetConflictError extends Error {
  constructor(conflicts){
    const shift=values=>values[2]?leaveTypeToCode(values[2]):`${values[0]} ч день + ${values[1]} ч ночь`;
    const details=conflicts.slice(0,8).map(c=>`${c.name?`${c.name}: `:''}${c.day?`${c.day}-е число, ${c.field}`:c.field}${c.day&&c.field==='смена'?` (у вас ${shift(c.local)}, сохранено ${shift(c.remote)})`:''}`).join('; ');
    super(`Табель изменился в другой вкладке или у другого редактора. Не удалось объединить: ${details}. Ваши правки остались на экране. Проверьте свежую версию перед повторным сохранением.`);
    this.code='TIMESHEET_CONFLICT';this.conflicts=conflicts;
  }
}
// Changes on distinct dates merge; day/night/absence on one date are a single unit.
export function mergeTimesheet(base,local,remote,{actualOnly=false,department=false,name=''}={}){
  const b=base??{},l=local??{},r=remote??{},out=clone(r),conflicts=[];
  const pick=(before,ours,theirs,field,day)=>{
    if(equal(ours,before))return theirs;
    if(equal(theirs,before)||equal(ours,theirs))return ours;
    conflicts.push({name,field,day,local:ours,remote:theirs});return theirs;
  };
  const length=new Date(Date.UTC(Number(l.year??r.year??b.year),Number(l.month??r.month??b.month)+1,0)).getUTCDate();
  if(!actualOnly){
    for(const keys of [shifts,calendar,['shiftComments']]){
      if(!keys.some(key=>Array.isArray(l[key])))continue;
      const arrays=keys.map(()=>[]);
      for(let i=0;i<length;i++){
        const values=pick(state(b,keys,i),state(l,keys,i),state(r,keys,i),keys===shifts?'смена':keys===calendar?'календарь':'комментарий',i+1);
        keys.forEach((key,k)=>arrays[k].push(values[k]));
      }
      keys.forEach((key,k)=>{out[key]=arrays[k];});
    }
    for(const key of ['sharedMarksSource','sharedMarksDepartmentKey','productionCalendarVersion','normSnapshot','moneySnapshot']){
      if(Object.hasOwn(l,key))out[key]=pick(b[key],l[key],r[key],({normSnapshot:'норма часов',moneySnapshot:'оклад и надбавки',sharedMarksSource:'источник календаря',sharedMarksDepartmentKey:'календарь отдела',productionCalendarVersion:'версия календаря'})[key]);
    }
    out.v=l.v??r.v;out.year=l.year;out.month=l.month;
  }
  const remoteChanged=scheduleKeys.some(key=>!equal(scheduleValue(b,key),scheduleValue(r,key)));
  const localScheduleMatches=scheduleKeys.filter(k=>k!=='payPeriods').every(key=>equal(out[key],l[key]));
  const changedSchedule=scheduleKeys.some(key=>!equal(out[key],r[key]));
  const pay=clone(r.paySummary??{});
  if(!department&&l.paySummary&&Object.hasOwn(l.paySummary,'actual'))pay.actual=pick(actual(b.paySummary?.actual),actual(l.paySummary.actual),actual(r.paySummary?.actual),'фактические выплаты');
  if(!actualOnly&&!department&&localScheduleMatches&&l.paySummary?.calculated)pay.calculated=clone(l.paySummary.calculated);
  else if(changedSchedule)pay.calculated=null;
  if(changedSchedule||(actualOnly&&remoteChanged))pay.status=pay.actual?.confirmedAt?'changed_after_confirm':'draft';
  else if(!department&&l.paySummary?.status&&!equal(actual(b.paySummary?.actual),actual(l.paySummary.actual)))pay.status=l.paySummary.status;
  if(Object.keys(pay).length)out.paySummary=pay;
  return {payload:out,conflicts,merged:scheduleKeys.some(key=>!equal(out[key],l[key]))};
}
