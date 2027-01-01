export function isAnnualAwardSeason(now=Date.now()){
  return new Date(now+10800000).getUTCMonth()===11;
}
export function awardDeadline(kind,start){
  const [year,month]=start.split('-').map(Number);
  const day=kind==='year'?29:year===2026&&month===12?28:new Date(Date.UTC(year,month,0)).getUTCDate();
  return Date.UTC(year,kind==='year'?11:month-1,day,9);
}
export function awardCountdown(deadline,now=Date.now()){
  const total=Math.max(0,Math.ceil((deadline-now)/1000)),days=Math.floor(total/86400);
  const clock=[Math.floor(total%86400/3600),Math.floor(total%3600/60),total%60].map(n=>String(n).padStart(2,'0')).join(':');
  return total?`${days} д ${clock}`:'Итоги объявлены';
}
export function mountAwardCountdown(root=document){
  const node=root.querySelector('[data-awards-year-countdown]');if(!node)return ()=>{};
  const value=node.querySelector('strong'),date=node.querySelector('[data-awards-reveal-date]');let timer;
  const draw=()=>{
    clearTimeout(timer);node.hidden=!isAnnualAwardSeason();if(document.hidden)return;
    const label=root.querySelector('[data-awards-nomination-label]');
    if(label)label.textContent=node.hidden?'Сотрудник месяца':'Сотрудник месяца и года';
    if(node.hidden){timer=setTimeout(draw,60000);return;}
    const now=Date.now(),year=new Intl.DateTimeFormat('en',{timeZone:'Europe/Moscow',year:'numeric'}).format(now);
    const deadline=awardDeadline('year',`${year}-01-01`);
    value.textContent=awardCountdown(deadline,now);
    date.textContent=`29 декабря ${year} · 12:00 МСК`;
    timer=setTimeout(draw,1000);
  };
  document.addEventListener('visibilitychange',draw);window.addEventListener('pageshow',draw);draw();
  const dispose=()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',draw);window.removeEventListener('pageshow',draw);};
  window.addEventListener('pagehide',()=>clearTimeout(timer),{once:true});return dispose;
}
