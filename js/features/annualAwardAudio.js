import { ANNUAL_REVEAL_AT } from './annualAwardTimeline.js';

// Decode before starting. The AudioContext clock freezes with the sound on suspension.
export function createAnnualAwardAudio(url,{signal,onStatus=()=>{},onState=()=>{},minimumMs=ANNUAL_REVEAL_AT+500,analyseBass=false,AudioContextClass=globalThis.AudioContext??globalThis.webkitAudioContext,fetchAudio=globalThis.fetch?.bind(globalThis)}={}) {
  if(!AudioContextClass)throw new Error('AUDIO_UNSUPPORTED');
  const context=new AudioContextClass(),gain=context.createGain();gain.gain.value=.55;
  const analyser=analyseBass?context.createAnalyser():null;
  if(analyser){analyser.fftSize=2048;analyser.smoothingTimeConstant=.15;analyser.minDecibels=-85;analyser.maxDecibels=-5;gain.connect(analyser);analyser.connect(context.destination);}else gain.connect(context.destination);
  const spectrum=analyser?new Uint8Array(analyser.frequencyBinCount):null;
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
    if(buffer.duration*1000<=minimumMs)throw new Error('AUDIO_TOO_SHORT');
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
    get bassEnergy(){if(!analyser||disposed)return 0;analyser.getByteFrequencyData(spectrum);
      const bin=context.sampleRate/analyser.fftSize,first=Math.max(1,Math.floor(25/bin)),last=Math.min(spectrum.length-1,Math.ceil(160/bin));let sum=0;
      for(let i=first;i<=last;i++)sum+=spectrum[i];return sum/((last-first+1)*255);
    },
    get running(){return context.state==='running'&&started;},
    pause:()=>context.suspend(),
    async replay(){source?.stop();source?.disconnect();source=null;started=false;await play();},
    dispose(){if(disposed)return;disposed=true;context.onstatechange=null;source?.stop();source?.disconnect();source=null;buffer=null;started=false;gain.disconnect();analyser?.disconnect();void context.close().catch(()=>{});}
  };
}
