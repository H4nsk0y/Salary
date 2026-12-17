import { safeAvatarUrl } from './safeAvatarUrl.js';
import { awardPeriodLabel } from './awardsModel.js';
import { monthlyMessageFrame } from './monthlyAwardMessages.js';

const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
export function openAwardReveal(result,{music='',loadMessages=null}={}) {
  if (!result?.winners?.length) return;
  document.querySelector('.award-reveal')?.dispatchEvent(new Event('award-close'));
  const dialog=el('dialog','award-reveal'); dialog.setAttribute('aria-label','Победители голосования');
  const monthly=result.kind==='month';if(monthly)dialog.classList.add('award-monthly');
  const bg=el('img','award-reveal-background');bg.src='images/alvisa-home-production.webp';bg.alt='';
  const canvas=el('canvas','award-confetti');canvas.setAttribute('aria-hidden','true');
  const curtainLeft=el('div','award-curtain award-curtain-left'),curtainRight=el('div','award-curtain award-curtain-right');
  const close=el('button','award-close','Закрыть');close.type='button';
  const intro=el('div','award-intro','Спасибо за вашу работу');
  const content=el('div','award-reveal-content');
  content.append(el('p','award-reveal-period',awardPeriodLabel(result.kind,result.period_start)),
    el('h2','award-reveal-title',result.winners.length>1?'Победители':result.kind==='year'?'Сотрудник года':'Сотрудник месяца'));
  const winners=el('div','award-winners');
  for (const winner of result.winners) {
    const person=el('div','award-winner');
    const url=safeAvatarUrl(winner.avatar_url,winner.user_id);
    if(url) {const image=el('img','award-winner-avatar');image.src=url;image.alt='';person.append(image);}
    person.append(el('h3','award-winner-name',winner.display_name),el('p','award-winner-department',winner.department_name));
    winners.append(person);
  }
  const note=el('p','award-reveal-note',result.winners.length>1?'Равенство голосов · общая победа':'Спасибо за вашу работу');
  const status=el('p','award-reveal-status');status.setAttribute('role','status');
  const messagesBox=el('figure','award-monthly-messages');
  const messageText=el('blockquote','award-monthly-message','Загружаем слова коллег…'),messageName=el('figcaption','award-monthly-message-name');
  messagesBox.append(messageText,messageName);
  content.append(winners,note,status);if(monthly)content.append(messagesBox);
  dialog.append(bg,canvas);if(!monthly)dialog.append(curtainLeft,curtainRight,intro);dialog.append(content,close);
  const overflow=document.body.style.overflow;document.body.style.overflow='hidden';document.body.append(dialog);dialog.showModal();close.focus();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const start=performance.now(),context=canvas.getContext('2d');
  let frame=0,textTimer=0,ended=false,claimed=false,messages=[],lastMessage=-1,messageEpoch=0,hiddenAt=0,hiddenDuration=0;
  const audio=music?new Audio(music):null;
  if(audio) {audio.volume=.55;window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:true}}));claimed=true;
    audio.play().catch(()=>{status.textContent='Музыка недоступна. Поздравление продолжается без звука.';});}
  function resize() {const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);context?.setTransform(dpr,0,0,dpr,0,0);}
  resize();
  const particles=Array.from({length:innerWidth<700?64:120},()=>({x:Math.random(),y:Math.random(),speed:.07+Math.random()*.12,angle:Math.random()*6.28,color:['#dfc48d','#a42a51','#f1eee8'][Math.floor(Math.random()*3)]}));
  function paint(time) {
    frame=0;textTimer=0;if(ended||document.hidden)return;
    const seconds=(time-start-(monthly?hiddenDuration:0))/1000;
    dialog.dataset.phase=String(monthly||reduced.matches?3:seconds<1.6?0:seconds<3.2?1:seconds<4.2?2:3);
    if(seconds>=1.6&&intro.textContent!=='Выбор команды')intro.textContent='Выбор команды';
    context?.clearRect(0,0,innerWidth,innerHeight);
    if(context&&!reduced.matches&&(monthly||seconds>=3.2&&seconds<12)) {
      for(const p of particles){const y=((p.y+(seconds-(monthly?0:3.2))*p.speed)%1)*innerHeight;
        context.save();context.translate(p.x*innerWidth+Math.sin(seconds+p.angle)*22,y);context.rotate(seconds+p.angle);context.fillStyle=p.color;context.fillRect(-3,-7,6,14);context.restore();}
    }
    const message=monthly?monthlyMessageFrame(messages,seconds*1000-messageEpoch,reduced.matches):null;
    if(message){if(lastMessage!==message.index){messageText.textContent=message.message.text;messageName.textContent=result.winners.length>1?message.message.nominee_name:'';messagesBox.scrollTop=0;lastMessage=message.index;}
      messagesBox.style.opacity=String(message.opacity);}
    if(!reduced.matches&&(monthly||seconds<12))frame=requestAnimationFrame(paint);
    else if(monthly&&message)textTimer=setTimeout(()=>paint(performance.now()),message.nextIn+1);
  }
  function wake(){cancelAnimationFrame(frame);clearTimeout(textTimer);if(!ended&&!document.hidden)paint(performance.now());}
  const visibility=()=>{if(document.hidden){hiddenAt=performance.now();cancelAnimationFrame(frame);clearTimeout(textTimer);frame=0;audio?.pause();}else{if(hiddenAt){hiddenDuration+=performance.now()-hiddenAt;hiddenAt=0;}if(audio&&!ended)audio.play().catch(()=>{});wake();}};
  function cleanup() {
    if(ended)return;ended=true;cancelAnimationFrame(frame);clearTimeout(textTimer);audio?.pause();
    if(audio){audio.removeAttribute('src');audio.load();}
    if(claimed)window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:false}}));
    document.removeEventListener('visibilitychange',visibility);window.removeEventListener('resize',resize);window.removeEventListener('pagehide',cleanup);
    reduced.removeEventListener('change',wake);
    dialog.close();dialog.remove();document.body.style.overflow=overflow;
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();cleanup();});dialog.addEventListener('award-close',cleanup);close.addEventListener('click',cleanup);
  document.addEventListener('visibilitychange',visibility);window.addEventListener('resize',resize);window.addEventListener('pagehide',cleanup);
  reduced.addEventListener('change',wake);
  if(monthly)Promise.resolve().then(()=>loadMessages?.()??[]).then(rows=>{
    if(ended)return;messages=rows.filter(m=>typeof m.text==='string'&&m.text.trim());lastMessage=-1;
    const now=performance.now();messageEpoch=now-start-hiddenDuration-(hiddenAt?now-hiddenAt:0);
    if(!messages.length)messageText.textContent='Публичных обоснований пока нет. Спасибо за вашу работу!';
    wake();
  }).catch(()=>{if(!ended)messageText.textContent='Не удалось загрузить обоснования. Закройте поздравление и попробуйте ещё раз.';});
  paint(performance.now());return cleanup;
}
