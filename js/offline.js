import "./features/festiveBootstrap.js";
import { loadOfflineTimesheet, offlineUserId } from "./features/offlineTimesheets.js";
import { POSITION_OPTIONS } from "./features/employeeProfileOptions.js";

document.getElementById("offlineRetryBtn")?.addEventListener("click", () => {
  window.location.reload();
});

const query = new URLSearchParams(location.search);
const actions = document.getElementById("offlineActions");
const container = document.getElementById("offlineTimesheet");
const initialUserId = offlineUserId();
const page = query.get("timesheet");
const snapshot = loadOfflineTimesheet(page, {departmentKey:query.get('department') || '',year:query.has('year')?query.get('year'):undefined,month:query.has('month')?query.get('month'):undefined});

function addLink(label, href) {
  const link = document.createElement("a");
  link.textContent = label;
  link.href = href;
  actions.append(link);
}

if (snapshot && (!query.has("saved") || query.get("saved") === snapshot.savedAt)) {
  document.querySelector("main").classList.add("has-timesheet");
  document.querySelector("h1").textContent = snapshot.title;
  const period = new Date(snapshot.year, snapshot.month, 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  document.querySelector("p").textContent = `${period}. Копия от ${new Date(snapshot.savedAt).toLocaleString("ru-RU")}. Только чтение: данные могли измениться, эта копия не отправляется в базу.`;
  document.getElementById("offlineRetryBtn").hidden = true;
  const target = new URL(`${page}.html`, location.href);
  target.searchParams.set("year", snapshot.year);
  target.searchParams.set("month", snapshot.month);
  if (snapshot.departmentKey) target.searchParams.set("department", snapshot.departmentKey);
  addLink("Загрузить актуальный табель", target.href);
  const scroll = document.createElement("div");
  scroll.className = "offline-scroll";
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", "Сохранённый табель, только чтение");
  const table = document.createElement("table");
  const head = table.createTHead().insertRow();
  const cell = (row, tag, value) => {
    const element = document.createElement(tag);
    element.textContent = String(value ?? "");
    row.append(element);
    return element;
  };
  cell(head, "th", "Сотрудник / смена");
  const days = new Date(snapshot.year, snapshot.month + 1, 0).getDate();
  for (let day = 1; day <= days; day++) cell(head, "th", day);
  const body = table.createTBody();
  for (const employee of snapshot.rows) {
    for (const [key, label] of [["day", "День"], ["night", "Ночь"]]) {
      const row = body.insertRow();
      const name = cell(row, "th", `${employee.name} · ${label}`);
      name.scope = "row";
      if (employee.position) {
        const position = document.createElement("small");
        position.textContent = POSITION_OPTIONS.find(([value]) => value === employee.position)?.[1] || employee.position;
        name.append(position);
      }
      for (let i = 0; i < days; i++) cell(row, "td", employee[key]?.[i]);
    }
  }
  scroll.append(table);
  container.append(scroll);
  container.hidden = false;
} else {
  for (const type of ["table", "admin"]) {
    const cached = loadOfflineTimesheet(type);
    if (cached) addLink(`${cached.title} · ${new Date(cached.savedAt).toLocaleString("ru-RU")}`, `offline.html?timesheet=${type}`);
  }
  // Only static HTML is stored by the service worker; private account data is never in it.
  if ("caches" in window && !location.pathname.endsWith("/offline.html")) {
    const original = new URL(location.href);
    original.search = "";
    void caches.match(original.href).then((response) => {
      const savedAt = response?.headers.get("X-Alvisa-Saved-At");
      if (!savedAt) return;
      const target = new URL(location.href);
      target.searchParams.set("cached-page", "1");
      addLink(`Открыть сохранённую страницу от ${new Date(savedAt).toLocaleString("ru-RU")}`, target.href);
    }).catch(() => {});
  }
}

window.addEventListener("storage", () => {
  if (offlineUserId() !== initialUserId) {
    container.replaceChildren();
    actions.replaceChildren();
    document.querySelector("h1").textContent = "Сеанс изменился";
    document.querySelector("p").textContent = "Откройте страницу заново под своей учётной записью.";
  }
});
