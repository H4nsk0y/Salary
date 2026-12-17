// Reveal offset calibrated against the supplied music in the browser.
export const ANNUAL_REVEAL_AT = 41100;
export const ANNUAL_AWARD_MUSIC = 'media/annual-test-drive-v1.m4a';
export function annualAwardFrame(elapsed,reduced=false) {
  const ms=Math.max(0,elapsed);
  const chapter=reduced||ms>=ANNUAL_REVEAL_AT?'winner':ms>=37500?'anticipation':ms>=32500?'rise':ms>=30000?'flight':ms>=26000?'assembly':ms>=20000?'values':ms>=12000?'departments':'months';
  return {chapter,month:Math.min(11,Math.floor(ms/1000)),value:Math.min(2,Math.max(0,Math.floor((ms-20000)/2000))),
    energy:Math.max(0,Math.min(1,(ms-32500)/9000)),assembly:Math.max(0,Math.min(1,(ms-26000)/4000)),
    reveal:Math.max(0,(ms-ANNUAL_REVEAL_AT)/1000),finished:reduced};
}
