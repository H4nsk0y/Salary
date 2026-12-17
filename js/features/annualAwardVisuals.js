import { ANNUAL_REVEAL_AT } from './annualAwardTimeline.js';

const TAU=Math.PI*2,gold='#d7b76b',white='#f1eee8',wine='#ac3159';
const clamp=n=>Math.max(0,Math.min(1,n));
const smooth=n=>{const x=clamp(n);return x*x*(3-2*x);};
function line(ctx,points,color,alpha=1,width=1){
  ctx.strokeStyle=color;ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.beginPath();
  points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();
}

export function drawAnnualAwardVisuals(ctx,{width:w,height:h,elapsed,chapter,energy,assembly,reveal,particles,targets,anchors=[]}){
  const t=elapsed/1000,cx=w/2,cy=h/2,r=Math.min(w*.37,h*.29,220);
  ctx.clearRect(0,0,w,h);ctx.save();
  if(chapter==='months'){
    // A calendar dial completes one revolution as the twelve months pass.
    const sweep=t/12*TAU-Math.PI/2;
    const dial=h<550?Math.min(w*.34,220):r,ys=h<550?.3:1;
    for(let i=0;i<96;i++){
      const a=i/96*TAU-Math.PI/2,major=i%8===0,len=major?19:6;
      const passed=i/96<=t/12;
      line(ctx,[[cx+Math.cos(a)*(dial-len),cy+Math.sin(a)*(dial-len)*ys],[cx+Math.cos(a)*dial,cy+Math.sin(a)*dial*ys]],gold,passed?.7:.13,major?2:1);
    }
    for(let k=0;k<3;k++){
      ctx.beginPath();ctx.strokeStyle=k===1?wine:gold;ctx.lineWidth=k===1?3:1;
      ctx.globalAlpha=.6-k*.12;ctx.ellipse(cx,cy,dial+12+k*10,(dial+12+k*10)*ys,0,sweep-.65-k*.3,sweep+.12);ctx.stroke();
    }
    for(let i=0;i<48;i++){
      const a=sweep-i*.008,alpha=(1-i/48)*.7;
      line(ctx,[[cx+Math.cos(a)*(dial-27),cy+Math.sin(a)*(dial-27)*ys],[cx+Math.cos(a)*(dial-22),cy+Math.sin(a)*(dial-22)*ys]],white,alpha);
    }
  }else if(chapter==='departments'){
    const progress=(t-12)/8;
    // Signals travel along the real on-screen department positions.
    anchors.forEach((point,i)=>{
      const next=anchors[(i+1)%anchors.length];if(!next)return;
      const local=clamp(progress*anchors.length-i),x=point.x+(next.x-point.x)*local,y=point.y+(next.y-point.y)*local;
      line(ctx,[[point.x,point.y],[x,point.y],[x,y]],gold,.13+local*.22);
      if(local>0){const phase=(t*.65+i*.23)%1;
        const px=point.x+(next.x-point.x)*phase,py=point.y+(next.y-point.y)*phase;
        ctx.globalAlpha=.8;ctx.fillStyle=i%2?wine:gold;ctx.fillRect(px-2,py-2,4,4);
      }
      const reach=10+Math.sin(t*2+i)*4;
      line(ctx,[[point.x-reach,point.y+22],[point.x+reach,point.y+22]],white,.3);
    });
  }else if(chapter==='values'){
    const stage=Math.min(2,Math.floor((t-20)/2)),p=((t-20)%2)/2;
    if(stage===0){
      const y=cy-r*.8+r*1.6*p;
      for(let i=0;i<9;i++){const x=cx-r+r*i/4;line(ctx,[[x,cy-r*.75],[x,cy+r*.75]],gold,.12);}
      line(ctx,[[cx-r,y],[cx+r,y]],white,.8,2);
      for(let i=0;i<36;i++){const x=cx-r+i/35*r*2;line(ctx,[[x,cy+r*.8],[x,cy+r*.8+(i%3===0?12:5)]],gold,.55);}
    }else if(stage===1){
      const d=r*(.25+.35*(1-smooth(p))),a=t*.45;
      ctx.save();ctx.translate(cx,cy);ctx.rotate(a);
      line(ctx,[[-d,-r*.7],[-r*.8,-r*.7],[-r*.8,r*.7],[-d,r*.7]],gold,.7,2);
      line(ctx,[[d,-r*.7],[r*.8,-r*.7],[r*.8,r*.7],[d,r*.7]],wine,.85,3);
      for(let i=0;i<7;i++){const y=(i/6-.5)*r;line(ctx,[[-d,y],[d,y]],white,.1+.4*p);}
      ctx.restore();
    }else{
      const count=8;
      for(let k=0;k<3;k++){
        const points=[];
        for(let i=0;i<=count;i++){const a=i/count*TAU+t*(k%2?-.18:.18),rad=r*(.64+k*.14);points.push([cx+Math.cos(a)*rad,cy+Math.sin(a)*rad]);}
        line(ctx,points,k===1?wine:gold,.55,1.5);
        const trace=points.slice(0,Math.max(2,Math.ceil(p*(count+1))));line(ctx,trace,white,.7,2);
      }
    }
  }

  const formed=['assembly','flight','rise','anticipation'].includes(chapter);
  if(formed){
    const ease=smooth(assembly),flight=smooth((t-30)/2.5),returning=smooth((t-32.5)/5);
    const spread=chapter==='flight'?Math.sin(flight*Math.PI/2):chapter==='rise'?1-returning:0;
    const tension=chapter==='anticipation'?clamp((elapsed-37500)/(ANNUAL_REVEAL_AT-37500)):0;
    for(let i=0;i<particles.length;i++){
      const p=particles[i],target=targets[i%Math.max(1,targets.length)]??{x:cx,y:cy};
      const orbit=p.spin+t*(.15+p.speed),rad=r*(.8+p.x*1.8);
      const tx=cx+Math.cos(orbit)*rad,ty=cy+Math.sin(orbit)*rad*.7;
      let x=p.x*w+(target.x-p.x*w)*ease,y=p.y*h+(target.y-p.y*h)*ease;
      x+=(tx-x)*spread;y+=(ty-y)*spread;
      const compress=1-tension*.25;x=cx+(x-cx)*compress;y=cy+(y-cy)*compress;
      x+=Math.sin(t*2.7+p.spin)*(.7+energy*2);y+=Math.cos(t*2+p.spin)*1.5;
      ctx.globalAlpha=(.4+.6*ease)*(.65+.35*Math.sin(t*3+p.spin)**2);ctx.fillStyle=i%5?gold:white;
      const size=w<700?2.5:3.5;ctx.fillRect(x,y,size,size);
      if(spread>.05&&i%3===0)line(ctx,[[x,y],[x-Math.sin(orbit)*spread*24,y+Math.cos(orbit)*spread*24]],i%2?gold:wine,.3);
    }
    if(chapter==='rise'||chapter==='anticipation'){
      // Two moving ribbons accelerate and tighten around the year before release.
      const build=chapter==='rise'?returning:tension;
      for(let k=0;k<2;k++){
        const points=[];
        for(let i=0;i<120;i++){
          const x=i/119*w,a=x/w*TAU*1.2-t*(1+energy*2)+k*Math.PI;
          points.push([x,cy+Math.sin(a)*r*(.7-build*.4)+(k?1:-1)*r*.35]);
        }
        line(ctx,points,k?wine:gold,.35+energy*.4,k?2:1);
      }
      if(chapter==='anticipation')for(let i=0;i<36;i++){
        const a=i/36*TAU+t*.08,phase=(t*(.4+tension)+i*.17)%1;
        const outer=Math.max(w,h)*.8,rad=outer*(1-phase)+r*.45;
        const len=12+phase*(18+tension*60);
        line(ctx,[[cx+Math.cos(a)*rad,cy+Math.sin(a)*rad],[cx+Math.cos(a)*(rad+len),cy+Math.sin(a)*(rad+len)]],i%4?gold:white,phase*.65,1+tension);
      }
    }
  }else if(chapter==='winner'){
    // The full-screen burst starts on the reveal frame, not after a fade-in.
    const expansion=1-Math.exp(-reveal*3.5);
    for(let i=0;i<particles.length;i++){
      const p=particles[i],a=p.spin,rad=expansion*Math.hypot(w,h)*(.2+p.x*.45);
      const burstX=cx+Math.cos(a)*rad,burstY=cy+Math.sin(a)*rad*.65;
      const fall=clamp((reveal-2)/2),x=burstX*(1-fall)+p.x*w*fall;
      const y=burstY*(1-fall)+((p.y*h+reveal*p.speed*h)%h)*fall;
      ctx.globalAlpha=.85;ctx.fillStyle=i%4===0?wine:i%5===0?white:gold;
      ctx.save();ctx.translate(x,y);ctx.rotate(t+p.spin);ctx.fillRect(-2,-5,4,10);ctx.restore();
    }
    if(reveal<1.2)for(let i=0;i<48;i++){
      const a=i/48*TAU,inner=r*(.25+expansion),outer=inner+expansion*Math.max(w,h);
      line(ctx,[[cx+Math.cos(a)*inner,cy+Math.sin(a)*inner],[cx+Math.cos(a)*outer,cy+Math.sin(a)*outer]],gold,(1-reveal/1.2)*.75,2);
    }
  }else{
    for(let i=0;i<particles.length;i+=3){const p=particles[i];ctx.globalAlpha=.13;ctx.fillStyle=gold;ctx.fillRect(p.x*w,((p.y+t*.025)%1)*h,2,6);}
  }
  ctx.restore();
}
