import { createSleighSchedule, takeSleighFlight, MAX_SLEIGH_FLIGHTS, isLocalSleighPreview } from './festiveSleighModel.js';
export function mountFestiveSleigh() {
  const state = createSleighSchedule();
  const preview = isLocalSleighPreview(location.href);
  if (preview) state.dueAt = Date.now() + 1000;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0, disposed = false, host = null, animation = null, laugh = null;
  function schedule() {
    clearTimeout(timer);
    if (disposed || !Number.isFinite(state.dueAt) || state.flights >= MAX_SLEIGH_FLIGHTS || (reduced.matches && !preview) || document.hidden) return;
    timer = setTimeout(fly, Math.max(0, state.dueAt - Date.now()));
  }
  function fly() {
    if (preview && !disposed && document.documentElement.classList.contains('alvisa-page-loading')) {
      timer = setTimeout(fly, 250);
      return;
    }
    if (disposed || host || !takeSleighFlight(state, Date.now(), !document.hidden, reduced.matches && !preview)) return;
    const mobile = innerWidth <= 767;
    const width = Math.min(mobile ? innerWidth * .76 : innerWidth * .42, mobile ? 340 : 600);
    const fromLeft = Math.random() < .5;
    const header = document.querySelector('.app-top-header')?.getBoundingClientRect().bottom || 0;
    const minY = Math.max(48, header + 16);
    const maxY = Math.max(minY, innerHeight - width / 3 - 100);
    const y = preview ? Math.max(minY, Math.min(maxY, innerHeight * .4)) : minY + Math.random() * (maxY - minY);
    const endY = Math.max(minY, Math.min(maxY, y + (Math.random() - .5) * innerHeight * .3));
    host = document.createElement('img');
    host.className = preview ? 'festive-sleigh is-preview' : 'festive-sleigh'; host.alt = ''; host.setAttribute('aria-hidden', 'true');
    host.src = new URL(`../../images/festive-sleigh-${mobile ? 480 : 960}.webp`, import.meta.url).href;
    host.style.width = `${width}px`;
    const node = host;
    document.body.append(node);
    const scale = fromLeft ? 1 : -1;
    animation = node.animate([
      { transform: `translate3d(${fromLeft ? -width - 30 : innerWidth + 30}px,${y}px,0) scaleX(${scale})` },
      { transform: `translate3d(${fromLeft ? innerWidth + 30 : -width - 30}px,${endY}px,0) scaleX(${scale})` },
    ], { duration: mobile ? 6500 : 8000, easing: 'linear', fill: 'both' });
    laugh = new Audio(new URL('../../media/ho-ho-ho-23.mp3', import.meta.url).href);
    laugh.volume = .35;
    void laugh.play().catch(() => {});
    const finish = () => { node.remove(); if (host === node) host = null; if (preview) state.dueAt = Date.now() + 1000; schedule(); };
    animation.finished.then(finish, finish);
  }
  const pause = () => {
    if (document.hidden || (reduced.matches && !preview)) { clearTimeout(timer); animation?.cancel(); laugh?.pause(); }
    else schedule();
  };
  document.addEventListener('visibilitychange', pause);
  reduced.addEventListener('change', pause);
  schedule();
  return () => {
    disposed = true; clearTimeout(timer); animation?.cancel(); host?.remove(); laugh?.pause();
    document.removeEventListener('visibilitychange', pause); reduced.removeEventListener('change', pause);
  };
}
