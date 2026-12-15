import { buildMotivationShifts, motivationAmount, motivationDate, motivationState } from './shiftMotivation.js';
import { hydrateDatedPay } from './datedPay.js';

export function createMotivationScreen(root) {
  const amount = root.querySelector('[data-motivation-amount]');
  const title = root.querySelector('[data-motivation-title]');
  const detail = root.querySelector('[data-motivation-detail]');
  const action = root.querySelector('[data-motivation-action]');
  const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  let active = false, timer = null, shifts = [], loaded = false, loading = false, unlocked = false;
  let profile = null, guard = null, userId = null, stopAuth = null, previousState = '', loadedDay = '';
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let amountFrame = null, animatedShift = null;
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  function fitAmount() {
    amount.style.fontSize = '';
    if (amount.clientWidth && amount.scrollWidth > amount.clientWidth) {
      const size = parseFloat(getComputedStyle(amount).fontSize);
      amount.style.fontSize = `${Math.floor(size * amount.clientWidth / amount.scrollWidth)}px`;
    }
  }
  new ResizeObserver(fitAmount).observe(root);
  function renderAmount(value) {
    const text = value === null ? '—' : currency.format(value);
    if (amount.textContent === text) return;
    write(amount, text);
    fitAmount();
  }
  function stopAmountAnimation() {
    if (amountFrame !== null) cancelAnimationFrame(amountFrame);
    amountFrame = null;
    animatedShift = null;
  }
  function animateAmount() {
    amountFrame = null;
    if (!active || document.hidden || !loaded || !unlocked || reducedMotion.matches || !animatedShift) return;
    renderAmount(motivationAmount(animatedShift));
    if (Date.now() < animatedShift.end) amountFrame = requestAnimationFrame(animateAmount);
  }
  function tick() {
    if (!active || document.hidden || !loaded || !unlocked) return;
    const now = Date.now();
    const state = motivationState(shifts, now);
    renderAmount(state.amount);
    if (state.status === 'active' && !reducedMotion.matches) {
      animatedShift = state.shift;
      if (amountFrame === null) amountFrame = requestAnimationFrame(animateAmount);
    } else stopAmountAnimation();
    if (state.status === 'active' || state.status === 'finished') {
      const { start, end } = state.shift;
      const seconds = Math.max(0, Math.ceil((end - now) / 1000));
      const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(value => String(value).padStart(2, '0')).join(':');
      const percent = Math.floor(Math.max(0, Math.min(1, (now - start) / (end - start))) * 100);
      write(detail, `До конца смены · ${clock} (${percent}%)`);
    }
    const stateKey = `${state.status}:${state.shift?.key}:${state.next?.key}`;
    if (previousState === stateKey) return;
    previousState = stateKey;
    write(title, ({ active: 'Заработано за смену', finished: 'Смена завершена', waiting: 'До начала смены', empty: 'Смена не найдена', incomplete: 'Недостаточно данных' })[state.status]);
    const shift = state.shift;
    if (state.status !== 'active' && state.status !== 'finished') {
      write(detail, shift
        ? 'Не удалось определить часы или оплату смены. Проверьте личный табель и оклад.'
        : state.next ? `Ближайшая: ${date.format(state.next.start)} МСК` : 'Заполните личный табель, чтобы увидеть расчёт.');
    }
  }
  function syncTimer() {
    clearInterval(timer); timer = null;
    stopAmountAnimation();
    if (!active || document.hidden) { write(amount, '—'); return; }
    tick();
    if (loaded && unlocked) timer = setInterval(tick, 1000);
  }
  function reset() {
    shifts = []; loaded = false; unlocked = false; profile = null; guard = null; previousState = '';
    clearInterval(timer); timer = null; stopAmountAnimation(); write(amount, '—');
  }
  async function load() {
    if (loading) return;
    loading = true; action.disabled = true;
    try {
      const { getSession } = await import('../auth.js');
      const session = await getSession();
      if (!session?.user?.id) {
        reset(); write(title, 'Войдите в аккаунт'); write(detail, 'Мотивация использует только ваш личный табель.');
        action.textContent = 'Проверить вход'; return;
      }
      const { getMyProfile, loadTimesheet } = await import('../db.js');
      const { createMoneyAccessGuard, isMoneyProtectionEnabled } = await import('../moneyPrivacy.js');
      const { getProductionCalendarMonth, shouldApplyProductionCalendar } = await import('../productionCalendar.js');
      const { supabase } = await import('../supabaseClient.js');
      if (!stopAuth) {
        stopAuth = supabase.auth.onAuthStateChange((_event, current) => {
          if (userId && current?.user?.id !== userId) {
            userId = null; reset(); write(title, 'Аккаунт изменился'); write(detail, 'Откройте экран заново.');
          }
        }).data.subscription;
      }
      userId = session.user.id;
      const expected = userId;
      profile = await getMyProfile({ fresh: true });
      if (!profile || userId !== expected) return;
      guard ??= createMoneyAccessGuard(profile, { title: 'Показать заработок', description: 'Введите PIN-код для просмотра денежных данных.' });
      if (isMoneyProtectionEnabled(profile) && !unlocked) {
        write(title, 'Заработок скрыт'); write(detail, 'Денежные данные защищены вашим PIN-кодом.');
        action.textContent = 'Показать'; return;
      }
      unlocked = true;
      const [year, month] = motivationDate().split('-').map(Number);
      const rows = [];
      for (let offset = -1; offset <= 1; offset++) {
        const monthDate = new Date(Date.UTC(year, month - 1 + offset, 1));
        const y = monthDate.getUTCFullYear(), m = monthDate.getUTCMonth();
        const payload = await loadTimesheet(y, m);
        if (!payload) continue;
        const calendar = await getProductionCalendarMonth(y, m, { branch: profile.branch });
        rows.push({ year: y, month: m, payload: await hydrateDatedPay(shouldApplyProductionCalendar(payload, calendar) ? { ...payload, ...calendar } : payload, y, m) });
      }
      if (userId !== expected) return;
      shifts = buildMotivationShifts(rows, profile); loaded = true; loadedDay = motivationDate(); previousState = '';
      action.textContent = 'Обновить';
    } catch {
      reset(); write(title, 'Не удалось загрузить табель');
      write(detail, 'Проверьте соединение и доступ к серверу. Сумма без данных не рассчитывается.');
      action.textContent = 'Повторить';
    } finally { loading = false; action.disabled = false; syncTimer(); }
  }
  action.addEventListener('click', async () => {
    if (guard && !unlocked) {
      if (!await guard()) return;
      unlocked = true;
    }
    await load();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { syncTimer(); return; }
    if (active && loadedDay && loadedDay !== motivationDate()) void load();
    else syncTimer();
  });
  reducedMotion.addEventListener('change', syncTimer);
  return { setActive(value) {
    active = value;
    if (active && (!loaded || loadedDay !== motivationDate())) void load();
    syncTimer();
  } };
}
