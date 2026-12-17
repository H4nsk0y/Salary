import test from 'node:test';
import assert from 'node:assert/strict';
import {annualAwardFrame} from '../js/features/annualAwardTimeline.js';
import {drawAnnualAwardVisuals} from '../js/features/annualAwardVisuals.js';

const particles=Array.from({length:60},(_,i)=>({x:(i*.137)%1,y:(i*.271)%1,spin:i*.73,speed:.1}));
const targets=particles.map((_,i)=>({x:100+i%15*12,y:300+Math.floor(i/15)*12}));
const anchors=[{x:80,y:200},{x:260,y:200},{x:80,y:270},{x:260,y:270}];
function render(elapsed,width=390,height=844){
  const commands=[],ctx=new Proxy({}, {get:(_,key)=>(...args)=>{
    for(const n of args)if(typeof n==='number')assert.ok(Number.isFinite(n),`${key} has a nonfinite coordinate at ${elapsed}`);
    commands.push([key,...args]);
  },set:(_,key,value)=>{if(key==='globalAlpha')assert.ok(value>=0&&value<=1);commands.push([key,value]);return true;}});
  drawAnnualAwardVisuals(ctx,{width,height,elapsed,...annualAwardFrame(elapsed),particles,targets,anchors});
  return JSON.stringify(commands);
}

test('every annual chapter keeps moving, is deterministic at a paused timestamp and has finite geometry',()=>{
  for(const time of [800,13200,20400,22400,24400,27200,30700,33700,38500,41400,41500,47000,120000,86400000]){
    for(const [w,h] of [[390,844],[1440,1000],[844,390]]){
      const a=render(time,w,h);assert.equal(render(time,w,h),a,'paused frame must not drift');
      assert.notEqual(render(time+80,w,h),a,`stage ${annualAwardFrame(time).chapter} must move`);
    }
  }
});
