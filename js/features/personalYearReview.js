import {getMyProfile,listMyTimesheetsByYear} from '../db.js';
import {getSession} from '../auth.js';
import {supabase} from '../supabaseClient.js';
import {createMoneyAccessGuard,isMoneyProtectionEnabled,EYE_ICON,EYE_OFF_ICON} from '../moneyPrivacy.js';
import {getProductionCalendarMonth,mergeProductionCalendarDefaults} from '../productionCalendar.js';
import {hasDatedPay,hydrateDatedPay} from './datedPay.js';
import {buildPersonalYearReview,personalYearRows} from './personalYearStats.js';

const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const rub=n=>`${number.format(n)} ₽`,count=n=>number.format(n);
const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const currentYear=()=>new Date(Date.now()+10800000).getUTCFullYear();
const signed=n=>`${n>0?'+':''}${count(n)} ч`;
function workTimeAnalogy(stats){
  if(!stats.totalHours)return 'Пока ни одного часа. Всё ещё впереди.';
  if(!stats.fullWorkDays)return 'Ещё не набралось полных суток на работе.';
  const days=stats.fullWorkDays===1?'целые сутки':`${count(stats.fullWorkDays)} полных суток`;
  const months={one:'месяц',few:'месяца',many:'месяцев',other:'месяца'}[new Intl.PluralRules('ru').select(stats.workMonths)];
  return `Это ${days} на работе.${stats.workMonths>=1?` Около ${count(stats.workMonths)} ${months} завод был твоим домом.`:''}`;
}
async function calendar(year,month,options){
  let timer;
  try{const result=await Promise.race([getProductionCalendarMonth(year,month,options),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('CALENDAR_TIMEOUT')),6000);})]);if(result.source==='statutory-fallback')throw new Error('CALENDAR_UNVERIFIED');return result;}
  finally{clearTimeout(timer);}
}
async function prepare(row,profile){
  const p={...row.payload,year:row.year,month:row.month},length=new Date(Date.UTC(row.year,row.month+1,0)).getUTCDate();
  try{
    if(hasDatedPay(p))return {...row,payload:await hydrateDatedPay(p,row.year,row.month,calendar)};
    if(profile.branch==='chateau_alvisa'&&row.year===2026)return {...row,payload:mergeProductionCalendarDefaults(p,await calendar(row.year,row.month,{branch:profile.branch}))};
    const complete=['isHoliday','isTransferredOff','isShortDay'].every(k=>Array.isArray(p[k])&&p[k].length>=length);
    if(!complete){const c=await calendar(row.year,row.month,{branch:p.normSnapshot?.branch??profile.branch});
      if(c.source==='statutory-fallback')return {...row,payload:{...p,reviewCalendarMissing:true}};
      for(const k of ['isHoliday','isTransferredOff','isShortDay'])p[k]=c[k];
    }
    return {...row,payload:p};
  }catch{return {...row,payload:{...p,reviewCalendarMissing:true}};}
}

export function createPersonalYearReview(root){
  let active=false,loaded=false,revision=0,userId='',profile=null,stats=null,guard=null,hidden=true;
  const controls=node('div','personal-year-heading'),heading=node('h2','','Мои итоги за год'),label=node('label','','Год'),select=node('select','awards-button');
  select.id='personalYearSelect';label.htmlFor=select.id;
  const requested=Number(new URL(location.href).searchParams.get('year')),yearNow=currentYear();
  const years=new Set(Array.from({length:6},(_,i)=>yearNow-i));if(Number.isInteger(requested)&&requested>=2000&&requested<=yearNow)years.add(requested);
  for(const year of [...years].sort((a,b)=>b-a)){const option=node('option','',year);option.value=year;select.append(option);}
  if(years.has(requested))select.value=requested;
  controls.append(heading,label,select);
  const status=node('p','personal-year-note');status.setAttribute('role','status');
  const retry=node('button','awards-button','Повторить загрузку');retry.type='button';retry.hidden=true;
  const content=node('div','personal-year-content');root.replaceChildren(controls,status,retry,content);
  function clear(){revision++;loaded=false;profile=stats=guard=null;hidden=true;content.replaceChildren();}
  function metric(parent,title,value,comment,cls=''){
    const item=node('section',`personal-year-metric ${cls}`);item.append(node('h3','',title),node('strong','personal-year-value',value),node('p','',comment));parent.append(item);return item;
  }
  function render(){
    content.replaceChildren();if(!stats)return;
    heading.textContent=`Мои итоги за ${select.value}`;
    if(!stats.monthsWithData){status.textContent='За этот год пока нет сохранённых личных табелей. Итоги появятся после сохранения первого.';return;}
    status.textContent='';
    const hours=node('section','personal-year-hours');hours.append(node('p','','Время, которое вы отдали работе'),node('strong','',`${count(stats.totalHours)} ч`),node('p','',workTimeAnalogy(stats)));content.append(hours);
    const grid=node('div','personal-year-grid');content.append(grid);
    const nights=metric(grid,'Ночные смены',count(stats.nightShifts),'');
    nights.querySelector('p').append(document.createTextNode('Каждая ночная смена отнимает 6 часов жизни '),node('del','','(шутка)'),document.createTextNode(`. В твоём случае — ${count(stats.nightShifts*6)} ч.`));
    metric(grid,'Больничные',`${count(stats.sickDays)} дн.`,stats.sickDays?'Здоровье важнее производственного плана':'Богатырское здоровье');
    metric(grid,'Дни отпуска',`${count(stats.vacationDays)} дн.`,stats.vacationDays?'Работа подождала. И правильно.':'Выгорание - зло');
    metric(grid,'Работа в праздники',`${count(stats.holidayWorkDays)} дн.`,'На работу как на праздник!');
    const dates=stats.streakFrom?`${new Date(stats.streakFrom).toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'})} — ${new Date(stats.streakThrough).toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'})}`:'В сохранённых табелях нет рабочих смен.';
    metric(grid,'Самая длинная череда',`${count(stats.longestStreak)} смен подряд`,`${dates}${stats.longestStreak>1?'. Кнопку «выходной» нашли не сразу.':''}`);
    metric(grid,'Баланс часов за год',stats.annualBalance===null?'—':signed(stats.annualBalance),stats.annualBalance===null?'':stats.annualBalance>120?'Брат, ты уже борщишь':'Работа не волк, братан');
    const extremes=node('div','personal-year-extremes');content.append(extremes);
    metric(extremes,'Самый сложный месяц',stats.hardestMonth?.name??'Без переработок',stats.hardestMonth?`${signed(stats.hardestMonth.balance)} · месяц с наибольшей переработкой.`:'Среди месяцев с известной нормой положительного баланса нет.');
    metric(extremes,'Самый лёгкий месяц',stats.easiestMonth?.name??'Без недоработок',stats.easiestMonth?`${signed(stats.easiestMonth.balance)} · месяц с наибольшей недоработкой.`:'Среди месяцев с известной нормой отрицательного баланса нет.');
    const cash=node('section','personal-year-money'),moneyHeader=node('div','personal-year-money-heading'),title=node('h3','','Заработок за год · после налога'),button=node('button','awards-button personal-year-reveal');button.type='button';
    const amount=node('strong','personal-year-value'),comparison=node('p','personal-year-comparison');
    function paintMoney(){button.innerHTML=hidden?EYE_ICON:EYE_OFF_ICON;button.setAttribute('aria-label',hidden?'Показать заработок':'Скрыть заработок');button.title=button.getAttribute('aria-label');button.setAttribute('aria-pressed',String(!hidden));amount.textContent=hidden?'•••':stats.knownMoneyMonths?rub(stats.savedPayments):'—';comparison.textContent=hidden?'Сумма и сравнение скрыты.':stats.knownMoneyMonths?`В шайбах это - ${count(stats.snusUnits)} шт.`:'Для расчёта не хватает сохранённых выплат и данных об окладе.';}
    const version=revision;
    button.addEventListener('click',async()=>{button.disabled=true;try{if(hidden&&!(await guard()))return;if(version!==revision||!active||!stats)return;hidden=!hidden;paintMoney();}catch{status.textContent='Не удалось проверить PIN. Попробуйте ещё раз.';}finally{button.disabled=false;}});
    moneyHeader.append(title,button);cash.append(moneyHeader,amount,comparison);paintMoney();content.append(cash);
    if(stats.missingNormMonths||stats.invalidDays)content.append(node('p','personal-year-warning',`Не удалось точно определить норму для ${stats.missingNormMonths} мес. Некорректных записей часов: ${stats.invalidDays}. Такие месяцы не участвуют в сравнении переработок.`));
  }
  async function load(){
    const token=++revision,year=Number(select.value);loaded=false;stats=null;profile=null;guard=null;hidden=true;content.replaceChildren();retry.hidden=true;status.textContent='Собираю ваши итоги…';
    try{
      const session=await getSession();if(token!==revision)return;
      if(!session?.user?.id)throw new Error('AUTH');userId=session.user.id;
      const [own,rows]=await Promise.all([getMyProfile(),listMyTimesheetsByYear(year,{withPayload:true})]);
      if(token!==revision||!active)return;if(own?.user_id!==userId)throw new Error('AUTH');
      const prepared=await Promise.all(personalYearRows(rows,year).map(row=>prepare(row,own)));
      if(token!==revision||!active)return;
      profile=own;stats=buildPersonalYearReview(prepared,year,profile);guard=createMoneyAccessGuard(profile);hidden=isMoneyProtectionEnabled(profile);loaded=true;render();
    }catch{if(token!==revision)return;status.textContent='Не удалось загрузить личные табели. Проверьте соединение и вход в аккаунт. Данные не изменены.';retry.hidden=false;}
  }
  select.addEventListener('change',()=>{const url=new URL(location.href);url.searchParams.set('year',select.value);history.replaceState(null,'',url);void load();});
  retry.addEventListener('click',()=>void load());
  supabase.auth?.onAuthStateChange?.((_event,session)=>{if(userId&&session?.user?.id!==userId){clear();userId='';status.textContent='Аккаунт изменился. Обновите страницу, чтобы увидеть свои итоги.';}});
  window.addEventListener('pagehide',clear);window.addEventListener('pageshow',event=>{if(event.persisted&&active)void load();});
  return {setActive(value){active=value;if(!active){clear();return;}if(!loaded)void load();},refresh(){if(active)void load();}};
}
