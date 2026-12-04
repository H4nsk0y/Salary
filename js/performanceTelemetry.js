const PAGES = new Set(["index", "calculator", "help", "support", "updates", "budget-help", "timesheet-training", "screen-saver", "table", "admin", "profile", "settings", "budget", "budget-archive", "schedule", "checklist", "checklist-history", "owner", "owner-users", "owner-analytics", "owner-ideas", "owner-status", "schedule-lab"]);
const PHASES = new Set(["shell", "profile", "data", "render", "ready", "api"]);
const samples = new Map();
let sent = false;
let scheduled = false;

export function recordPageTiming(phase, duration, outcome = "ok") {
  if (sent || !PHASES.has(phase) || !Number.isFinite(duration) || duration < 0) return;
  const ms = Math.min(120000, Math.round(duration));
  if (!samples.has(phase) || samples.get(phase).ms < ms) {
    samples.set(phase, { phase, ms, outcome: outcome === "failed" ? "failed" : "ok" });
  }
}

export function beginPageTiming(phase) {
  const started = performance.now();
  let ended = false;
  return (outcome = "ok") => {
    if (ended) return;
    ended = true;
    recordPageTiming(phase, performance.now() - started, outcome);
  };
}

export function performanceBatch(pathname, mobile) {
  const page = (String(pathname).split("/").pop() || "index.html").replace(/\.html$/, "");
  if (!PAGES.has(page)) return null;
  return { p_page: page, p_device: mobile ? "mobile" : "desktop", p_samples: [...samples.values()] };
}

export function finishPageTiming(outcome = "ok") {
  if (typeof window === "undefined" || document.hidden) return;
  recordPageTiming("ready", performance.now(), outcome);
  if (scheduled || navigator.doNotTrack === "1" || window.doNotTrack === "1") return;
  scheduled = true;
  // One small batch per visit, after initial rendering. No URLs, inputs, identity or money.
  setTimeout(async () => {
    if (navigator.onLine === false) return;
    try {
      if (!Object.keys(localStorage).some(key => /^sb-.+-auth-token$/.test(key))) return;
    } catch { return; }
    const batch = performanceBatch(location.pathname, matchMedia("(pointer: coarse)").matches || innerWidth < 768);
    if (!batch?.p_samples.length) return;
    sent = true;
    try {
      const { reportPagePerformance } = await import("./db.js");
      await reportPagePerformance(batch);
    } catch { /* Optional diagnostics must never block the application or report themselves as errors. */ }
  }, 3000);
}

if (typeof window !== "undefined") {
  const shellReady = () => {
    recordPageTiming("shell", performance.now());
    if (document.documentElement.dataset.pageLoading === "local") {
      requestAnimationFrame(() => requestAnimationFrame(() => finishPageTiming()));
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", shellReady, { once: true });
  else shellReady();
}
