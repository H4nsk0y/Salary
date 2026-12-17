export const MONTHLY_FADE_MS = 1000;
export function monthlyMessageDuration(message) {
  const length=[...String(message?.text ?? '')].length;
  return 2*MONTHLY_FADE_MS+Math.max(5000,Math.min(90000,length*45));
}
export function monthlyMessageFrame(messages,elapsed,reduced=false) {
  if(!messages.length)return null;
  const total=messages.reduce((sum,m)=>sum+monthlyMessageDuration(m),0);
  let time=Math.max(0,elapsed)%total,index=0;
  while(time>=monthlyMessageDuration(messages[index])){time-=monthlyMessageDuration(messages[index]);index++;}
  const duration=monthlyMessageDuration(messages[index]);
  const linear=Math.min(1,time/MONTHLY_FADE_MS,(duration-time)/MONTHLY_FADE_MS);
  return {index,message:messages[index],opacity:reduced?1:(1-Math.cos(Math.PI*linear))/2,nextIn:duration-time};
}
