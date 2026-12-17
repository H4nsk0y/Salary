export const MAX_SLEIGH_FLIGHTS = 3;
export const SLEIGH_PAGE_CHANCE = .25;
export function isLocalSleighPreview(href) {
  try {
    const url = new URL(href);
    return ['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && url.searchParams.get('sleigh-preview') === '1';
  } catch { return false; }
}
const delay = (random) => random()<SLEIGH_PAGE_CHANCE ? 90000+Math.floor(Math.max(0,Math.min(1,random()))*810000) : Infinity;
export function createSleighSchedule(now = Date.now(), random = Math.random) {
  return { flights: 0, dueAt: now + delay(random) };
}
export function takeSleighFlight(state, now = Date.now(), visible = true, reducedMotion = false, random = Math.random) {
  if (!visible || reducedMotion || state.flights >= MAX_SLEIGH_FLIGHTS || now < state.dueAt) return false;
  state.flights++;
  state.dueAt = now + delay(random);
  return true;
}
