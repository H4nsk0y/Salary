import { MIN_AWARD_REASON, normalizeAwardReason } from './awardsModel.js';
import { awardDeadline } from './awardSchedule.js';
export const demoCandidates = [
  ['11','Алексей Примеров','egais','ЕГАИС','Оператор ЕГАИС'],['12','Мария Образцова','laboratory','Лаборатория','Химик'],
  ['13','Тимур Тестов','warehouse','Склад ГП','Кладовщик'],['14','Анна Демонстрационная','it','ИТ-служба','Системный администратор'],
  ['15','Руслан Учебный','bottling','Цех розлива','Оператор линии'],['16','Елена Примерная','accounting','Бухгалтерия','Бухгалтер'],
].map(([id,display_name,department_key,department_name,position])=>({user_id:`00000000-0000-0000-0000-0000000000${id}`,display_name,department_key,department_name,position}));
export function createAwardsDemo(saved=null,now=new Date()) {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const start=`${parts.year}-${parts.month}-01`;
  const state=saved?.version===1 ? structuredClone(saved) : {version:1,closed:false,tie:false,empty:false,month:start,year:`${parts.year}-01-01`,votes:{}};
  const end=(kind,s) => {const d=new Date(`${s}T12:00:00Z`);if(kind==='month')d.setUTCMonth(d.getUTCMonth()+1);else d.setUTCFullYear(d.getUTCFullYear()+1);return d.toISOString().slice(0,10);};
  function result(kind) {
    if (!state.closed) return null;
    const people=state.empty?[]:state.tie?demoCandidates.slice(0,2):[demoCandidates.find(p=>p.user_id===state.votes[kind]?.nominee_id)??demoCandidates[0]];
    return {kind,period_start:state[kind],period_end:end(kind,state[kind]),total_votes:state.empty?0:42,top_votes:state.tie?16:27,
      winners:people.map(p=>({...p,votes:state.tie?16:27}))};
  }
  return {state,messages:(kind='month')=>{
      const winners=result(kind)?.winners??[];
      return winners.flatMap(p=>[
        {nominee_name:p.display_name,text:'Всегда помогает коллегам, делится опытом и поддерживает команду даже в сложные смены.'},
        {nominee_name:p.display_name,text:'Внимательно относится к своей работе, замечает важные детали и помогает нам работать слаженно.'},
        {nominee_name:p.display_name,text:state.votes[kind]?.nominee_id===p.user_id?state.votes[kind].reason:'На этого человека можно положиться: спокойно решает задачи и не оставляет коллег без помощи.'},
      ]);
    },context:()=>({eligible:!state.closed,periods:['month','year'].map(kind=>({kind,period_start:state[kind],period_end:end(kind,state[kind]),reveal_at:new Date(awardDeadline(kind,state[kind])).toISOString(),closed:state.closed,own:state.votes[kind]??null,previous_result:result(kind)}))}),
    vote(kind,period,nominee,reason,requestId) {
      const old=state.votes[kind],text=normalizeAwardReason(reason);
      if (state.closed) throw new Error('AWARD_CLOSED');
      if (period!==state[kind]) throw new Error('AWARD_PERIOD_CHANGED');
      if ([...text].length<MIN_AWARD_REASON || [...text].length>2000) throw new Error('AWARD_REASON_REQUIRED');
      if (old?.requestId===requestId) {if(old.nominee_id===nominee&&old.reason===text)return;throw new Error('AWARD_REQUEST_CONFLICT');}
      if (old && kind==='year') throw new Error('YEAR_VOTE_LOCKED');
      if (old?.changes>=1) throw new Error('MONTH_VOTE_LOCKED');
      if (old?.nominee_id===nominee) throw new Error('SAME_NOMINEE');
      const p=demoCandidates.find(p=>p.user_id===nominee); if(!p)throw new Error('NOMINEE_NOT_FOUND');
      state.votes[kind]={nominee_id:nominee,display_name:p.display_name,reason:text,changes:old?1:0,requestId};
    },nextMonth(){state.month=end('month',state.month);delete state.votes.month;state.closed=false;
      const yearStart=`${state.month.slice(0,4)}-01-01`;if(state.year!==yearStart){state.year=yearStart;delete state.votes.year;}
    },reset(){state.month=start;state.year=`${parts.year}-01-01`;state.votes={};state.closed=false;state.tie=false;state.empty=false;},result};
}
