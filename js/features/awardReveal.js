import { appendAwardPortrait } from './awardPortrait.js';
import { awardPeriodLabel } from './awardsModel.js';
import { monthlyMessageFrame } from './monthlyAwardMessages.js';
import { createAnnualPlayback } from './annualAwardPlayback.js';
import { createAnnualAwardAudio } from './annualAwardAudio.js';
import { createBassPulse,MONTHLY_REVEAL_AT } from './monthlyAwardMusic.js';

const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
export function openAwardReveal(result,{music='',loadMessages=null,musicSync=false}={}) {
  if (!result?.winners?.length) return;
  document.querySelector('.award-reveal')?.dispatchEvent(new Event('award-close'));
  const dialog=el('dialog','award-reveal'); dialog.setAttribute('aria-label','Победители голосования');
  const monthly=result.kind==='month';if(monthly)dialog.classList.add('award-monthly');
  musicSync=monthly&&musicSync;dialog.dataset.musicSync=String(musicSync);
  const bg=el('img','award-reveal-background');bg.src='images/alvisa-home-production.webp';bg.alt='';
  const canvas=el('canvas','award-confetti');canvas.setAttribute('aria-hidden','true');
  const curtainLeft=el('div','award-curtain award-curtain-left'),curtainRight=el('div','award-curtain award-curtain-right');
  const close=el('button','award-close','Закрыть');close.type='button';
  const intro=el('div','award-intro','Спасибо за вашу работу');
  const content=el('div','award-reveal-content');
  content.append(el('p','award-reveal-period',awardPeriodLabel(result.kind,result.period_start)),
    el('h2','award-reveal-title',result.winners.length>1?'Победители':result.kind==='year'?'Сотрудник года':'Сотрудник месяца'));
  const winners=el('div','award-winners'),portraits=[];
  for (const winner of result.winners) {
    const person=el('div','award-winner');
    portraits.push(appendAwardPortrait(person,winner,'award-winner-avatar','award-winner-monogram'));
    person.append(el('h3','award-winner-name',winner.display_name),el('p','award-winner-department',winner.department_name));
    winners.append(person);
  }
  const note=el('p','award-reveal-note',result.winners.length>1?'Равенство голосов · общая победа':'Спасибо за вашу работу');
  const status=el('p','award-reveal-status');status.setAttribute('role','status');
  const messagesBox=el('figure','award-monthly-messages');
  const messageText=el('blockquote','award-monthly-message','Загружаем слова коллег…'),messageName=el('figcaption','award-monthly-message-name');
  messagesBox.append(messageText,messageName);
  content.append(winners,note,status);if(monthly)content.append(messagesBox);
  const loader=el('div','award-loading'),loadingText=el('p','','Подготавливаем поздравление…'),resume=el('button','award-resume','Продолжить');loadingText.setAttribute('role','status');resume.type='button';resume.hidden=true;loader.append(loadingText,resume);
  dialog.append(bg,canvas);if(!monthly)dialog.append(curtainLeft,curtainRight);dialog.append(intro,content,loader,close);dialog.dataset.ready='false';
  const overflow=document.body.style.overflow;document.body.style.overflow='hidden';document.body.append(dialog);dialog.showModal();close.focus();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let start=0,prepared=false;const context=canvas.getContext('2d');
  let frame=0,textTimer=0,ended=false,claimed=false,messages=[],lastMessage=-1,messageEpoch=0,hiddenAt=0,hiddenDuration=0;
  const audio=music&&!musicSync?new Audio(music):null,bassPulse=createBassPulse();
  const assets=()=>Promise.all([document.fonts?.ready,bg.decode().catch(()=>{}),...portraits]);
  const claim=()=>{if(!claimed){claimed=true;window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:true}}));}};
  const playback=musicSync?createAnnualPlayback({url:music,assets,makeAudio:(url,options)=>createAnnualAwardAudio(url,{...options,minimumMs:MONTHLY_REVEAL_AT+500,analyseBass:true}),
    onStatus:text=>{loadingText.textContent=text;},onChange:state=>{
      if(ended)return;dialog.dataset.playback=state;loader.hidden=state==='playing';resume.hidden=!['paused','error','ready'].includes(state);
      resume.textContent=state==='error'?'Повторить загрузку':'Продолжить';
      if(state==='playing'){prepared=true;dialog.dataset.ready='true';claim();wake();}else{cancelAnimationFrame(frame);clearTimeout(textTimer);}
    }}) :null;
  resume.addEventListener('click',()=>{if(playback?.state==='error')void playback.prepare();else void playback?.resume();});
  function resize() {const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(innerWidth*dpr);canvas.height=Math.round(innerHeight*dpr);context?.setTransform(dpr,0,0,dpr,0,0);}
  resize();
  const particles=Array.from({length:innerWidth<700?64:120},()=>({x:Math.random(),y:Math.random(),speed:.07+Math.random()*.12,angle:Math.random()*6.28,color:['#dfc48d','#a42a51','#f1eee8'][Math.floor(Math.random()*3)]}));
  function paint(time) {
    frame=0;textTimer=0;if(ended||document.hidden||!prepared||playback&&playback.state!=='playing')return;
    const seconds=playback?playback.currentMs/1000:(time-start-(monthly?hiddenDuration:0))/1000;
    const visible=musicSync?seconds*1000>=MONTHLY_REVEAL_AT:reduced.matches||seconds>=(monthly?1.6:4.2);
    dialog.dataset.musicTime=String(seconds);dialog.dataset.phase=String(musicSync?visible?3:seconds<11.4?0:2:reduced.matches?3:monthly?seconds<.9?0:seconds<1.6?2:3:seconds<1.6?0:seconds<3.2?1:seconds<4.2?2:3);
    const title=musicSync?seconds<4?'Спасибо за вашу работу':seconds<8?'Выбор команды':'Сотрудник месяца':seconds>=1.6?'Выбор команды':'Спасибо за вашу работу';
    if(intro.textContent!==title)intro.textContent=title;
    if(musicSync&&!reduced.matches){const pulse=bassPulse(playback.bassEnergy,seconds*1000,visible);dialog.style.setProperty('--bass-x',`${Math.sin(seconds*59)*pulse*6}px`);dialog.style.setProperty('--bass-y',`${Math.cos(seconds*47)*pulse*3}px`);dialog.style.setProperty('--bass-scale',String(1+pulse*.014));
      intro.style.transform=`translateY(${Math.sin(seconds)*7}px) scale(${1+Math.sin(seconds*.7)*.025})`;
    }
    context?.clearRect(0,0,innerWidth,innerHeight);
    if(context&&!reduced.matches&&(monthly||seconds>=3.2&&seconds<12)) {
      context.globalAlpha=musicSync&&!visible?.25:1;
      for(const p of particles){const y=((p.y+(seconds-(monthly?0:3.2))*p.speed)%1)*innerHeight;
        context.save();context.translate(p.x*innerWidth+Math.sin(seconds+p.angle)*22,y);context.rotate(seconds+p.angle);context.fillStyle=p.color;context.fillRect(-3,-7,6,14);context.restore();}
      context.globalAlpha=1;
      if(musicSync&&!visible){const r=Math.min(innerWidth*.36,innerHeight*.24),a=seconds/12*Math.PI*2;context.strokeStyle='#c6a15b';context.lineWidth=1;context.beginPath();context.ellipse(innerWidth/2,innerHeight/2,r,r*.75,0,a,a+Math.PI*.65);context.stroke();}
    }
    if(musicSync)messagesBox.hidden=!visible;
    const message=monthly&&(!musicSync||visible)?monthlyMessageFrame(messages,musicSync?seconds*1000-MONTHLY_REVEAL_AT:seconds*1000-messageEpoch,reduced.matches):null;
    if(message){if(lastMessage!==message.index){messageText.textContent=message.message.text;messageName.textContent=result.winners.length>1?message.message.nominee_name:'';messagesBox.scrollTop=0;lastMessage=message.index;}
      messagesBox.style.opacity=String(message.opacity);}
    if(!reduced.matches&&(monthly||seconds<12))frame=requestAnimationFrame(paint);
    else if(monthly&&message)textTimer=setTimeout(()=>paint(performance.now()),message.nextIn+1);
    else if(musicSync&&!visible)textTimer=setTimeout(wake,Math.min(150,MONTHLY_REVEAL_AT-seconds*1000));
  }
  function wake(){cancelAnimationFrame(frame);clearTimeout(textTimer);if(!ended&&!document.hidden)paint(performance.now());}
  const visibility=()=>{playback?.visibility();if(document.hidden){hiddenAt=performance.now();cancelAnimationFrame(frame);clearTimeout(textTimer);frame=0;audio?.pause();}else{if(hiddenAt){hiddenDuration+=performance.now()-hiddenAt;hiddenAt=0;}if(audio&&prepared&&!ended)audio.play().catch(()=>{});wake();}};
  function cleanup() {
    if(ended)return;ended=true;cancelAnimationFrame(frame);clearTimeout(textTimer);audio?.pause();playback?.close();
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
    const now=performance.now();messageEpoch=prepared?now-start-hiddenDuration-(hiddenAt?now-hiddenAt:0):0;
    if(!messages.length)messageText.textContent='Публичных обоснований пока нет. Спасибо за вашу работу!';
    wake();
  }).catch(()=>{if(!ended)messageText.textContent='Не удалось загрузить обоснования. Закройте поздравление и попробуйте ещё раз.';});
  if(playback)void playback.prepare();else assets().then(()=>{
    if(ended)return;start=performance.now();prepared=true;hiddenDuration=0;hiddenAt=document.hidden?start:0;loader.hidden=true;dialog.dataset.ready='true';
    if(audio){audio.volume=.55;window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:true}}));claimed=true;
      if(!document.hidden)audio.play().catch(()=>{if(!ended)status.textContent='Музыка недоступна. Поздравление продолжается без звука.';});}
    wake();
  });return cleanup;
}
