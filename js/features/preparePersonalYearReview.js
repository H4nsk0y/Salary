import {getProductionCalendarMonth,mergeProductionCalendarDefaults} from '../productionCalendar.js';
import {hasDatedPay,hydrateDatedPay} from './datedPay.js';
import {buildPersonalYearReview,personalYearRows} from './personalYearStats.js';

async function calendar(year,month,options){
  let timer;
  try {
    const result=await Promise.race([getProductionCalendarMonth(year,month,options),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('CALENDAR_TIMEOUT')),6000);})]);
    if(result.source==='statutory-fallback')throw new Error('CALENDAR_UNVERIFIED');
    return result;
  } finally {clearTimeout(timer);}
}
async function prepare(row,profile,loadCalendar){
  const p={...row.payload,year:row.year,month:row.month},length=new Date(Date.UTC(row.year,row.month+1,0)).getUTCDate();
  try {
    if(hasDatedPay(p))return {...row,payload:await hydrateDatedPay(p,row.year,row.month,loadCalendar)};
    if(profile.branch==='chateau_alvisa'&&row.year===2026)return {...row,payload:mergeProductionCalendarDefaults(p,await loadCalendar(row.year,row.month,{branch:profile.branch}))};
    const complete=['isHoliday','isTransferredOff','isShortDay'].every(k=>Array.isArray(p[k])&&p[k].length>=length);
    if(!complete){const c=await loadCalendar(row.year,row.month,{branch:p.normSnapshot?.branch??profile.branch});
      if(c.source==='statutory-fallback')throw new Error('CALENDAR_UNVERIFIED');
      for(const k of ['isHoliday','isTransferredOff','isShortDay'])p[k]=c[k];
    }
    return {...row,payload:p};
  }catch{return {...row,payload:{...p,reviewCalendarMissing:true}};}
}
export async function preparePersonalYearReview(rows,year,profile,{now=Date.now(),loadCalendar=calendar}={}) {
  const prepared=await Promise.all(personalYearRows(rows,year,now).map(row=>prepare(row,profile,loadCalendar)));
  return buildPersonalYearReview(prepared,year,profile,now);
}
