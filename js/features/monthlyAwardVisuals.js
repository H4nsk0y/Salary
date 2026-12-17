export function drawMonthlyAwardVisuals(ctx,{width:w,height:h,seconds,offset=0,particles,musicFrame=null}){
  const visible=musicFrame&&musicFrame.revealAge>=0,light=visible?musicFrame.light:0;
  const burst=visible?Math.max(0,1-musicFrame.revealAge/1.1):0;
  const expansion=visible?1-Math.exp(-musicFrame.revealAge*5):0,diagonal=Math.hypot(w,h);
  ctx.save();ctx.globalAlpha=musicFrame?(visible?.7+light*.3:.25):1;
  for(let i=0;i<particles.length;i++){
    const p=particles[i],radius=expansion*diagonal*(.12+p.x*.35);
    const fallX=p.x*w+Math.sin(seconds+p.angle)*22,fallY=((p.y+(seconds-offset)*p.speed)%1)*h;
    const x=fallX*(1-burst)+(w/2+Math.cos(p.angle)*radius)*burst;
    const y=fallY*(1-burst)+(h/2+Math.sin(p.angle)*radius*.6)*burst;
    ctx.save();ctx.translate(x,y);ctx.rotate(seconds+p.angle);
    ctx.fillStyle=light>.5&&i%4===0?'#fff5d8':p.color;ctx.fillRect(-3,-7,6,14);ctx.restore();
  }
  if(musicFrame&&!visible){
    const r=Math.min(w*.36,h*.24),a=seconds/12*Math.PI*2;
    ctx.globalAlpha=.6;ctx.strokeStyle='#c6a15b';ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(w/2,h/2,r,r*.75,0,a,a+Math.PI*.65);ctx.stroke();
  }
  if(visible&&(light>.01||musicFrame.revealAge<.9)){
    const initial=Math.max(0,1-musicFrame.revealAge/.9),rays=initial>0?14:8;
    for(let i=0;i<rays;i++){
      const a=i/rays*Math.PI*2+.18;
      const distance=diagonal*(initial>0?.06+expansion*.25:.22+musicFrame.age/1000*.8);
      const length=initial>0?70*initial:35*light;
      ctx.globalAlpha=initial>0?initial*.5:light*.28;ctx.strokeStyle=i%3?'#d7b76b':'#f1eee8';ctx.lineWidth=initial>0?2:1;
      ctx.beginPath();ctx.moveTo(w/2+Math.cos(a)*distance,h/2+Math.sin(a)*distance);
      ctx.lineTo(w/2+Math.cos(a)*(distance+length),h/2+Math.sin(a)*(distance+length));ctx.stroke();
    }
  }
  ctx.restore();
}
