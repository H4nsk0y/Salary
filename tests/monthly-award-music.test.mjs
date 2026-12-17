import test from 'node:test';
import assert from 'node:assert/strict';
import {createBassPulse,MONTHLY_REVEAL_AT} from '../js/features/monthlyAwardMusic.js';
test('monthly name pulses on reveal and bass attacks, not continuously on a sustained note',()=>{
  assert.equal(MONTHLY_REVEAL_AT,12000);const pulse=createBassPulse();
  for(let t=0;t<12000;t+=50)assert.equal(pulse(.5,t,false),0);
  assert.equal(pulse(.5,12000,true),1);assert.ok(pulse(.5,12400,true)<.1);
  pulse(.1,12450,true);assert.equal(pulse(.9,12500,true),1);
  assert.ok(pulse(.9,12550,true)<1);assert.ok(pulse(.9,12900,true)<.1);
  assert.ok(pulse(0,20000,true)<.001);
});
