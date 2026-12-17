import { createAnnualAwardAudio } from './annualAwardAudio.js';

export function createAnnualPlayback({url,assets=async()=>{},onChange=()=>{},onStatus=()=>{},
  makeAudio=createAnnualAwardAudio,now=()=>performance.now(),isHidden=()=>document.hidden}={}) {
  let state='idle',player=null,controller=null,ready=false,started=false,closed=false,operation=0,startTime=0,offset=0;
  const setState=value=>{state=value;onChange(value);};
  const report=error=>{
    onStatus(error?.message==='AUDIO_TOO_SHORT'?'Трек слишком короткий для этого поздравления. Выберите более длинный файл.':
      error?.message==='AUDIO_UNSUPPORTED'?'Браузер не поддерживает этот способ воспроизведения. Попробуйте обновить браузер.':
      ready?'Браузер приостановил звук. Нажмите «Продолжить».':'Музыка не загрузилась или не декодировалась. Проверьте соединение и повторите загрузку.');
  };
  function pause(){if(state!=='playing'&&state!=='starting')return;if(!player&&started)offset+=now()-startTime;setState('paused');void player?.pause().catch(()=>{});}
  async function resume(replay=false){
    if(closed||!ready||state==='starting')return;const revision=operation;setState('starting');
    try{
      if(player){if(replay)await player.replay();else await player.play();}
      if(closed||revision!==operation)return;
      if(replay)offset=0;started=true;startTime=now();
      setState('playing');onStatus('');if(isHidden())pause();
    }catch(error){if(!closed&&revision===operation){setState('paused');report(error);}}
  }
  async function prepare(){
    if(closed)return;
    const revision=++operation;controller?.abort();player?.dispose();player=null;controller=new AbortController();ready=false;started=false;offset=0;setState('loading');
    try{
      if(url)player=makeAudio(url,{signal:controller.signal,onStatus,onState:value=>{
        if(value!=='running'&&state==='playing'){setState('paused');onStatus('Звук приостановлен. Нажмите «Продолжить».');}
      }});
      await Promise.all([player?.prepare(),assets()]);if(closed||revision!==operation)return;
      ready=true;setState('ready');if(!isHidden())await resume();
    }catch(error){if(!closed&&revision===operation){setState('error');report(error);}}
  }
  return {prepare,resume:()=>resume(),replay:()=>resume(true),pause,
    get state(){return state;},get hasAudio(){return Boolean(player);},
    get bassEnergy(){return player?.bassEnergy??0;},
    get currentMs(){return !started?0:player?player.currentMs:offset+(state==='playing'?now()-startTime:0);},
    visibility(){if(isHidden())pause();else if(ready&&(state==='paused'||state==='ready'))void resume();},
    close(){closed=true;operation++;controller?.abort();player?.dispose();setState('closed');}
  };
}
