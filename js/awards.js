import { requireSession } from './auth.js';
import { getMyProfile,staffAwardsContext,staffAwardsCandidates,staffAwardsVote,staffAwardsMessages } from './db.js';
import { confirmDialog } from './modal.js';
import { safeAvatarUrl } from './features/safeAvatarUrl.js';
import { awardGroups,awardPeriodLabel,awardError,canChangeAward,normalizeAwardReason,MIN_AWARD_REASON,AWARD_REVEAL_MUSIC } from './features/awardsModel.js';
import { ANNUAL_AWARD_MUSIC } from './features/annualAwardTimeline.js';
import { awardDeadline,isAnnualAwardSeason } from './features/awardSchedule.js';

const $=id=>document.getElementById(id),demoMode=document.body.dataset.awardsMode==='demo';
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const drafts={month:{selected:'',reason:'',requestId:''},year:{selected:'',reason:'',requestId:''}},editing={month:false,year:false};
let kind='month',context=null,candidates=[],demo=null,busy=false,ready=false,revision=0,music=AWARD_REVEAL_MUSIC;
let musicBlob='',cleanupReveal=null;
let boundaryTimer=0,serverOffset=0;
let personalReview=null,personalImport=null;
const expandedDepartments=new Set();
const period=()=>context?.periods.find(p=>p.kind===kind);
const annualAvailable=()=>demoMode||isAnnualAwardSeason(Date.now()+serverOffset);
function syncAnnualTab(){
  $('tabYear').hidden=!annualAvailable();
  if(kind==='year'&&!annualAvailable())selectTab($('tabMonth'));
}
function error(text='') {$('awardsError').textContent=text;$('awardsError').hidden=!text||kind==='review';}
function saveDemo(){if(demo)try{localStorage.setItem('alvisa.awards.demo.v1',JSON.stringify(demo.state));}catch{}}
function updateDraft(){const d=drafts[kind];d.reason=$('awardsReason').value;d.requestId='';updateSubmit();}
function updateSubmit(){const p=period(),d=drafts[kind],count=[...normalizeAwardReason(d.reason)].length;
  $('awardsReasonCount').textContent=`${count} / ${MIN_AWARD_REASON} минимум`;
  $('awardsSubmit').disabled=busy||!context?.eligible||!canChangeAward(p)||!d.selected||count<MIN_AWARD_REASON||count>2000||d.selected===p?.own?.nominee_id;
}
function renderPeople(){
  const root=$('awardsCandidates');root.replaceChildren();const groups=awardGroups(candidates,$('awardsSearch').value);
  if(!groups.length){root.append(el('p','awards-status','Сотрудники не найдены.'));return;}
  for(const group of groups){const section=el('details','awards-department');section.dataset.department=group.people[0]?.department_key??group.name;section.open=expandedDepartments.has(section.dataset.department)||Boolean($('awardsSearch').value.trim());
    const summary=el('summary','',`${group.name} · ${group.people.length}`);
    summary.addEventListener('click',()=>{if(section.open)expandedDepartments.delete(section.dataset.department);else expandedDepartments.add(section.dataset.department);});
    section.append(summary);const people=el('div','awards-people');
    for(const person of group.people){const label=el('label','awards-person'),input=el('input');input.type='radio';input.name='nominee';input.value=person.user_id;
      input.checked=drafts[kind].selected===person.user_id;input.disabled=busy||!context?.eligible||!canChangeAward(period())||Boolean(period()?.own&&!editing[kind]);
      label.append(input);const image=safeAvatarUrl(person.avatar_url,person.user_id);
      if(image){const avatar=el('img');avatar.src=image;avatar.alt='';avatar.loading='lazy';label.append(avatar);}
      else label.append(el('span','awards-avatar',person.display_name.split(/\s+/).slice(0,2).map(s=>s[0]).join('')));
      const text=el('span');text.append(el('strong','',person.display_name),el('small','',person.position??''));label.append(text);
      input.addEventListener('change',()=>{drafts[kind].selected=person.user_id;drafts[kind].requestId='';renderSelection();
        if(matchMedia('(max-width:700px)').matches)$('awardsSelection').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      });people.append(label);
    }section.append(people);root.append(section);
  }
}
function renderSelection(){
  const p=period(),d=drafts[kind];$('awardsOwn').replaceChildren();
  if(p?.own){const own=el('div','awards-own');own.append(el('strong','',`Ваш голос: ${p.own.display_name}`),el('p','',p.own.reason));
    if(canChangeAward(p)&&!editing[kind]&&context.eligible){const change=el('button','awards-button','Изменить голос · 1 раз');change.type='button';
      change.addEventListener('click',()=>{editing[kind]=true;renderSelection();renderPeople();});own.append(change);}
    else if(!canChangeAward(p))own.append(el('p','awards-status',p.closed?'Голосование завершено.':kind==='year'?'Годовой голос зафиксирован.':'Лимит изменения голоса использован.'));
    $('awardsOwn').append(own);
  }
  $('awardsVoteForm').hidden=Boolean(p?.closed||p?.own&&!editing[kind])||!context?.eligible;
  const selected=candidates.find(p=>p.user_id===d.selected);$('awardsSelected').textContent=selected?.display_name??'Выберите сотрудника';
  $('awardsReason').value=d.reason;
  $('awardsRule').textContent=kind==='year'?'После подтверждения годовой голос изменить нельзя.':'После первого голосования можно один раз выбрать другого сотрудника.';
  $('awardsSubmit').textContent=p?.own?'Подтвердить замену':'Отдать голос';updateSubmit();
}
function renderResult(){const root=$('awardsResult'),r=period()?.previous_result;root.replaceChildren();
  if(!r){root.append(el('h2','', 'Итоги'),el('p','',demoMode?'Завершите тестовое голосование для объявления победителя.':'Итоги пока не опубликованы.'));return;}
  root.append(el('h2','',`Итоги · ${awardPeriodLabel(r.kind,r.period_start)}`));
  if(!r.winners?.length){root.append(el('p','','В этом периоде не было голосов. Победитель не выбран.'));return;}
  if(r.kind==='year')root.append(el('p','','Голосование завершено. Команда сделала свой выбор.'));
  root.append(el('p','',`Принято голосов: ${r.total_votes}.`));
  const reveal=el('button','awards-button awards-primary',r.kind==='month'?'Экран поздравления':'Объявление победителя');reveal.type='button';
  reveal.addEventListener('click',async()=>{reveal.disabled=true;
    try {
      if(r.kind==='year'){
        const {openAnnualAwardReveal}=await import('./features/annualAwardReveal.js?v=20261218-1');cleanupReveal?.();
        cleanupReveal=openAnnualAwardReveal(r,{music:music||ANNUAL_AWARD_MUSIC,departments:candidates.map(p=>p.department_name),loadMessages:()=>demo?Promise.resolve(demo.messages('year')):staffAwardsMessages('year',r.period_start)});
      }else{
        const {openAwardReveal}=await import('./features/awardReveal.js');cleanupReveal?.();
        const {MONTHLY_AWARD_MUSIC}=await import('./features/monthlyAwardMusic.js');
        cleanupReveal=openAwardReveal(r,{music:music||MONTHLY_AWARD_MUSIC,musicSync:true,loadMessages:()=>demo?Promise.resolve(demo.messages('month')):staffAwardsMessages('month',r.period_start)});
      }
    }
    catch {error('Не удалось открыть поздравление. Результаты голосования сохранены.');}
    finally{reveal.disabled=false;}
  });root.append(reveal);
}
function render(){syncAnnualTab();const p=period();if(!p)return;
  const deadline=p.reveal_at?Date.parse(p.reveal_at):awardDeadline(kind,p.period_start);
  $('awardsPeriod').textContent=`${awardPeriodLabel(kind,p.period_start)} · ${p.closed?'Итоги объявлены':'Объявление'} ${new Date(deadline).toLocaleString('ru-RU',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'})} МСК`;
  $('awardsStatus').textContent=p.closed||demo?.state.closed?'Голосование завершено.':context.eligible?'':'Для участия необходимо быть добавленным в отдел.';
  $('awardsPanel').setAttribute('aria-labelledby',kind==='month'?'tabMonth':'tabYear');
  $('awardsPrivacy').textContent='Имена голосующих скрыты. Новые обоснования победителей месяца и года будут показаны анонимно после подведения итогов. Не подписывайте текст, если хотите сохранить анонимность.';
  for(const tab of document.querySelectorAll('[data-kind]')){const active=tab.dataset.kind===kind;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;}
  renderPeople();renderSelection();renderResult();scheduleBoundary();
}
function scheduleBoundary(){
  clearTimeout(boundaryTimer);if(demo||!context||document.hidden)return;
  const next=Math.min(...context.periods.map(p=>p.closed?Date.parse(p.period_end+'T00:00:00+03:00'):Date.parse(p.reveal_at)));
  if(Number.isFinite(next))boundaryTimer=setTimeout(()=>void load(),Math.max(100,Math.min(2147483647,next-(Date.now()+serverOffset)+100)));
}
async function load(){const ownRevision=++revision;$('awardsRefresh').disabled=true;
  try {const [next,people]=demo?[demo.context(),(await import('./features/awardsDemo.js')).demoCandidates]:await Promise.all([staffAwardsContext(),staffAwardsCandidates()]);
    if(ownRevision!==revision)return;
    for(const k of ['month','year'])if(context?.periods.find(p=>p.kind===k)?.period_start!==next.periods.find(p=>p.kind===k)?.period_start){drafts[k]={selected:'',reason:'',requestId:''};editing[k]=false;}
    context=next;serverOffset=next.server_now?Date.parse(next.server_now)-Date.now():0;candidates=people;ready=true;error();render();
  }catch(e){error(awardError(e));}finally{if(ownRevision===revision)$('awardsRefresh').disabled=false;}
}
$('awardsVoteForm').addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!ready||$('awardsSubmit').disabled)return;
  if(kind==='year'&&!annualAvailable()){syncAnnualTab();return;}
  const voteKind=kind,p=period(),d=drafts[kind],nominee=candidates.find(p=>p.user_id===d.selected),reason=normalizeAwardReason(d.reason);
  if(!nominee)return;busy=true;updateSubmit();
  try {const confirmed=await confirmDialog({title:p.own?'Изменить голос?':'Подтвердить голос?',message:`${nominee.display_name} · ${awardPeriodLabel(voteKind,p.period_start)}`,
      note:`${voteKind==='year'?'Годовой голос изменить нельзя.':p.own?'Это единственная замена голоса в этом месяце.':'После отправки разрешена одна замена сотрудника.'} Если сотрудник победит, ваше обоснование будет показано анонимно на экране поздравления.`,confirmText:p.own?'Изменить голос':'Проголосовать'});
    if(!confirmed)return;
    d.requestId ||= crypto.randomUUID();
    let savedOwn;
    if(demo){demo.vote(voteKind,p.period_start,nominee.user_id,reason,d.requestId);savedOwn=demo.state.votes[voteKind];saveDemo();}
    else savedOwn=await staffAwardsVote(voteKind,p.period_start,nominee.user_id,reason,d.requestId);
    p.own=savedOwn;editing[voteKind]=false;
    drafts[voteKind]={selected:'',reason:'',requestId:''};render();$('awardsStatus').textContent='Ваш голос принят.';
  }catch(e){error(awardError(e));}finally{busy=false;renderPeople();updateSubmit();}
});
$('awardsReason').addEventListener('input',updateDraft);$('awardsSearch').addEventListener('input',()=>{if(ready)renderPeople();});
$('awardsRefresh').addEventListener('click',()=>{if(!busy){if(kind==='review')personalReview?.refresh();else void load();}});
function selectTab(tab){
  if(busy)return;if(tab.dataset.kind==='year'&&!annualAvailable())tab=$('tabMonth');kind=tab.dataset.kind;const personal=kind==='review';
  for(const id of ['awardsPanel','awardsResult','awardsPeriod','awardsStatus','awardsError'])$(id).hidden=personal||(id==='awardsError'&&!$(id).textContent);
  $('personalYearPanel').hidden=!personal;
  for(const button of document.querySelectorAll('[data-kind]')){const active=button===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  personalReview?.setActive(personal);
  if(personal&&!personalReview){
    $('personalYearPanel').textContent='Загружаю итоги…';
    personalImport??=import('./features/personalYearReview.js');
    void personalImport.then(({createPersonalYearReview})=>{personalReview??=createPersonalYearReview($('personalYearPanel'));personalReview.setActive(kind==='review');})
      .catch(()=>{personalImport=null;$('personalYearPanel').textContent='Не удалось загрузить итоги. Попробуйте открыть вкладку ещё раз.';});
  }
  if(!personal&&ready)render();
  const url=new URL(location.href);if(personal)url.searchParams.set('tab','review');else url.searchParams.delete('tab');history.replaceState(null,'',url);tab.focus();
}
for(const tab of document.querySelectorAll('[data-kind]')){tab.addEventListener('click',()=>selectTab(tab));tab.addEventListener('keydown',e=>{
  if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();const tabs=[...document.querySelectorAll('[data-kind]')].filter(t=>!t.hidden),index=tabs.indexOf(tab);selectTab(tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(index+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length]);}
});}
async function init(){try{await requireSession();}catch{location.href=`login.html?next=${demoMode?'awards-lab.html':'awards.html'}`;return;}
  if(!demoMode){
    const profile=await getMyProfile();
    const propose=el('button','awards-button awards-propose','Предложить кандидата');propose.type='button';
    $('awardsCandidates').before(propose);
    let proposalsOpening=false;
    async function openProposals(owner=false){
      if(proposalsOpening)return;proposalsOpening=true;
      try {const {openAwardProposals}=await import('./features/awardProposals.js');await openAwardProposals({owner,userId:profile?.user_id,onApproved:load});}
      catch {error('Не удалось открыть предложения. Попробуйте ещё раз.');}
      finally{proposalsOpening=false;}
    }
    propose.addEventListener('click',()=>void openProposals());
    if(profile?.role==='owner'){
      const review=el('button','awards-button','Предложения кандидатов');review.type='button';
      const actions=el('div','awards-heading-actions');actions.append($('awardsRefresh'),review);document.querySelector('.awards-heading').append(actions);review.addEventListener('click',()=>void openProposals(true));
      if(new URL(location.href).searchParams.get('proposals')==='1')void openProposals(true);
    }
  }
  if(demoMode){const profile=await getMyProfile();if(profile?.role!=='owner'){location.href='awards.html';return;}
    const {createAwardsDemo}=await import('./features/awardsDemo.js');let saved=null;try{saved=JSON.parse(localStorage.getItem('alvisa.awards.demo.v1'));}catch{}
    demo=createAwardsDemo(saved);
    for(const [id,key] of [['demoClosed','closed'],['demoTie','tie'],['demoEmpty','empty']]){$(id).checked=demo.state[key];$(id).addEventListener('change',()=>{demo.state[key]=$(id).checked;saveDemo();void load();});}
    $('demoReset').addEventListener('click',()=>{demo.reset();expandedDepartments.clear();for(const id of ['demoClosed','demoTie','demoEmpty'])$(id).checked=false;
      for(const k of ['month','year']){drafts[k]={selected:'',reason:'',requestId:''};editing[k]=false;}saveDemo();void load();});
    $('demoNext').addEventListener('click',()=>{demo.nextMonth();$('demoClosed').checked=false;drafts.month={selected:'',reason:'',requestId:''};editing.month=false;saveDemo();void load();});
    $('demoMusic').addEventListener('change',e=>{const file=e.target.files[0];if(musicBlob)URL.revokeObjectURL(musicBlob);musicBlob=file?URL.createObjectURL(file):'';music=musicBlob||AWARD_REVEAL_MUSIC;});
    window.addEventListener('pagehide',()=>{cleanupReveal?.();if(musicBlob)URL.revokeObjectURL(musicBlob);});
  }
  if(new URL(location.href).searchParams.get('tab')==='review')selectTab($('tabMyYear'));
  else if(new URL(location.href).searchParams.get('tab')==='year')selectTab($('tabYear'));
  syncAnnualTab();await load();
}
void init().catch(e=>error(awardError(e)));
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(boundaryTimer);else {syncAnnualTab();scheduleBoundary();}});
window.addEventListener('pagehide',()=>{clearTimeout(boundaryTimer);cleanupReveal?.();});
