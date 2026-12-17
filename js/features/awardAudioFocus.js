export function createAwardAudioFocus(getAudio,target=window) {
  let active=false,tracked=null,previous=false;
  function apply(){const audio=getAudio();
    if(tracked&&(!active||tracked!==audio)){tracked.muted=previous;tracked=null;}
    if(active&&audio&&!tracked){tracked=audio;previous=audio.muted;audio.muted=true;}
  }
  const listener=event=>{active=event.detail?.active===true;apply();};
  target.addEventListener('alvisa:awards-audio',listener);
  return {apply,dispose(){active=false;apply();target.removeEventListener('alvisa:awards-audio',listener);}};
}
