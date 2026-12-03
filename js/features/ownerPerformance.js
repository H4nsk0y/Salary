import { ownerPagePerformance } from "../db.js";

const PHASE_LABELS = { shell: "HTML и запуск", profile: "Сессия и профиль", data: "Получение табеля", render: "Отрисовка табеля", ready: "Полное открытие", api: "Самый долгий запрос к БД" };
const PAGE_LABELS = { index: "Главная", table: "Личный табель", admin: "Табель отдела", profile: "Профиль", budget: "Бюджет", schedule: "Смены", checklist: "Чек-лист", calculator: "Калькулятор", settings: "Настройки" };

export async function loadOwnerPerformance() {
  const status = document.getElementById("performanceStatus");
  const body = document.getElementById("performanceRows");
  if (!status || !body) return;
  status.textContent = "Загружаем сводку…";
  try {
    const rows = await ownerPagePerformance();
    body.replaceChildren();
    for (const row of rows) {
      const tr = document.createElement("tr");
      const sampleCount = Number(row.samples) || 0;
      const values = [PAGE_LABELS[row.page] || row.page, PHASE_LABELS[row.phase] || row.phase,
        row.device === "mobile" ? "Телефон / планшет" : "Компьютер", row.outcome === "failed" ? "Сбой" : "Успешно",
        sampleCount, `${(Number(row.avg_ms) / 1000).toFixed(2)} с`, `${(Number(row.max_ms) / 1000).toFixed(2)} с`,
        `${sampleCount ? Math.round(Number(row.slow_samples) / sampleCount * 100) : 0}%`];
      for (const value of values) {
        const td = document.createElement("td");
        td.textContent = String(value);
        td.className = "border-b border-white/10 px-3 py-3 text-sm text-slate-300";
        tr.append(td);
      }
      body.append(tr);
    }
    status.textContent = rows.length
      ? "Последние 7 дней. Медленно — от 3 секунд. При малом числе замеров выводы предварительные."
      : "Замеров пока нет. Они появятся после новых открытий страниц авторизованными пользователями.";
  } catch (error) {
    status.textContent = /PGRST202|schema cache|owner_page_performance/i.test(String(error?.message || ""))
      ? "Для сбора сводки нужно установить supabase-sql/087_page_performance.sql."
      : "Сводка скорости временно недоступна. Остальная аналитика работает отдельно.";
  }
}
