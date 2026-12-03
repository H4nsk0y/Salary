import { classifyClientError } from "../clientErrorInsights.js";

let shown = false;

export function showRuntimeError({ kind, message, stack }) {
  if (shown || !message || /abort|NO_SESSION|failed to fetch$|networkerror|load failed$/i.test(message)) return;
  shown = true;
  const insight = classifyClientError({ kind, message, stack });
  const notice = document.createElement("aside");
  notice.setAttribute("role", "alert");
  notice.id = "alvisaRuntimeError";
  notice.style.cssText = "position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483647;width:min(440px,calc(100vw - 24px));padding:16px;border:1px solid #a34a67;border-radius:8px;background:#15191d;color:#f1eee8;font:13px/1.5 Inter,system-ui,sans-serif;box-shadow:0 12px 40px #0008";
  const title = document.createElement("strong");
  title.textContent = insight.title;
  const description = document.createElement("p");
  description.textContent = insight.explanation;
  const hint = document.createElement("p");
  hint.textContent = `Перед обновлением скопируйте несохранённые правки. Код: ${insight.code}.`;
  hint.style.color = "#dfc48d";
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "Закрыть";
  close.style.cssText = "min-height:40px;padding:8px 14px;border:1px solid #555;border-radius:5px;background:#24282c;color:inherit;font:inherit;cursor:pointer";
  close.addEventListener("click", () => { notice.remove(); shown = false; });
  notice.append(title, description, hint, close);
  (document.body || document.documentElement).append(notice);
}
