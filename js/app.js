import { computeSalary, parseNumber, TAX_RATE, NIGHT_EXTRA_RATE, BONUS_RATE, normalizeTaxRate } from "./calc.js";

document.body.classList.add("is-loaded");

const form = document.getElementById("salaryForm");
const errorBox = document.getElementById("errorBox");
const resetBtn = document.getElementById("resetBtn");

const loginLink = document.getElementById("loginLink");
const logoutBtn = document.getElementById("logoutBtn");
const adminLink = document.getElementById("adminLink");
const calculatorSignupPrompt = document.getElementById("calculatorSignupPrompt");

const els = {
  oklad: document.getElementById("oklad"),
  taxPercent: document.getElementById("taxPercent"),
  normHours: document.getElementById("normHours"),
  workedHours: document.getElementById("workedHours"),
  nightHours: document.getElementById("nightHours"),

  firstHalfHours: document.getElementById("firstHalfHours"),
  firstHalfNightHours: document.getElementById("firstHalfNightHours"),

  holidayToggle: document.getElementById("holidayToggle"),
  holidayFields: document.getElementById("holidayFields"),
  holidayShifts: document.getElementById("holidayShifts"),
  holidayNightShifts: document.getElementById("holidayNightShifts"),

  net: document.getElementById("net"),
  summary: document.getElementById("summary"),

  hourRate: document.getElementById("hourRate"),
  baseFact: document.getElementById("baseFact"),
  bonus: document.getElementById("bonus"),
  nightExtra: document.getElementById("nightExtra"),

  advance: document.getElementById("advance"),
  remaining: document.getElementById("remaining"),
};

const prefersReducedMotion =
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

const HOLIDAY_SHIFT_HOURS = 11;
const HOLIDAY_NIGHT_HOURS_PER_SHIFT = 7;
const HOLIDAY_MULTIPLIER = 2;

let profileRole = "user";
let profileOklad = null;
let profileTaxRate = TAX_RATE;
let taxRateTouched = false;
const rubFormatters = new Map();
const numberAnimationFrames = new WeakMap();

function getRubFormatter(digits = 0) {
  const precision = Number.isInteger(digits) ? digits : 0;
  if (!rubFormatters.has(precision)) {
    rubFormatters.set(precision, new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: precision,
    }));
  }
  return rubFormatters.get(precision);
}

function formatRub(value, digits) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return getRubFormatter(digits).format(n);
}

function formatApproxRub(value, digits) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `~ ${formatRub(n, digits)}`;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function bump(el) {
  if (prefersReducedMotion || !el) return;
  el.classList.remove("pop");
  el.offsetWidth;
  el.classList.add("pop");
}

function animateNumber(el, to, formatter, durationMs = 520) {
  if (!el) return;

  const activeFrame = numberAnimationFrames.get(el);
  if (activeFrame) {
    cancelAnimationFrame(activeFrame);
    numberAnimationFrames.delete(el);
  }

  if (prefersReducedMotion || !Number.isFinite(to)) {
    el.textContent = formatter(to);
    el.dataset.value = String(to);
    return;
  }

  const from = Number.isFinite(Number(el.dataset.value)) ? Number(el.dataset.value) : 0;
  if (Math.abs(to - from) < 0.01) {
    el.textContent = formatter(to);
    el.dataset.value = String(to);
    return;
  }

  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / durationMs);
    const k = easeOutCubic(t);
    const v = from + (to - from) * k;
    el.textContent = formatter(v);
    if (t < 1) numberAnimationFrames.set(el, requestAnimationFrame(tick));
    else {
      el.textContent = formatter(to);
      el.dataset.value = String(to);
      numberAnimationFrames.delete(el);
    }
  }
  numberAnimationFrames.set(el, requestAnimationFrame(tick));
}

function setError(msg) {
  if (!msg) {
    errorBox.classList.add("hidden");
    errorBox.textContent = "";
    errorBox.classList.remove("shake");
    return;
  }
  errorBox.classList.remove("hidden");
  errorBox.textContent = msg;
  errorBox.classList.remove("shake");
  errorBox.offsetWidth;
  errorBox.classList.add("shake");
}

function setHolidayUI(open) {
  if (!els.holidayFields || !els.holidayToggle) return;
  els.holidayFields.classList.toggle("is-open", open);
  els.holidayToggle.setAttribute("aria-expanded", open ? "true" : "false");
}

function isIntegerLike(n) {
  return Number.isFinite(n) && Math.floor(n) === n;
}

function readInput() {
  const taxPercentRaw = String(els.taxPercent?.value ?? "13").trim();
  const taxRate = taxPercentRaw ? parseNumber(taxPercentRaw) / 100 : TAX_RATE;
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 1) return { ok: false, error: "Налог должен быть от 0 до 100%." };
  const oklad = parseNumber(els.oklad.value);
  const normHours = parseNumber(els.normHours.value);
  const workedHours = parseNumber(els.workedHours.value);
  const nightHours = parseNumber(els.nightHours.value);

  const firstHalfHoursRaw = els.firstHalfHours ? parseNumber(els.firstHalfHours.value) : 0;
  const firstHalfNightHoursRaw = els.firstHalfNightHours ? parseNumber(els.firstHalfNightHours.value) : 0;

  const firstHalfTouched =
    (els.firstHalfHours?.value?.trim?.() ?? "") !== "" ||
    (els.firstHalfNightHours?.value?.trim?.() ?? "") !== "";

  const holidayEnabled = Boolean(els.holidayToggle?.checked);
  const holidayShiftsRaw = els.holidayShifts ? parseNumber(els.holidayShifts.value) : 0;
  const holidayNightShiftsRaw = els.holidayNightShifts ? parseNumber(els.holidayNightShifts.value) : 0;

  const holidayShifts = holidayEnabled ? holidayShiftsRaw : 0;
  const holidayNightShifts = holidayEnabled ? holidayNightShiftsRaw : 0;

  const bad = [];
  if (Number.isNaN(oklad)) bad.push("Оклад");
  if (Number.isNaN(normHours)) bad.push("Норма часов");
  if (Number.isNaN(workedHours)) bad.push("Отработано часов");
  if (Number.isNaN(nightHours)) bad.push("Ночных часов");
  if (els.firstHalfHours && Number.isNaN(firstHalfHoursRaw)) bad.push("Часы за первую половину");
  if (els.firstHalfNightHours && Number.isNaN(firstHalfNightHoursRaw)) bad.push("Ночные часы за первую половину");
  if (holidayEnabled && Number.isNaN(holidayShiftsRaw)) bad.push("Смен в праздники");
  if (holidayEnabled && Number.isNaN(holidayNightShiftsRaw)) bad.push("Ночных смен в праздники");

  if (bad.length) {
    return { ok: false, error: `Проверьте поля: ${bad.join(", ")}. Используйте только числа.` };
  }

  if (firstHalfNightHoursRaw > firstHalfHoursRaw) {
    return { ok: false, error: "Ночные часы за первую половину не могут быть больше часов за первую половину." };
  }

  if (holidayEnabled) {
    if (!(holidayShifts >= 0)) return { ok: false, error: "Количество праздничных смен должно быть числом ≥ 0." };
    if (!(holidayNightShifts >= 0)) return { ok: false, error: "Количество ночных праздничных смен должно быть числом ≥ 0." };
    if (!isIntegerLike(holidayShifts) || !isIntegerLike(holidayNightShifts)) {
      return { ok: false, error: "Праздничные смены должны быть целым числом (0, 1, 2...)."};
    }
    if (holidayNightShifts > holidayShifts) {
      return { ok: false, error: "Ночных праздничных смен не может быть больше общего количества праздничных смен." };
    }
  }

  return {
    ok: true,
    input: {
      taxRate,
      oklad,
      normHours,
      workedHours,
      nightHours,
      firstHalfHours: firstHalfHoursRaw,
      firstHalfNightHours: firstHalfNightHoursRaw,
      firstHalfTouched,
      holidayEnabled,
      holidayShifts,
      holidayNightShifts,
    },
  };
}

function renderEmpty() {
  const targets = [
    els.net,
    els.hourRate,
    els.baseFact,
    els.bonus,
    els.nightExtra,
    els.advance,
    els.remaining,
  ];
  for (const el of targets) {
    if (el) {
      el.textContent = "—";
      delete el.dataset.value;
    }
  }
  if (els.summary) els.summary.textContent = "";
}

function computeHolidayExtraGross(oklad, normHours, holidayShifts, holidayNightShifts) {
  const dayShifts = Math.max(0, holidayShifts - holidayNightShifts);
  const nightShifts = Math.max(0, holidayNightShifts);

  const baseHourRateGross = oklad / normHours;
  const hourlyWithBonusGross = (oklad * (1 + BONUS_RATE)) / normHours;

  const dayShiftGross = hourlyWithBonusGross * HOLIDAY_SHIFT_HOURS;
  const nightShiftGross =
    hourlyWithBonusGross * HOLIDAY_SHIFT_HOURS +
    baseHourRateGross * NIGHT_EXTRA_RATE * HOLIDAY_NIGHT_HOURS_PER_SHIFT;

  const baseGross = dayShiftGross * dayShifts + nightShiftGross * nightShifts;
  return baseGross * (HOLIDAY_MULTIPLIER - 1);
}

function computeAdvanceApproxNet(oklad, normHours, firstHalfHours, firstHalfNightHours, taxRate = TAX_RATE) {
  const baseNetHourly = (oklad * (1 - taxRate)) / normHours;
  const nightExtraNetHourly = (oklad / normHours) * NIGHT_EXTRA_RATE * (1 - taxRate);
  return baseNetHourly * firstHalfHours + nightExtraNetHourly * firstHalfNightHours;
}

function render() {
  const parsed = readInput();
  if (!parsed.ok) {
    setError(parsed.error);
    renderEmpty();
    return;
  }

  setHolidayUI(Boolean(parsed.input.holidayEnabled));

  const calc = computeSalary({
    taxRate: parsed.input.taxRate,
    oklad: parsed.input.oklad,
    normHours: parsed.input.normHours,
    workedHours: parsed.input.workedHours,
    nightHours: parsed.input.nightHours,
  });

  if (!calc.ok) {
    setError(calc.error);
    renderEmpty();
    return;
  }

  setError(null);

  const r = calc.result;

  const holidayExtraGross =
    parsed.input.holidayEnabled && parsed.input.holidayShifts > 0
      ? computeHolidayExtraGross(
          parsed.input.oklad,
          parsed.input.normHours,
          parsed.input.holidayShifts,
          parsed.input.holidayNightShifts
        )
      : 0;

  const holidayTax = holidayExtraGross * parsed.input.taxRate;
  const holidayNet = holidayExtraGross - holidayTax;

  const netTotal = r.net + holidayNet;
  const grossTotal = r.gross + holidayExtraGross;
  const taxTotal = r.tax + holidayTax;

  const advanceApprox = parsed.input.firstHalfTouched
    ? computeAdvanceApproxNet(
        parsed.input.oklad,
        parsed.input.normHours,
        parsed.input.firstHalfHours,
        parsed.input.firstHalfNightHours,
        parsed.input.taxRate
      )
    : Number.NaN;

  const remainingApprox = Number.isFinite(advanceApprox) ? netTotal - advanceApprox : Number.NaN;

  animateNumber(els.net, netTotal, (v) => formatRub(v, 0), 560);
  bump(els.net);

  animateNumber(els.hourRate, r.hourRate, (v) => formatRub(v, 0), 520);

  animateNumber(els.baseFact, r.baseFact, (v) => formatRub(v, 0), 520);
  animateNumber(els.bonus, r.bonus, (v) => formatRub(v, 0), 520);
  animateNumber(els.nightExtra, r.nightExtra, (v) => formatRub(v, 0), 520);

  animateNumber(els.advance, advanceApprox, (v) => formatApproxRub(v, 0), 520);
  animateNumber(els.remaining, remainingApprox, (v) => formatApproxRub(v, 0), 520);

  const holidayPart = holidayExtraGross > 0 ? ` • Праздничные: +${formatRub(holidayNet, 0)}` : "";
  els.summary.textContent = `Брутто: ${formatRub(grossTotal, 0)} • Налог: ${formatRub(taxTotal, 0)}${holidayPart}`;
}

function reset() {
  if (els.taxPercent) els.taxPercent.value = String(Number((profileTaxRate * 100).toFixed(4)));
  taxRateTouched = false;
  els.oklad.value = "";
  els.normHours.value = "";
  els.workedHours.value = "";
  els.nightHours.value = "";

  if (els.firstHalfHours) els.firstHalfHours.value = "";
  if (els.firstHalfNightHours) els.firstHalfNightHours.value = "";

  if (els.holidayToggle) els.holidayToggle.checked = false;
  if (els.holidayShifts) els.holidayShifts.value = "";
  if (els.holidayNightShifts) els.holidayNightShifts.value = "";
  setHolidayUI(false);

  render();
}

async function initAuthUI() {
  const { getSession } = await import("./auth.js");
  const session = await getSession();
  if (!session) {
    loginLink?.classList.remove("hidden");
    logoutBtn?.classList.add("hidden");
    adminLink?.classList.add("hidden");
    calculatorSignupPrompt?.classList.remove("hidden");
    return;
  }

  loginLink?.classList.add("hidden");
  logoutBtn?.classList.remove("hidden");
  calculatorSignupPrompt?.classList.add("hidden");
  void import("./presence.js").then(({ startPresenceHeartbeat }) => startPresenceHeartbeat("Калькулятор")).catch(() => {});

  try {
    const { calculatorPrivacyReady } = await import("./features/calculatorPrivacy.js?v=20261203-2");
    const profile = await calculatorPrivacyReady;
    profileRole = profile?.role ?? "user";
    profileOklad = profile?.oklad ?? null;
    profileTaxRate = normalizeTaxRate(profile?.tax_rate);
    if (els.taxPercent && !taxRateTouched) els.taxPercent.value = String(Number((profileTaxRate * 100).toFixed(4)));

    if (profileRole === "admin") adminLink?.classList.remove("hidden");
    else adminLink?.classList.add("hidden");

    // подставляем оклад по умолчанию, если поле пустое
    if (profileOklad != null && String(els.oklad.value ?? "").trim() === "") {
      els.oklad.value = String(profileOklad);
    }
  } catch {
    // ignore
  }
}

logoutBtn?.addEventListener("click", async () => {
  try {
    const { signOut } = await import("./auth.js");
    await signOut();
  } finally {
    location.href = "login.html?next=calculator.html";
  }
});

form.addEventListener("input", render);
const decimalFormatter = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:20});
for (const input of [els.oklad, els.normHours, els.workedHours, els.nightHours, els.firstHalfHours, els.firstHalfNightHours]) {
  if (!input || input.type === 'number') continue;
  input.addEventListener('blur', () => {
    if (!input.value.trim()) return;
    const value = parseNumber(input.value);
    if (Number.isFinite(value)) {
      const formatted = decimalFormatter.format(value);
      if (Object.is(parseNumber(formatted), value)) input.value = formatted;
    }
  });
  input.addEventListener('focus', () => { input.value = input.value.replace(/\s+/g, ''); });
}
els.taxPercent?.addEventListener("input", () => { taxRateTouched = true; });
resetBtn.addEventListener("click", reset);

if (els.holidayToggle) {
  els.holidayToggle.addEventListener("change", () => {
    setHolidayUI(Boolean(els.holidayToggle.checked));
    render();
  });
}

render();
void initAuthUI().then(() => render()).catch(() => {});
