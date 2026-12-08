const select = document.getElementById("tableZoom");
const trigger = document.getElementById("tableZoomButton");
const menu = document.createElement("div");
menu.id = "tableZoomMenu";
menu.className = "admin-zoom-menu";
menu.setAttribute("role", "listbox");
menu.setAttribute("aria-label", "Масштаб табеля");
menu.hidden = true;
document.body.append(menu);
function closeMenu(restoreFocus = false) {
  menu.hidden = true;
  trigger?.setAttribute("aria-expanded", "false");
  if (restoreFocus) trigger?.focus();
}
const options = [...(select?.options || [])].map(option => {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("role", "option");
  button.tabIndex = -1;
  button.dataset.value = option.value;
  button.textContent = option.textContent;
  button.addEventListener("click", () => { setMode(option.value); closeMenu(true); });
  menu.append(button);
  return button;
});
function openMenu() {
  if (!trigger) return;
  menu.hidden = false;
  const rect = trigger.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - 168))}px`;
  menu.style.top = `${Math.min(rect.bottom + 5, Math.max(8, innerHeight - menu.offsetHeight - 8))}px`;
  trigger.setAttribute("aria-expanded", "true");
  (options.find(option => option.dataset.value === mode) || options[0])?.focus();
}
trigger?.addEventListener("click", () => menu.hidden ? openMenu() : closeMenu());
trigger?.addEventListener("keydown", event => {
  if (["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); openMenu(); }
});
menu.addEventListener("keydown", event => {
  if (["Escape", "Tab"].includes(event.key)) { closeMenu(true); if (event.key === "Escape") event.preventDefault(); return; }
  const index = options.indexOf(document.activeElement);
  const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
    : event.key === "ArrowDown" ? (index + 1) % options.length
    : event.key === "ArrowUp" ? (index + options.length - 1) % options.length : -1;
  if (next >= 0) { event.preventDefault(); options[next].focus(); }
});
document.addEventListener("pointerdown", event => { if (!menu.contains(event.target) && !trigger?.contains(event.target)) closeMenu(); });
window.addEventListener("resize", () => closeMenu());
window.addEventListener("scroll", event => {
  if (!(event.target instanceof Node && menu.contains(event.target))) closeMenu();
}, true);
const tables = [...document.querySelectorAll(".admin-matrix")];
const desktop = matchMedia("(min-width: 768px) and (pointer: fine)");
const key = "alvisa.admin.table-zoom";
let mode = "80";
try { mode = localStorage.getItem(key) || mode; } catch { /* Optional preference. */ }
if (mode !== "fit" && ![40,50,60,70,80,90,100,110,120].includes(Number(mode))) mode = "80";

function apply() {
  for (const table of tables) {
    let scale = desktop.matches ? Number(mode) / 100 : 1;
    if (desktop.matches && mode === "fit") {
      const current = Number(table.style.zoom) || 1;
      const width = table.getBoundingClientRect().width / current;
      scale = width > 0 ? Math.max(.25, Math.min(1, (table.parentElement.clientWidth - 2) / width)) : .8;
    }
    table.style.zoom = String(scale);
  }
  if (select) select.value = mode;
  const label = trigger?.querySelector("[data-zoom-label]");
  if (label) label.textContent = select?.selectedOptions[0]?.textContent || `${mode}%`;
  for (const option of options) option.setAttribute("aria-selected", String(option.dataset.value === mode));
  window.dispatchEvent(new Event("alvisa:table-zoom"));
}

function setMode(value) {
  mode = String(value);
  try { localStorage.setItem(key, mode); } catch { /* Optional preference. */ }
  apply();
}

function step(direction) {
  const scale = mode === "fit" ? (Number(tables[0]?.style.zoom) || .8) * 100 : Number(mode);
  setMode(Math.max(40, Math.min(120, Math.round(scale / 10) * 10 + direction * 10)));
}

select?.addEventListener("change", () => setMode(select.value));
document.querySelectorAll("[data-table-zoom]").forEach(button => {
  button.addEventListener("click", () => step(button.dataset.tableZoom === "in" ? 1 : -1));
});
for (const table of tables) {
  table.parentElement.addEventListener("wheel", event => {
    if (!desktop.matches || !(event.ctrlKey || event.shiftKey) || !event.deltaY) return;
    event.preventDefault();
    step(event.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  new MutationObserver(() => apply()).observe(table.tBodies[0], { childList: true });
}
const observer = new ResizeObserver(() => apply());
for (const table of tables) observer.observe(table.parentElement);
desktop.addEventListener("change", apply);
apply();
