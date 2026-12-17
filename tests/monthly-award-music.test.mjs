import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {monthlyMusicFrame,MONTHLY_REVEAL_AT} from '../js/features/monthlyAwardMusic.js';
import {MONTHLY_BEATS,MONTHLY_BEAT_TRACK_SHA256,MONTHLY_TRACK_DURATION} from '../js/features/monthlyAwardBeatMap.js';

test('monthly choreography markers belong to the exact soundtrack and remain ordered',async()=>{
  const track=await readFile(new URL('../media/monthly-tentatekk-v1.m4a',import.meta.url));
  assert.equal(createHash('sha256').update(track).digest('hex'),MONTHLY_BEAT_TRACK_SHA256);
  assert.equal(MONTHLY_REVEAL_AT,12000);assert.deepEqual(MONTHLY_BEATS[0],[12000,100]);
  for(let i=0;i<MONTHLY_BEATS.length;i++){
    const [at,strength]=MONTHLY_BEATS[i];assert.ok(at<MONTHLY_TRACK_DURATION);assert.ok(strength>=35&&strength<=100);
    if(i)assert.ok(at-MONTHLY_BEATS[i-1][0]>180,'markers cannot create a rapid strobe');
  }
});

test('name gets a short compression on strong accents; light accents animate only the surroundings',()=>{
  assert.equal(monthlyMusicFrame(11999).pulse,0);assert.equal(monthlyMusicFrame(12000).light,1);
  assert.ok(monthlyMusicFrame(12016).pulse>.8);assert.equal(monthlyMusicFrame(12200).pulse,0);
  assert.ok(monthlyMusicFrame(12336).pulse>.6,'first strong kick must not be skipped');
  const weak=monthlyMusicFrame(12785);assert.equal(weak.pulse,0);assert.ok(weak.light>.4);
  assert.ok(monthlyMusicFrame(13065).pulse>.5,'the next strong kick must land on its own marker');
  assert.deepEqual(monthlyMusicFrame(13065),monthlyMusicFrame(13065),'frames cannot drift while paused');
  assert.equal(monthlyMusicFrame(200000).pulse,0);assert.equal(monthlyMusicFrame(200000).light,0);
  for(let t=12000;t<20000;t+=5){const frame=monthlyMusicFrame(t);assert.ok(frame.pulse>=0&&frame.pulse<=1);}
});

test('custom tracks do not reuse Tentatekk beat positions',()=>{
  assert.ok(monthlyMusicFrame(12016,false).pulse>.8);
  assert.equal(monthlyMusicFrame(12336,false).pulse,0);assert.equal(monthlyMusicFrame(12336,false).light,0);
});
