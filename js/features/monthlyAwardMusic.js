export const MONTHLY_AWARD_MUSIC='media/monthly-tentatekk-v1.m4a';
export const MONTHLY_REVEAL_AT=12000;

// Follow bass attacks rather than vibrating continuously through sustained bass.
export function createBassPulse(){
  let baseline=.1,previous=0,lastBeat=-1000,lastTime=0,revealed=false;
  return (energy,ms,visible)=>{
    const dt=Math.max(0,Math.min(100,ms-lastTime));lastTime=ms;
    const value=Math.max(0,Math.min(1,energy));baseline+=(value-baseline)*(1-Math.exp(-dt/800));
    if(value>baseline+.045&&value-previous>.015&&ms-lastBeat>180)lastBeat=ms;
    if(visible&&!revealed)lastBeat=ms;revealed=visible;previous=value;
    return visible?Math.max(0,Math.exp(-(ms-lastBeat)/170)):0;
  };
}
