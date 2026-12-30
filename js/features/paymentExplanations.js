import { normalizeTaxRate } from "../calc.js";

const number = (value) => Number.isFinite(value)
  ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)
  : "—";
const rub = (value) => `${number(value)} ₽`;

export function explainPayment(id, context = {}) {
  const c = context.calculated;
  const taxRate = normalizeTaxRate(c?.taxRate);
  const netFactor = 1 - taxRate;
  const percent = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(taxRate * 100);
  const factor = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 6 }).format(netFactor);
  const january = context.month === 0;
  const januaryNote = january ? " В январе праздничные смены целиком, включая ночные часы, оплачиваются с остатком и не входят в аванс." : "";
  const descriptions = {
    hourRateNet: ["Часовая ставка на руки", `Оклад с учётом вредности делим на календарную норму месяца, добавляем премию 35% и вычитаем налог ${percent}%. Это стоимость обычного часа с премией.`],
    nightHourNet: ["Стоимость ночного часа", "К обычному часу с премией прибавляем ночную надбавку: 40% часовой ставки оклада после налога. Поэтому ночной час дороже дневного."],
    holidayExtraGross: ["Доплата за праздники", "Обычная оплата праздничных часов, премия и ночные уже входят в основные начисления. Здесь добавляется ещё одна тарифная ставка за праздничные часы; премия и ночная надбавка повторно не начисляются. Доплата выплачивается с остатком, а не с авансом. Это расчётная оценка сайта; расчётка может отличаться."],
    baseFactGross: ["Оклад за отработанное время", `Оклад с учётом вредности делим на календарную норму месяца и умножаем на все отработанные часы: дневные и ночные. Из результата вычитаем ${percent}% налога.`],
    bonusGross: ["Премия", "Премия составляет 35% оклада за фактически отработанные часы. Здесь показана сумма после налога. В прогнозе премия включена в остаток."],
    nightExtraGross: ["Ночная надбавка", "За каждый ночной час прибавляем 40% часовой ставки оклада. Здесь только надбавка после налога: обычная оплата этих часов уже входит в другие суммы."],
    grossPay: ["Автоматический расчёт", "Складываем оклад за факт, премию, ночную надбавку и праздничную доплату после налога. Это прогноз по часам табеля. Отпускные, больничные и другие фактические выплаты в этот авторасчёт не входят."],
    taxPay: ["Расчётный налог", `Сайт считает ${percent}% от суммы начислений до налога, включая премию, ночные и праздничные доплаты. Ставка задаётся в профиле; по умолчанию 13%. Вычеты и прогрессивная шкала автоматически не рассчитываются.`],
    advancePay: ["Аванс", "Берём часы с 1-го по 15-е включительно. Оплачиваем их по окладу после налога и добавляем ночную надбавку за ночные часы этого периода. Премия и дополнительная праздничная оплата остаются в остатке." + januaryNote],
    remainingPay: ["Остаток", "Из автоматического расчёта за весь месяц вычитаем расчётный аванс. Поэтому сюда попадают премия и дополнительная оплата праздников, даже если праздничные смены были в первой половине месяца." + januaryNote],
    vacationPayEstimate: ["Предполагаемые отпускные", "Оценка основана на подтверждённых выплатах за 12 предыдущих месяцев. Сайт исключает выплаты и периоды отпусков, больничных и других отсутствий, рассчитывает средний дневной заработок и умножает его на оплачиваемые дни ОТ. Обычные выходные внутри отпуска учитываются, официальные праздники исключаются. При недостатке истории оценка не показывается."],
    paymentCountdownValue: ["Ближайшая выплата", "Счётчик идёт до 13:00 по Москве в ближайшую плановую дату выплаты: 25-го числа — аванс, 10-го следующего месяца — остаток. Если дата выпадает на выходной или праздник, сайт переносит её на предыдущий рабочий день. Это ориентир, а не подтверждение банковского перевода."],
  };
  const entry = descriptions[id];
  if (!entry) return null;
  if (c?.payPeriods?.length && !['vacationPayEstimate', 'paymentCountdownValue'].includes(id)) {
    return { title: entry[0], message: 'В этом месяце условия оплаты заданы по датам. Каждый период рассчитывается отдельно по своей ставке, затем суммы складываются. Премия, ночные и праздники относятся к часам соответствующего периода.' + (['advancePay', 'remainingPay'].includes(id) ? januaryNote : ''),
      detail: c.payPeriods.map(p => `${p.from} — ${p.through}: оклад ${rub(p.oklad)}, вредность ${number(p.hazardRate * 100)}%, ${number(p.workedHours)} ч, расчётно на руки ${rub(p.net)}.`).join('\n') + `\nЗа месяц: ${rub(c.net)}; аванс: ${rub(c.advance)}; остаток: ${rub(c.remaining)}. Подтверждённые фактические выплаты имеют приоритет.` };
  }
  let detail = "";
  if (c) {
    const oklad = c.effectiveOkladSnapshot;
    const rate = oklad / c.monthNorm;
    const amounts = {
      hourRateNet: `${rub(oklad)} ÷ ${number(c.monthNorm)} ч × 1,35 × ${factor} = ${rub(c.hourRateNet)} за час.`,
      nightHourNet: `${rub(c.hourRateNet)} + ${rub(rate * 0.4 * netFactor)} = ${rub(c.nightHourNet)} за час.`,
      baseFactGross: `${rub(oklad)} ÷ ${number(c.monthNorm)} ч × ${number(c.workedHours)} ч × ${factor} = ${rub(c.baseFactGross * netFactor)}.`,
      bonusGross: `${rub(c.baseFactGross)} × 35% × ${factor} = ${rub(c.bonusGross * netFactor)}.`,
      nightExtraGross: `${rub(rate)} × ${number(c.workedNightHours)} ночных ч × 40% × ${factor} = ${rub(c.nightExtraGross * netFactor)}.`,
      holidayExtraGross: `${number(context.holiday?.hDay ?? 0)} дневных и ${number(context.holiday?.hNight ?? 0)} ночных праздничных часов. Доплата после налога: ${rub(c.holidayExtraGross * netFactor)}.`,
      grossPay: `Оклад: ${rub(c.baseFactGross * netFactor)}; премия: ${rub(c.bonusGross * netFactor)}; ночные: ${rub(c.nightExtraGross * netFactor)}; праздники: ${rub(c.holidayExtraGross * netFactor)}. Всего: ${rub(c.net)}.`,
      taxPay: `${rub(c.gross)} × ${percent}% = ${rub(c.tax)}.`,
      advancePay: `С 1-го по 15-е${january ? ', без праздничных смен' : ''}: ${number(context.firstHalfDay)} дневных и ${number(context.firstHalfNight)} ночных часов. Расчётный аванс: ${rub(c.advance)}.`,
      remainingPay: `${rub(c.net)} − ${rub(c.advance)} = ${rub(c.remaining)}.`,
    };
    detail = amounts[id] || "";
    if (detail && c.hazardRate > 0) detail += ` В используемом окладе учтена вредность ${number(c.hazardRate * 100)}%.`;
  } else if (!["vacationPayEstimate", "paymentCountdownValue"].includes(id)) {
    detail = "Для примера расчёта заполните оклад и часы табеля.";
  }
  if (["advancePay", "remainingPay"].includes(id) && !context.draft) {
    detail += " Если внесены подтверждённые фактические суммы, карточка показывает их; приведённый здесь расчёт остаётся прогнозом.";
  }
  return { title: entry[0], message: entry[1], detail };
}

export function setupPaymentExplanations({ getContext, ensureAccess }) {
  let opening = false;
  for (const card of document.querySelectorAll(".pay-metrics-grid > div")) {
    const value = card.querySelector("[id]");
    if (!value || !explainPayment(value.id)) continue;
    card.classList.add("payment-explained");
    card.removeAttribute("title");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "payment-help";
    button.textContent = "?";
    button.setAttribute("aria-label", `Как считается: ${explainPayment(value.id).title}`);
    button.addEventListener("click", async () => {
      if (opening) return;
      opening = true;
      try {
        if (!(await ensureAccess())) return;
        const explanation = explainPayment(value.id, getContext());
        const dialog = document.createElement("dialog");
        dialog.className = "payment-explanation-dialog";
        const header = document.createElement("header");
        const title = document.createElement("h2");
        title.id = "paymentExplanationTitle";
        title.textContent = explanation.title;
        dialog.setAttribute("aria-labelledby", title.id);
        const close = document.createElement("button");
        close.type = "button";
        close.textContent = "×";
        close.setAttribute("aria-label", "Закрыть объяснение");
        close.addEventListener("click", () => dialog.close());
        header.append(title, close);
        const body = document.createElement("div");
        body.className = "payment-explanation-body";
        for (const text of [explanation.message, explanation.detail]) {
          if (!text) continue;
          const p = document.createElement("p");
          p.textContent = text;
          body.append(p);
        }
        dialog.append(header, body);
        dialog.addEventListener("close", () => { dialog.remove(); button.focus(); });
        dialog.addEventListener("click", (event) => {
          const rect = dialog.getBoundingClientRect();
          if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) dialog.close();
        });
        document.body.append(dialog);
        dialog.showModal();
      } finally { opening = false; }
    });
    card.append(button);
  }
}
