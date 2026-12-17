import {buildYearReview,isNightRest,isNightStart} from '../yearReviewStats.js';
import {getBaseDayHoursByProfile,normalizeNormSnapshot,normalizeWeeklyHours,normalizeLeaveTypeLegacy,normalizeLeaveToken} from './timesheetValues.js';
import {calculateBudgetPayments} from './budgetSalary.js';
import {calculateDatedPay,hasDatedPay} from './datedPay.js';

const DAY=86400000;
const names=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const money=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
export function personalYearRows(rows,year,now=Date.now()){
  const date=new Date(now+3*3600000),current=date.getUTCFullYear(),limit=year===current?date.getUTCMonth():year<current?11:-1,months=new Map();
  for(const row of Array.isArray(rows)?rows:[]){
    if(Number(row?.year)!==year||!Number.isInteger(row?.month)||row.month<0||row.month>limit||!Array.isArray(row.payload?.dayHours)||!Array.isArray(row.payload?.nightHours))continue;
    const previous=months.get(row.month);
    if(!previous||(Date.parse(row.updated_at)||0)>=(Date.parse(previous.updated_at)||0))months.set(row.month,row);
  }
  return [...months.values()].sort((a,b)=>a.month-b.month);
}

function normalizeRow(row){
  const length=new Date(Date.UTC(row.year,row.month+1,0)).getUTCDate(),p=row.payload;
  const payload={...p,year:row.year,month:row.month,dayHours:[],nightHours:[],leaveType:[]};let invalidDays=0;
  for(let i=0;i<length;i++){
    const leave=normalizeLeaveToken(p.leaveType?.[i])||normalizeLeaveTypeLegacy(p.leaveType?.[i])||normalizeLeaveToken(p.dayHours?.[i])||normalizeLeaveToken(p.nightHours?.[i]);
    const read=n=>n===null||n===undefined||n===''?0:Number(String(n).replace(',','.'));
    let d=leave?0:read(p.dayHours?.[i]),n=leave?0:read(p.nightHours?.[i]);
    if(![d,n].every(x=>Number.isFinite(x)&&x>=0)||d+n>24){d=0;n=0;invalidDays++;}
    payload.dayHours.push(d);payload.nightHours.push(n);payload.leaveType.push(leave);
  }
  return {row:{...row,payload},invalidDays};
}

function monthBalance(payload,profile){
  if(payload.reviewCalendarMissing)return null;
  if(hasDatedPay(payload)){const dated=calculateDatedPay(payload,profile);return dated?round(dated.workedHours-dated.personalNorm):null;}
  if(payload.reviewCalendarMissing||![payload.isHoliday,payload.isTransferredOff,payload.isShortDay].every(a=>Array.isArray(a)&&a.length>=payload.dayHours.length))return null;
  const base=normalizeWeeklyHours(profile.weekly_hours)!==null?getBaseDayHoursByProfile(profile):normalizeNormSnapshot(payload.normSnapshot)?.baseDayHours??getBaseDayHoursByProfile(profile);
  let personal=0;
  for(let i=0;i<payload.dayHours.length;i++){
    const weekday=new Date(Date.UTC(payload.year,payload.month,i+1)).getUTCDay();
    if([0,6].includes(weekday)||payload.isHoliday[i]||payload.isTransferredOff[i])continue;
    const leave=payload.leaveType[i];if(leave&&leave!=='dismissed')continue;
    personal+=Math.max(0,base-(payload.isShortDay[i]?1:0));
  }
  return round(payload.dayHours.reduce((a,b)=>a+b,0)+payload.nightHours.reduce((a,b)=>a+b,0)-personal);
}

function monthMoney(payload,profile){
  const summary=payload.paySummary??{},actual=summary.actual??{},confirmed=Number.isFinite(Date.parse(actual.confirmedAt));
  const parts=money(actual.advance)!==null&&money(actual.remaining)!==null?Number(actual.advance)+Number(actual.remaining):null;
  const actualNet=money(actual.net)??parts;
  if(confirmed&&actualNet!==null)return {net:round(actualNet+(money(actual.paidLeaveNet)??0)),confirmed:true,known:true};
  const calculated=summary.calculated??summary;
  const dated=hasDatedPay(payload)&&!payload.reviewCalendarMissing&&!payload.reviewInvalidHours?calculateDatedPay(payload,profile):null;
  let net=hasDatedPay(payload)?money(dated?.net):money(calculated.net);
  if(net===null&&!payload.reviewCalendarMissing&&!payload.reviewInvalidHours){const fallback=calculateBudgetPayments(payload,profile);net=fallback?money(fallback.net)??money(fallback.advance+fallback.remaining):null;}
  const extra=confirmed?money(actual.paidLeaveNet):null;
  return {net:round((net??0)+(extra??0)),confirmed:false,known:net!==null||extra!==null};
}

export function buildPersonalYearReview(rows,year,profile={},now=Date.now()){
  const cleaned=personalYearRows(rows,year,now).map(normalizeRow),canonical=cleaned.map(x=>x.row);
  const summary=buildYearReview(canonical,year),sick=new Set(),starts=new Set();
  let holidayWorkDays=0,unknownNightDays=0,savedPayments=0,confirmedMoneyMonths=0,knownMoneyMonths=0,missingLeavePayments=0;
  const months=canonical.map((row,index)=>{
    const p=row.payload;
    p.reviewInvalidHours=cleaned[index].invalidDays>0;
    for(let i=0;i<p.dayHours.length;i++){
      const time=Date.UTC(year,row.month,i+1),d=p.dayHours[i],n=p.nightHours[i];
      if(p.leaveType[i]==='sick')sick.add(time);
      if(d+n>0){if(p.isHoliday?.[i])holidayWorkDays++;if(!isNightRest(d,n))starts.add(time);}
      if(n>0&&!isNightStart(d,n)&&!isNightRest(d,n))unknownNightDays++;
    }
    const payment=monthMoney(p,profile);if(payment.known){savedPayments+=payment.net;knownMoneyMonths++;if(payment.confirmed)confirmedMoneyMonths++;}
    if(p.leaveType.some(t=>['vac_paid','sick','edu_paid'].includes(t))&&money(p.paySummary?.actual?.paidLeaveNet)===null)missingLeavePayments++;
    return {month:row.month,name:names[row.month],hours:round(p.dayHours.reduce((a,b)=>a+b,0)+p.nightHours.reduce((a,b)=>a+b,0)),balance:p.reviewInvalidHours?null:monthBalance(p,profile)};
  });
  let sickEpisodes=0,longestStreak=0,streakFrom=null,streakThrough=null,run=0,from=null;
  for(let time=Date.UTC(year,0,1);time<Date.UTC(year+1,0,1);time+=DAY){
    if(sick.has(time)&&!sick.has(time-DAY))sickEpisodes++;
    if(starts.has(time)){if(!run)from=time;run++;if(run>longestStreak){longestStreak=run;streakFrom=from;streakThrough=time;}}else run=0;
  }
  const known=months.filter(m=>m.balance!==null);
  return {...summary,savedPayments:round(savedPayments),knownMoneyMonths,confirmedMoneyMonths,missingLeavePayments,months,
    holidayWorkDays,sickEpisodes,unknownNightDays,longestStreak,streakFrom,streakThrough,
    annualBalance:known.length?round(known.reduce((sum,m)=>sum+m.balance,0)):null,
    missingNormMonths:months.length-known.length,missingCalendarMonths:canonical.filter(r=>r.payload.reviewCalendarMissing).length,invalidDays:cleaned.reduce((sum,x)=>sum+x.invalidDays,0),
    hardestMonth:known.filter(m=>m.balance>0).sort((a,b)=>b.balance-a.balance)[0]??null,
    easiestMonth:known.filter(m=>m.balance<0).sort((a,b)=>a.balance-b.balance)[0]??null,
    fullWorkDays:Math.floor(summary.totalHours/24),workMonths:Math.round(summary.totalHours/24/30*10)/10,snusUnits:Math.floor(round(savedPayments)/600),
    hasCurrentMonth:canonical.some(r=>r.year===new Date(now+3*3600000).getUTCFullYear()&&r.month===new Date(now+3*3600000).getUTCMonth())};
}
