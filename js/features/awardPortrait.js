import {safeAvatarUrl} from './safeAvatarUrl.js';

export function appendAwardPortrait(parent,person,imageClass,fallbackClass){
  const fallback=document.createElement('div');fallback.className=fallbackClass;
  fallback.textContent=String(person.display_name).split(/\s+/).slice(0,2).map(p=>p[0]).join('');parent.append(fallback);
  const url=safeAvatarUrl(person.avatar_url,person.user_id);if(!url)return Promise.resolve();
  const image=document.createElement('img');image.className=imageClass;image.alt='';image.hidden=true;image.loading='eager';image.decoding='async';image.src=url;parent.append(image);
  let timer;
  return Promise.race([image.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('PORTRAIT_TIMEOUT')),8000);})])
    .then(()=>{fallback.hidden=true;image.hidden=false;})
    .catch(()=>{image.remove();})
    .finally(()=>clearTimeout(timer));
}
