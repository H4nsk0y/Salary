const list = document.querySelector('.updates-list');
const releases = [...list.querySelectorAll(':scope > article')];
const groups = new Map();
for (const article of releases.slice(3)) {
  const year = article.querySelector('.text-xs.text-slate-400')?.textContent.match(/20\d{2}/)?.[0] ?? 'Ранее';
  if (!groups.has(year)) {
    const details = document.createElement('details');
    details.className = 'updates-archive';
    const summary = document.createElement('summary'); summary.textContent = 'Предыдущие обновления · ' + year;
    const body = document.createElement('div');body.className='updates-list grid';
    details.append(summary,body);list.append(details);groups.set(year,body);
  }
  groups.get(year).append(article);
}
function revealRelease() {
  let id;
  try {id=decodeURIComponent(location.hash.slice(1));}catch{return;}
  const target=document.getElementById(id);
  const archive=target?.closest('.updates-archive');
  if(archive){archive.open=true;requestAnimationFrame(()=>target.scrollIntoView({block:'start'}));}
}
window.addEventListener('hashchange',revealRelease);revealRelease();
