import {MONTHLY_BEATS} from './monthlyAwardBeatMap.js';

export const MONTHLY_AWARD_MUSIC='media/monthly-tentatekk-v1.m4a';
export const MONTHLY_REVEAL_AT=12000;

const REVEAL_ONLY=[[MONTHLY_REVEAL_AT,100]];
// Pure audio-position sampling keeps pause, seeking and dropped frames in sync.
export function monthlyMusicFrame(ms,mapped=true){
  const beats=mapped?MONTHLY_BEATS:REVEAL_ONLY;
  let low=0,high=beats.length-1,index=-1;
  while(low<=high){const mid=(low+high)>>1;if(beats[mid][0]<=ms){index=mid;low=mid+1;}else high=mid-1;}
  const age=index<0?Infinity:ms-beats[index][0],strength=index<0?0:beats[index][1]/100;
  const envelope=age<180?Math.min(1,age/8)*Math.pow(1-age/180,2):0;
  return {index,age,strength,pulse:strength>=.7?envelope*strength:0,
    light:age<260?Math.pow(1-age/260,2)*strength:0,
    revealAge:(ms-MONTHLY_REVEAL_AT)/1000};
}
