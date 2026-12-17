import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnnualAwardAudio} from '../js/features/annualAwardAudio.js';
import {createAnnualPlayback} from '../js/features/annualAwardPlayback.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
class FakeContext {
  static instances=[];
  constructor(){this.currentTime=0;this.state='suspended';this.sources=[];this.duration=69;FakeContext.instances.push(this);}
  createGain(){return {gain:{value:0},connect(){},disconnect(){}};}
  createBufferSource(){const source={connect(){},disconnect(){this.disconnected=true;},start(){this.started=true;},stop(){this.stopped=true;}};this.sources.push(source);return source;}
  async resume(){this.state='running';this.onstatechange?.();}
  async suspend(){this.state='suspended';this.onstatechange?.();}
  async close(){this.state='closed';}
  async decodeAudioData(){return this.decoding?this.decoding.promise:{duration:this.duration};}
}
const fakeFetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)});

test('annual audio waits for the full file and decoding before starting and uses the audio clock',async()=>{
  const download=deferred(),states=[],audio=createAnnualAwardAudio('test.m4a',{AudioContextClass:FakeContext,fetchAudio:()=>download.promise,onState:s=>states.push(s)});
  const context=FakeContext.instances.at(-1),decode=deferred();context.decoding=decode;
  const loading=audio.prepare();assert.equal(context.sources.length,0);assert.equal(audio.currentMs,0);
  await assert.rejects(audio.play(),/AUDIO_NOT_READY/);
  download.resolve(await fakeFetch());await Promise.resolve();assert.equal(context.sources.length,0);
  decode.resolve({duration:69});await loading;assert.equal(context.sources.length,0);
  context.currentTime=8;await audio.play();assert.equal(context.sources.length,1);
  context.currentTime=49.999;assert.ok(Math.abs(audio.currentMs-41999)<.001);
  context.currentTime=50;assert.equal(audio.currentMs,42000);
  context.currentTime=100;assert.equal(audio.currentMs,92000,'confetti clock must continue after the audio buffer ends');context.currentTime=50;
  await audio.pause();assert.equal(audio.running,false);assert.equal(audio.currentMs,42000);
  await audio.play();assert.equal(context.sources.length,1,'resume must not restart the soundtrack');
  await audio.replay();assert.equal(audio.currentMs,0);assert.equal(context.sources[0].stopped,true);assert.equal(context.sources.length,2);
  audio.dispose();audio.dispose();assert.equal(context.state,'closed');assert.equal(context.sources[1].disconnected,true);assert.ok(states.includes('suspended'));
});

test('short, unsupported and failed audio never starts a source',async()=>{
  const short=createAnnualAwardAudio('short',{AudioContextClass:FakeContext,fetchAudio:fakeFetch});
  const context=FakeContext.instances.at(-1);context.duration=41.6;await assert.rejects(short.prepare(),/AUDIO_TOO_SHORT/);assert.equal(context.sources.length,0);short.dispose();
  assert.throws(()=>createAnnualAwardAudio('x',{AudioContextClass:null}),/AUDIO_UNSUPPORTED/);
  const failed=createAnnualAwardAudio('missing',{AudioContextClass:FakeContext,fetchAudio:async()=>({ok:false})});
  await assert.rejects(failed.prepare(),/AUDIO_DOWNLOAD_FAILED/);failed.dispose();
});

test('closing during audio decoding cannot start or retain a source',async()=>{
  const audio=createAnnualAwardAudio('x',{AudioContextClass:FakeContext,fetchAudio:fakeFetch});
  const context=FakeContext.instances.at(-1);context.decoding=deferred();const loading=audio.prepare();
  await Promise.resolve();await Promise.resolve();audio.dispose();context.decoding.resolve({duration:69});
  await assert.rejects(loading,/AUDIO_CANCELLED/);assert.equal(context.sources.length,0);
});

test('playback waits for visuals too, suspends in a hidden page, resumes and resets on replay',async()=>{
  const assets=deferred(),decoded=deferred();let hidden=false,clock=0,plays=0,pauses=0,disposed=0,signal;
  const playback=createAnnualPlayback({url:'x',isHidden:()=>hidden,assets:()=>assets.promise,makeAudio:(_,options)=>{
    signal=options.signal;return {prepare:()=>decoded.promise,play:async()=>{plays++;},pause:async()=>{pauses++;},replay:async()=>{clock=0;},dispose:()=>{disposed++;},get currentMs(){return clock;}};
  }});
  const loading=playback.prepare();decoded.resolve();await Promise.resolve();assert.equal(plays,0);assert.equal(playback.state,'loading');
  assets.resolve();await loading;assert.equal(playback.state,'playing');assert.equal(plays,1);
  clock=32500;assert.equal(playback.currentMs,32500);hidden=true;playback.visibility();assert.equal(playback.state,'paused');assert.equal(pauses,1);
  hidden=false;playback.visibility();await Promise.resolve();assert.equal(playback.state,'playing');assert.equal(playback.currentMs,32500);
  clock=42000;assert.equal(playback.currentMs,42000);await playback.replay();assert.equal(playback.currentMs,0);
  playback.close();assert.equal(disposed,1);assert.equal(signal.aborted,true);
});

test('blocked playback does not run silently and can retry; load failure has an explicit error state',async()=>{
  let blocked=true;const messages=[],playback=createAnnualPlayback({url:'x',isHidden:()=>false,onStatus:s=>messages.push(s),makeAudio:()=>({prepare:async()=>{},play:async()=>{if(blocked)throw new Error('AUDIO_BLOCKED');},dispose(){},get currentMs(){return 0;}})});
  await playback.prepare();assert.equal(playback.state,'paused');assert.equal(playback.currentMs,0);assert.ok(messages.some(s=>s.includes('Продолжить')));
  blocked=false;await playback.resume();assert.equal(playback.state,'playing');playback.close();
  const failure=createAnnualPlayback({url:'x',isHidden:()=>false,makeAudio:()=>{throw new Error('FETCH_FAILED');}});
  await failure.prepare();assert.equal(failure.state,'error');assert.equal(failure.currentMs,0);failure.close();
});

test('an OS audio interruption freezes the renderer rather than substituting wall time',async()=>{
  let callback,ms=12000;const playback=createAnnualPlayback({url:'x',isHidden:()=>false,makeAudio:(_,options)=>{
    callback=options.onState;return {prepare:async()=>{},play:async()=>{},dispose(){},get currentMs(){return ms;}};
  }});
  await playback.prepare();callback('interrupted');assert.equal(playback.state,'paused');assert.equal(playback.currentMs,12000);
  ms=12010;await playback.resume();assert.equal(playback.state,'playing');assert.equal(playback.currentMs,12010);playback.close();
});

test('closing while preparing prevents deferred autoplay',async()=>{
  const ready=deferred();let plays=0;const playback=createAnnualPlayback({url:'x',isHidden:()=>false,makeAudio:()=>({prepare:()=>ready.promise,dispose(){},play:async()=>{plays++;}})});
  const task=playback.prepare();playback.close();ready.resolve();await task;assert.equal(playback.state,'closed');assert.equal(plays,0);
});
