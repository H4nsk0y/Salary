import { ANNUAL_REVEAL_AT } from './annualAwardTimeline.js';

// Decode before starting. The AudioContext clock freezes with the sound on suspension.
export function createAnnualAwardAudio(url,{signal,onStatus=()=>{},onState=()=>{},AudioContextClass=globalThis.AudioContext??globalThis.webkitAudioContext,fetchAudio=globalThis.fetch?.bind(globalThis)}={}) {
  if(!AudioContextClass)throw new Error('AUDIO_UNSUPPORTED');
  const context=new AudioContextClass(),gain=context.createGain();gain.gain.value=.55;gain.connect(context.destination);
  let buffer=null,source=null,startedAt=0,started=false,disposed=false;
  void context.resume().catch(()=>{});
  context.onstatechange=()=>{if(!disposed)onState(context.state);};
  async function prepare(){
    onStatus('Загружаем музыку полностью…');
    const response=await fetchAudio(url,{signal,cache:'force-cache'});
    if(!response.ok)throw new Error('AUDIO_DOWNLOAD_FAILED');
    const bytes=await response.arrayBuffer();if(disposed)throw new Error('AUDIO_CANCELLED');
    onStatus('Подготавливаем звук…');const decoded=await context.decodeAudioData(bytes);
    if(disposed)throw new Error('AUDIO_CANCELLED');
    buffer=decoded;
    if(buffer.duration*1000<=ANNUAL_REVEAL_AT+500)throw new Error('AUDIO_TOO_SHORT');
    return buffer.duration;
  }
  async function play(){
    if(disposed||!buffer)throw new Error('AUDIO_NOT_READY');
    let timer;
    try {await Promise.race([context.resume(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('AUDIO_BLOCKED')),1800);})]);}
    finally {clearTimeout(timer);}
    if(disposed||context.state!=='running')throw new Error('AUDIO_BLOCKED');
    if(!started){source=context.createBufferSource();source.buffer=buffer;source.connect(gain);startedAt=context.currentTime;source.start();started=true;}
  }
  // Keep the visual clock running after the track ends for continuous confetti.
  return {prepare,play,get currentMs(){return started?Math.max(0,(context.currentTime-startedAt)*1000):0;},
    get running(){return context.state==='running'&&started;},
    pause:()=>context.suspend(),
    async replay(){source?.stop();source?.disconnect();source=null;started=false;await play();},
    dispose(){if(disposed)return;disposed=true;context.onstatechange=null;source?.stop();source?.disconnect();source=null;buffer=null;started=false;gain.disconnect();void context.close().catch(()=>{});}
  };
}
