import { appendAwardPortrait } from './awardPortrait.js';
import { monthlyMessageFrame } from './monthlyAwardMessages.js';
import { annualAwardFrame,ANNUAL_AWARD_MUSIC,ANNUAL_REVEAL_AT } from './annualAwardTimeline.js';
import { createAnnualPlayback } from './annualAwardPlayback.js';
import { drawAnnualAwardVisuals } from './annualAwardVisuals.js';

const element=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];

export function openAnnualAwardReveal(result,{music=ANNUAL_AWARD_MUSIC,departments=[],loadMessages=null}={}) {
  const contenders=result?.winners;
  if(!contenders?.length)return;
  const tied=contenders.length>1;
  // Draw only for this opening. Replaying the same ceremony keeps the same person.
  const person=contenders[tied?Math.floor(Math.random()*contenders.length):0];
  const canMatchMessages=!tied||contenders.filter(w=>w.display_name===person.display_name).length===1;
  document.querySelector('.award-reveal')?.dispatchEvent(new Event('award-close'));
  const year=String(result.period_start).slice(0,4),dialog=element('dialog','award-reveal annual-award');
  dialog.setAttribute('aria-label','Сотрудник года — объявление победителя');
  const background=element('img','annual-background');background.src='images/alvisa-home-production.webp';background.alt='';
  const canvas=element('canvas','annual-canvas');canvas.setAttribute('aria-hidden','true');
  const brand=element('div','annual-brand','ALVISA SALARY');
  const sequence=element('div','annual-sequence');sequence.setAttribute('aria-hidden','true');
  const monthScene=element('section','annual-month-scene');
  const monthTitle=element('h2','annual-chapter-title','12 месяцев одной команды');
  const monthName=element('div','annual-month-name',months[0]),rail=element('div','annual-month-rail');
  const monthMarks=months.map((name,i)=>{const n=element('span','',String(i+1).padStart(2,'0'));n.title=name;rail.append(n);return n;});
  monthScene.append(monthTitle,monthName,rail);
  const departmentScene=element('section','annual-department-scene');departmentScene.append(element('h2','annual-chapter-title','Каждый отдел. Одна команда.'));
  const names=[...new Set(departments.filter(Boolean))];if(!names.length)names.push(...new Set(result.winners.map(w=>w.department_name).filter(Boolean)));
  const departmentGrid=element('div','annual-departments');
  const labels=names.map((name,i)=>{const n=element('span','annual-department',name);n.style.setProperty('--order',i);departmentGrid.append(n);return n;});
  departmentScene.append(departmentGrid);
  const valuesScene=element('section','annual-values-scene');valuesScene.append(element('h2','annual-chapter-title','Что делает нас командой'));
  const valueWord=element('div','annual-value-word','Точность');valuesScene.append(valueWord);
  const assemblyCaption=element('div','annual-assembly-caption','Год, который мы сделали вместе');
  const pauseCaption=element('div','annual-pause-caption','Выбор команды');
  sequence.append(monthScene,departmentScene,valuesScene,assemblyCaption,pauseCaption);
  const finale=element('section','annual-finale');finale.setAttribute('aria-label','Результат голосования');finale.hidden=true;
  finale.append(element('p','annual-final-year',year),element('h2','annual-final-title','Сотрудник года'));
  const winners=element('div','annual-winners'),winner=element('div','annual-winner');
  const portrait=appendAwardPortrait(winner,person,'annual-avatar','annual-monogram');
  winner.append(element('h3','annual-winner-name',person.display_name),element('p','annual-winner-department',person.department_name));winners.append(winner);
  finale.append(winners,element('p','annual-thanks',tied?'По жребию среди лидеров голосования.':'Спасибо за вклад в нашу команду.'));
  const messagesBox=element('figure','annual-messages'),messageText=element('blockquote','');messagesBox.append(messageText);messagesBox.hidden=true;
  const close=element('button','award-close','Закрыть');close.type='button';
  const replay=element('button','annual-replay','Посмотреть ещё раз');replay.type='button';replay.hidden=true;
  const status=element('div','annual-audio-status');status.setAttribute('role','status');
  const loader=element('section','annual-loading'),loadingTitle=element('h2','annual-chapter-title','Готовим церемонию'),loadingText=element('p','annual-loading-text','Загружаем музыку…');
  const startButton=element('button','annual-start','Продолжить');startButton.type='button';startButton.hidden=true;
  loadingText.setAttribute('role','status');loader.append(loadingTitle,loadingText,startButton);
  dialog.append(background,canvas,brand,sequence,finale,messagesBox,replay,status,loader,close);
  const previous=document.activeElement,overflow=document.body.style.overflow;document.body.style.overflow='hidden';document.body.append(dialog);dialog.showModal();close.focus();
  const ctx=canvas.getContext('2d'),reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,tickTimer=0,ended=false,claimed=false,chapter='',width=0,height=0,targets=[],anchors=[];
  let messages=[],lastMessage=-1;
  const particles=Array.from({length:innerWidth<700?650:1000},()=>({x:Math.random(),y:Math.random(),spin:Math.random()*6.28,speed:.07+Math.random()*.1}));
  const playback=createAnnualPlayback({url:music,assets:async()=>{
    await Promise.all([document.fonts?.ready,background.decode?.().catch(()=>{}),portrait]);resize();
  },onStatus:text=>{loadingText.textContent=text;},onChange:state=>{
    if(ended)return;dialog.dataset.playback=state;
    loader.hidden=state==='playing';startButton.hidden=!['paused','error','ready'].includes(state);
    loadingTitle.textContent=state==='loading'?'Готовим церемонию':state==='error'?'Не удалось подготовить музыку':'Церемония на паузе';
    startButton.textContent=state==='error'?'Повторить загрузку':'Продолжить';
    if(state==='playing'){if(music&&!claimed){claimed=true;window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:true}}));}wake();}
    else {cancelAnimationFrame(frame);clearTimeout(tickTimer);}
  }});
  function resize(){
    width=innerWidth;height=innerHeight;const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx?.setTransform(dpr,0,0,dpr,0,0);
    const sample=document.createElement('canvas');sample.width=Math.round(width);sample.height=Math.round(height);const ink=sample.getContext('2d');targets=[];
    if(ink){ink.font=`${width<700?112:240}px Anticva,Georgia,serif`;ink.textAlign='center';ink.textBaseline='middle';ink.fillText(year,width/2,height/2,width*.84);
      const pixels=ink.getImageData(0,0,sample.width,sample.height).data,step=width<700?5:7;
      for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step)if(pixels[(y*sample.width+x)*4+3]>100)targets.push({x,y});
    }
    for(let i=targets.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[targets[i],targets[j]]=[targets[j],targets[i]];}
    anchors=labels.map(label=>{const box=label.getBoundingClientRect();return {x:box.x+box.width/2,y:box.y+box.height/2};});
    labels.forEach((label,i)=>{label.style.setProperty('--dx',`${width/2-anchors[i].x}px`);label.style.setProperty('--dy',`${height/2-anchors[i].y}px`);});
    fitValue();
  }
  function fitValue(){
    if(!ctx)return;valueWord.style.removeProperty('font-size');
    const font=getComputedStyle(valueWord),parent=getComputedStyle(valuesScene);
    const available=valuesScene.clientWidth-parseFloat(parent.paddingLeft)-parseFloat(parent.paddingRight);
    ctx.save();ctx.font=`${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    const measured=ctx.measureText(valueWord.textContent).width;ctx.restore();
    if(measured>0)valueWord.style.fontSize=`${Math.floor(parseFloat(font.fontSize)*Math.min(1,available*.94/measured))}px`;
  }
  function paint(time){
    frame=0;tickTimer=0;if(ended||document.hidden||playback.state!=='playing')return;
    const elapsed=playback.currentMs,state=annualAwardFrame(elapsed,reduced.matches&&!playback.hasAudio);
    dialog.dataset.musicTime=String(elapsed/1000);dialog.style.setProperty('--energy',state.energy);dialog.style.setProperty('--assembly',state.assembly);
    if(chapter!==state.chapter){chapter=state.chapter;dialog.dataset.chapter=chapter;dialog.dataset.phase=chapter==='winner'?'3':'0';finale.hidden=chapter!=='winner';replay.hidden=chapter!=='winner';}
    const message=chapter==='winner'?monthlyMessageFrame(messages,state.reveal*1000,reduced.matches):null;
    messagesBox.hidden=!message;
    if(message){if(lastMessage!==message.index){messageText.textContent=message.message.text;messagesBox.scrollTop=0;lastMessage=message.index;}
      messagesBox.style.opacity=String(message.opacity);}
    if(monthName.textContent!==months[state.month])monthName.textContent=months[state.month];
    const value=['Точность','Поддержка','Ответственность'][state.value];if(valueWord.textContent!==value){valueWord.textContent=value;fitValue();}
    if(!reduced.matches){
      const monthProgress=(elapsed%1000)/1000,valueProgress=((elapsed-20000)%2000)/2000;
      monthName.style.opacity=String(Math.min(1,monthProgress*7,(1-monthProgress)*7));
      monthName.style.transform=`translateY(calc(-50% + ${(1-monthProgress)*18}px))`;
      valueWord.style.opacity=String(Math.min(1,valueProgress*6,(1-valueProgress)*6));
      valueWord.style.transform=`translateY(${(1-valueProgress)*28}px) scale(${.94+valueProgress*.09})`;
    }
    assemblyCaption.textContent=chapter==='flight'?'Из ежедневной работы — в общий результат':'Год, который мы сделали вместе';
    const departmentIndex=Math.min(labels.length-1,Math.floor(Math.max(0,elapsed-12000)/8000*labels.length));
    labels.forEach((label,i)=>{label.dataset.active=String(i===departmentIndex);if(chapter==='departments'&&!reduced.matches){
      const p=Math.max(0,Math.min(1,(elapsed-12000)/8000*labels.length-i));
      label.style.opacity=String(.25+.75*p);label.style.transform=`translateY(${(1-p)*24}px)`;
    }else{label.style.removeProperty('opacity');label.style.removeProperty('transform');}});
    monthMarks.forEach((mark,i)=>{mark.dataset.passed=String(i<=state.month);});
    ctx?.clearRect(0,0,width,height);
    if(ctx&&!reduced.matches&&!state.finished)drawAnnualAwardVisuals(ctx,{width,height,elapsed,...state,particles,targets,anchors});
    if(reduced.matches&&chapter==='winner'&&message)tickTimer=setTimeout(wake,message.nextIn+1);
    else if(!state.finished&&!(reduced.matches&&chapter==='winner')){
      if(reduced.matches)tickTimer=setTimeout(wake,Math.max(1,Math.min(150,ANNUAL_REVEAL_AT-elapsed||150)));
      else frame=requestAnimationFrame(paint);
    }
  }
  function wake(){cancelAnimationFrame(frame);clearTimeout(tickTimer);if(!ended&&!document.hidden)paint(performance.now());}
  const visibility=()=>{playback.visibility();if(document.hidden){cancelAnimationFrame(frame);clearTimeout(tickTimer);}else wake();};
  function cleanup(){if(ended)return;ended=true;cancelAnimationFrame(frame);clearTimeout(tickTimer);playback.close();if(claimed)window.dispatchEvent(new CustomEvent('alvisa:awards-audio',{detail:{active:false}}));
    window.removeEventListener('resize',onResize);window.removeEventListener('pagehide',cleanup);document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',wake);
    dialog.close();dialog.remove();document.body.style.overflow=overflow;(previous?.isConnected?previous:document.querySelector('#awardsResult button'))?.focus();
  }
  function onResize(){resize();wake();}
  close.addEventListener('click',cleanup);dialog.addEventListener('award-close',cleanup);dialog.addEventListener('cancel',e=>{e.preventDefault();cleanup();});
  replay.addEventListener('click',()=>{chapter='';lastMessage=-1;void playback.replay();});
  startButton.addEventListener('click',()=>{if(playback.state==='error')void playback.prepare();else void playback.resume();});
  window.addEventListener('resize',onResize);window.addEventListener('pagehide',cleanup);document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',wake);
  if(loadMessages&&canMatchMessages)Promise.resolve().then(loadMessages).then(rows=>{if(ended)return;messages=rows.filter(m=>typeof m.text==='string'&&m.text.trim()&&(!tied||m.nominee_name===person.display_name));dialog.classList.toggle('has-messages',messages.length>0);wake();}).catch(()=>{if(!ended)status.textContent='Не удалось загрузить слова коллег. Повторите открытие поздравления.';});
  dialog.dataset.chapter='loading';resize();void playback.prepare();return cleanup;
}
