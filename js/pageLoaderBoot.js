(() => {
  void import("./performanceTelemetry.js").catch(() => {});
  window.__alvisaEarlyErrors = [];
  const capture = (kind, reason, context = {}) => {
    const message = String(reason?.message || reason || "");
    const entry = { kind, message, stack: String(reason?.stack || ""), ...context };
    if (!window.__alvisaErrorLoggerReady && window.__alvisaEarlyErrors.length < 5) window.__alvisaEarlyErrors.push(entry);
    void import("./features/runtimeErrorNotice.js").then(({ showRuntimeError }) => showRuntimeError(entry)).catch(() => {});
  };
  window.addEventListener("error", (event) => {
    if (event.message) capture("window_error", event.error || event.message,
      { source: event.filename, line: event.lineno, column: event.colno });
  });
  window.addEventListener("unhandledrejection", (event) => capture("unhandled_rejection", event.reason));

  const cachedAt = document.documentElement.dataset.cachedAt;
  if (cachedAt) {
    const banner = document.createElement("p");
    banner.style.cssText = "margin:0;padding:10px 16px;background:#352632;color:#dfc48d;font:13px/1.5 system-ui";
    banner.textContent = `Сохранённая версия страницы от ${new Date(cachedAt).toLocaleString("ru-RU")}. Данные учётной записи загружаются отдельно.`;
    document.body.prepend(banner);
  }
  const festiveBoot = import("./features/festiveBootstrap.js");
  void festiveBoot.catch(() => {});
  if (document.documentElement.dataset.pageLoading === "local" || /\/$|\/index\.html$/.test(location.pathname)) {
    document.getElementById("alvisaPageLoader")?.remove();
    return;
  }
  const loader = document.getElementById("alvisaPageLoader");
  if (!loader) return;

  loader.innerHTML = `
    <div class="alvisa-page-loader-inner">
      <img class="alvisa-page-loader-icon" alt="" />
      <div class="alvisa-page-loader-title">ALVISA SALARY</div>
      <div class="alvisa-page-loader-status" data-loader-status>Загружаем данные…</div>
      <div class="alvisa-page-loader-progress">
        <div class="alvisa-page-loader-track" role="progressbar" aria-label="Загрузка данных" aria-valuemin="0" aria-valuemax="100" aria-valuenow="8">
          <span class="alvisa-page-loader-bar"></span>
        </div>
        <span class="alvisa-page-loader-percent" data-loader-percent>8%</span>
      </div>
      <button class="alvisa-page-loader-retry" type="button">Обновить страницу</button>
    </div>`;

  void festiveBoot.then(({ updateFestiveLoader }) => updateFestiveLoader()).catch(() => {
    const image = loader.querySelector(".alvisa-page-loader-icon");
    if (image) image.src = "./images/app-icon-512.png";
  });

  loader.querySelector(".alvisa-page-loader-retry")?.addEventListener("click", () => location.reload());

  try {
    const hasSession = Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key));
    if (!hasSession) return;
    document.documentElement.classList.add("alvisa-loader-primed");
    window.__alvisaLoaderSafetyTimer = setTimeout(() => {
      if (!document.body.contains(loader) || loader.classList.contains("is-leaving")) return;
      loader.classList.add("is-slow");
      void import("./features/offlineTimesheets.js").then(({ offerOfflineTimesheet }) =>
        offerOfflineTimesheet(loader)).catch(() => {});
      const status = loader.querySelector("[data-loader-status]");
      if (status) status.textContent = "Не удалось запустить страницу. Проверьте VPN и обновите её.";
    }, 20000);
  } catch {
    // Private browsing may deny localStorage access; the regular loader can still activate later.
  }
})();
