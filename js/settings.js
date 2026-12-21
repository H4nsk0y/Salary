// FILE: /settings.js

import { requireSession } from "./auth.js";
import "./scrollbar.js?v=20260913-2";
import { getMyDepartmentMembershipKey, getMyProfile, updateMyProfileFields } from "./db.js";
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushFailureReason,
  getPushNotificationState,
  sendPushTestNotification,
} from "./pushNotifications.js";
import { reportHandledClientError } from "./errorLogger.js";
import { startPresenceHeartbeat } from "./presence.js";
import { setUiStatus } from "./uiStatus.js";
import { confirmDialog } from "./modal.js";
import {
  getScreenWakeState,
  setScreenWakeEnabled,
  startScreenWakeLock,
} from "./screenWakeLock.js";
import {
  activatePwaUpdate,
  checkForPwaUpdate,
  getPwaState,
  requestPwaInstall,
} from "./pwa.js";
import {
  createMoneyPinSecret,
  hasMoneyPin,
  isMoneyProtectionEnabled,
  requestMoneyPin,
  requestVerifiedMoneyPin,
} from "./moneyPrivacy.js";
import {
  isTimesheetAutosaveDisabled,
  setTimesheetAutosaveDisabled,
  isManualSaveWarningEnabled,
  setManualSaveWarningEnabled,
} from "./features/autosavePreference.js";

const statusPill = document.getElementById("statusPill");
const errorBox = document.getElementById("errorBox");
const hideMoneyToggle = document.getElementById("hideMoneyToggle");
const autoCollapseTablePanelsToggle = document.getElementById("autoCollapseTablePanelsToggle");
const hideCalculatorNavToggle = document.getElementById("hideCalculatorNavToggle");
const disableTimesheetAutosaveToggle = document.getElementById("disableTimesheetAutosaveToggle");
const screenWakeToggle = document.getElementById("screenWakeToggle");
const screenWakeHint = document.getElementById("screenWakeHint");
const egaisFileRemindersRow = document.getElementById("egaisFileRemindersRow");
const egaisFileRemindersToggle = document.getElementById("egaisFileRemindersToggle");
const pushNotificationsBtn = document.getElementById("pushNotificationsBtn");
const pushTestBtn = document.getElementById("pushTestBtn");
const pushNotificationsHint = document.getElementById("pushNotificationsHint");
const pwaInstallBtn = document.getElementById("pwaInstallBtn");
const pwaInstallHint = document.getElementById("pwaInstallHint");
const pwaStatusBadge = document.getElementById("pwaStatusBadge");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const resetSettingsBtn = document.getElementById("resetSettingsBtn");
const manualSaveWarningToggle = document.getElementById("manualSaveWarningToggle");
const manualSaveWarningRow = document.getElementById("manualSaveWarningRow");
const pushStatusBadge = document.getElementById("pushStatusBadge");

function syncManualSaveWarning() {
  manualSaveWarningRow.hidden = !isTimesheetAutosaveDisabled();
  manualSaveWarningToggle.checked = isManualSaveWarningEnabled();
}

let canUseEgaisFileReminders = false;

let currentSettings = {
  hide_money: false,
  money_pin_hash: null,
  money_pin_salt: null,
  auto_collapse_table_panels: false,
  hide_calculator_nav: false,
  egais_file_reminders_enabled: false,
};

let pendingSettings = {
  hide_money: false,
  money_pin_hash: null,
  money_pin_salt: null,
  auto_collapse_table_panels: false,
  hide_calculator_nav: false,
  egais_file_reminders_enabled: false,
};

function cloneSettings(settings) {
  return {
    hide_money: settings?.hide_money === true,
    money_pin_hash: settings?.money_pin_hash ?? null,
    money_pin_salt: settings?.money_pin_salt ?? null,
    auto_collapse_table_panels: settings?.auto_collapse_table_panels === true,
    hide_calculator_nav: settings?.hide_calculator_nav === true,
    egais_file_reminders_enabled: settings?.egais_file_reminders_enabled === true,
  };
}

function syncToggle() {
  if (hideMoneyToggle) {
    hideMoneyToggle.checked = pendingSettings.hide_money === true;
  }

  if (autoCollapseTablePanelsToggle) {
    autoCollapseTablePanelsToggle.checked =
      pendingSettings.auto_collapse_table_panels === true;
  }

  if (hideCalculatorNavToggle) {
    hideCalculatorNavToggle.checked = pendingSettings.hide_calculator_nav === true;
  }

  if (disableTimesheetAutosaveToggle) {
    disableTimesheetAutosaveToggle.checked = isTimesheetAutosaveDisabled();
  }
  syncManualSaveWarning();

  egaisFileRemindersRow?.classList.toggle("hidden", !canUseEgaisFileReminders);
  if (egaisFileRemindersToggle) {
    egaisFileRemindersToggle.checked =
      canUseEgaisFileReminders && pendingSettings.egais_file_reminders_enabled === true;
  }
  syncPendingSettings();
}

function syncPendingSettings() {
  const bindings = { hide_money: hideMoneyToggle, auto_collapse_table_panels: autoCollapseTablePanelsToggle,
    hide_calculator_nav: hideCalculatorNavToggle, egais_file_reminders_enabled: egaisFileRemindersToggle };
  for (const [key, node] of Object.entries(bindings)) {
    const changed = pendingSettings[key] !== currentSettings[key];
    node?.closest('label')?.classList.toggle('has-unsaved-setting', changed);
    if (node) node.dataset.unsaved = String(changed);
  }
  saveSettingsBtn.disabled = JSON.stringify(pendingSettings) === JSON.stringify(currentSettings);
}

function markDirty(text = "Есть несохранённые изменения") {
  syncPendingSettings();
  setStatus(text, "neutral");
}

function setStatus(text, tone = "neutral") {
  setUiStatus(statusPill, text, tone, {
    baseClassName: "status-pill",
    accent: "border",
  });
}

function applyScreenWakeState(state) {
  if (!screenWakeToggle || !screenWakeHint) return;

  screenWakeToggle.checked = state?.enabled === true;
  screenWakeToggle.disabled = !state?.supported;

  if (!state?.supported) {
    screenWakeHint.textContent = "Этот браузер не поддерживает удержание экрана активным.";
    return;
  }

  if (state.enabled && state.active) {
    screenWakeHint.textContent = "Включено на этом устройстве и действует на всех открытых страницах ALVISA SALARY.";
    return;
  }

  if (state.enabled) {
    screenWakeHint.textContent = state.error
      ? "Настройка включена, но браузер или системная политика сейчас не разрешили удерживать экран."
      : "Настройка включена. Она возобновится, когда страница снова будет видна на экране.";
    return;
  }

  screenWakeHint.textContent = "Пока ALVISA SALARY открыт, браузер будет удерживать экран активным, если это разрешено системой.";
}

async function handleScreenWakeToggleChange() {
  if (!screenWakeToggle) return;

  screenWakeToggle.disabled = true;
  setError(null);
  try {
    const state = await setScreenWakeEnabled(screenWakeToggle.checked);
    applyScreenWakeState(state);
    if (state.enabled && !state.active) {
      setStatus("Удержание экрана сейчас недоступно", "err");
    } else {
      setStatus(state.active ? "Экран останется включён" : "Настройка устройства изменена", "ok");
    }
  } catch (error) {
    applyScreenWakeState(getScreenWakeState());
    setStatus("Не удалось изменить настройку", "err");
    setError(error?.message || "Браузер не разрешил удерживать экран активным.");
  }
}

function setError(msg) {
  if (!errorBox) return;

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

async function loadSettings() {
  setStatus("Загружаю настройки…", "busy");
  setError(null);

  const [profile, departmentKey] = await Promise.all([
    getMyProfile(),
    getMyDepartmentMembershipKey(),
  ]);

  canUseEgaisFileReminders = departmentKey === "egais";

  currentSettings = {
    hide_money: isMoneyProtectionEnabled(profile),
    money_pin_hash: profile?.money_pin_hash ?? null,
    money_pin_salt: profile?.money_pin_salt ?? null,
    auto_collapse_table_panels: profile?.auto_collapse_table_panels === true,
    hide_calculator_nav: profile?.hide_calculator_nav === true,
    egais_file_reminders_enabled:
      canUseEgaisFileReminders && profile?.egais_file_reminders_enabled === true,
  };

  pendingSettings = cloneSettings(currentSettings);
  syncToggle();
  syncPendingSettings();
  resetSettingsBtn.disabled = false;

  if (profile?.hide_money === true && !hasMoneyPin(profile)) {
    setStatus("Нужно задать PIN", "err");
    return;
  }

  setStatus("Настройки загружены", "ok");
}

async function handleHideMoneyToggleChange() {
  if (!hideMoneyToggle) return;

  const wantsEnable = hideMoneyToggle.checked;
  const wasEnabled = pendingSettings.hide_money === true;

  if (wantsEnable === wasEnabled) return;

  setError(null);

  if (wantsEnable) {
    const pin = await requestMoneyPin({
      mode: "create",
      title: "Включить защиту выплат",
      description:
        "Придумайте новый 4-значный PIN-код. Он будет нужен, чтобы показать оклад и выплаты.",
      confirmText: "Сохранить PIN",
    });

    if (!pin) {
      syncToggle();
      return;
    }

    try {
      const secret = await createMoneyPinSecret(pin);
      pendingSettings.hide_money = true;
      pendingSettings.money_pin_hash = secret.money_pin_hash;
      pendingSettings.money_pin_salt = secret.money_pin_salt;
      syncToggle();
      markDirty("PIN задан. Сохраните настройки");
    } catch (e) {
      syncToggle();
      setStatus("Ошибка", "err");
      setError(e?.message || "Не удалось подготовить PIN-код.");
    }

    return;
  }

  if (currentSettings.hide_money !== true) {
    pendingSettings = cloneSettings(currentSettings);
    syncToggle();
    setStatus("Изменение отменено", "neutral");
    return;
  }

  const ok = await requestVerifiedMoneyPin(currentSettings, {
    title: "Отключить защиту выплат",
    description:
      "Введите текущий 4-значный PIN-код, чтобы отключить автоматическое скрытие.",
    confirmText: "Отключить",
  });

  if (!ok) {
    syncToggle();
    return;
  }

  pendingSettings.hide_money = false;
  pendingSettings.money_pin_hash = null;
  pendingSettings.money_pin_salt = null;
  syncToggle();
  markDirty("Защита будет отключена после сохранения");
}

function handleAutoCollapseTablePanelsToggleChange() {
  if (!autoCollapseTablePanelsToggle) return;

  pendingSettings.auto_collapse_table_panels =
    autoCollapseTablePanelsToggle.checked === true;

  markDirty("Есть несохранённые изменения");
}

function handleHideCalculatorNavToggleChange() {
  if (!hideCalculatorNavToggle) return;

  pendingSettings.hide_calculator_nav = hideCalculatorNavToggle.checked === true;
  markDirty("Есть несохранённые изменения");
}

function handleEgaisFileRemindersToggleChange() {
  if (!egaisFileRemindersToggle || !canUseEgaisFileReminders) return;

  pendingSettings.egais_file_reminders_enabled =
    egaisFileRemindersToggle.checked === true;
  markDirty("Есть несохранённые изменения");
}

function applyPushButtonState(state) {
  if (!pushNotificationsBtn || !pushNotificationsHint) return;

  pushNotificationsBtn.disabled = false;
  pushStatusBadge.textContent = !state?.supported ? "Не поддерживается"
    : !state?.configured ? "Не настроено"
    : state.permission === "denied" ? "Запрещены браузером"
    : state.subscribed ? "Браузер подключён" : "Устройство не подключено";
  pushTestBtn?.classList.toggle("hidden", !state?.subscribed);
  pushNotificationsBtn.classList.remove("text-emerald-200", "ring-emerald-400/20", "text-rose-200", "ring-rose-400/20");

  if (!state?.supported) {
    pushNotificationsBtn.disabled = true;
    pushNotificationsBtn.textContent = "Недоступно";
    pushNotificationsHint.textContent =
      state?.reason || "Ваш браузер не поддерживает push-уведомления или сайт открыт без HTTPS.";
    return;
  }

  if (!state?.configured) {
    pushNotificationsBtn.disabled = true;
    pushNotificationsBtn.textContent = "Не настроено";
    pushNotificationsHint.textContent = "Для включения нужен публичный VAPID-ключ.";
    return;
  }

  if (state.permission === "denied") {
    pushNotificationsBtn.textContent = "Проверить снова";
    pushNotificationsBtn.classList.add("text-rose-200", "ring-rose-400/20");
    pushNotificationsHint.textContent =
      "Разрешите уведомления в настройках этого сайта в браузере, затем нажмите «Проверить снова». Повторный запрос не снимает запрет браузера.";
    return;
  }

  if (state.subscribed) {
    pushNotificationsBtn.textContent = "Отключить";
    pushNotificationsBtn.classList.add("text-emerald-200", "ring-emerald-400/20");
    pushNotificationsHint.textContent =
      "Этот браузер подписан. Кнопка «Проверить» отправит тестовое уведомление именно на ваши устройства.";
    return;
  }

  pushNotificationsBtn.textContent = "Включить";
  pushNotificationsHint.textContent =
    "Нажмите, чтобы разрешить уведомления в этом браузере.";
}

async function refreshPushNotificationState() {
  if (!pushNotificationsBtn) return;

  try {
    applyPushButtonState(await getPushNotificationState());
  } catch (e) {
    pushStatusBadge.textContent = "Не удалось проверить";
    pushNotificationsBtn.disabled = true;
    pushNotificationsBtn.textContent = "Ошибка";
    if (pushNotificationsHint) {
      pushNotificationsHint.textContent = getPushFailureReason(e);
    }
  }
}

function applyPwaState(state, message = "") {
  if (!pwaInstallBtn || !pwaInstallHint || !pwaStatusBadge) return;

  pwaInstallBtn.disabled = false;

  if (state?.native) {
    pwaInstallBtn.disabled = true;
    pwaInstallBtn.textContent = "Установлено";
    pwaStatusBadge.textContent = "Android-приложение";
    pwaInstallHint.textContent = "Обновления Android-версии устанавливаются вместе с новой сборкой приложения.";
    return;
  }

  if (!state?.supported) {
    pwaInstallBtn.disabled = true;
    pwaInstallBtn.textContent = "Недоступно";
    pwaStatusBadge.textContent = "Не поддерживается";
    pwaInstallHint.textContent = state?.reason || "Этот браузер не поддерживает установку приложения.";
    return;
  }

  if (state.updateAvailable) {
    pwaInstallBtn.textContent = "Обновить";
    pwaStatusBadge.textContent = "Есть обновление";
    pwaInstallHint.textContent = "Новая версия ALVISA SALARY готова к установке.";
    return;
  }

  if (state.installed) {
    pwaInstallBtn.textContent = "Проверить обновления";
    pwaStatusBadge.textContent = "Установлено";
    pwaInstallHint.textContent = message || "ALVISA SALARY запускается как отдельное приложение на этом устройстве.";
    return;
  }

  if (state.ios) {
    pwaInstallBtn.textContent = "Как установить";
    pwaStatusBadge.textContent = "Доступно";
    pwaInstallHint.textContent = message || "На iPhone установка выполняется через меню Safari.";
    return;
  }

  pwaInstallBtn.textContent = "Установить";
  pwaStatusBadge.textContent = state.canPromptInstall ? "Готово к установке" : "Доступно";
  pwaInstallHint.textContent = message || "Добавьте ALVISA SALARY на главный экран и запускайте без панели браузера.";
}

async function handlePwaInstallClick() {
  if (!pwaInstallBtn) return;

  const state = getPwaState();

  if (state.updateAvailable) {
    activatePwaUpdate();
    return;
  }

  if (state.installed) {
    pwaInstallBtn.disabled = true;
    pwaInstallBtn.textContent = "Проверяю…";
    const nextState = await checkForPwaUpdate();
    applyPwaState(nextState, nextState.updateAvailable ? "" : "Установлена актуальная версия ALVISA SALARY.");
    return;
  }

  const result = await requestPwaInstall();

  if (result.outcome === "ios-help") {
    applyPwaState(result.state, "В Safari нажмите «Поделиться», затем «На экран Домой».");
    return;
  }

  if (result.outcome === "browser-help") {
    applyPwaState(result.state, "Откройте меню браузера и выберите «Установить приложение» или «Добавить на главный экран».");
    return;
  }

  if (result.outcome === "accepted") {
    applyPwaState(result.state, "Установка началась. Иконка ALVISA SALARY появится на устройстве.");
    return;
  }

  applyPwaState(result.state, result.outcome === "dismissed" ? "Установка отменена. Ее можно запустить позже." : "");
}

async function saveSettings() {
  if (!hideMoneyToggle) return;

  if (pendingSettings.hide_money === true) {
    if (!pendingSettings.money_pin_hash || !pendingSettings.money_pin_salt) {
      setStatus("Ошибка сохранения", "err");
      setError("Сначала задайте PIN-код для защиты выплат.");
      syncToggle();
      return;
    }
  }

  setStatus("Сохраняю…", "busy");
  saveSettingsBtn.disabled = true;
  resetSettingsBtn.disabled = true;
  setError(null);

  const saving = cloneSettings(pendingSettings);
  try {
    const profilePatch = {
      hide_money: saving.hide_money === true,
      money_pin_hash: saving.money_pin_hash,
      money_pin_salt: saving.money_pin_salt,
      auto_collapse_table_panels:
        saving.auto_collapse_table_panels === true,
      hide_calculator_nav: saving.hide_calculator_nav === true,
    };

    if (canUseEgaisFileReminders) {
      profilePatch.egais_file_reminders_enabled =
        saving.egais_file_reminders_enabled === true;
    }

    await updateMyProfileFields(profilePatch);

    currentSettings = saving;
    syncToggle();
    setStatus("Сохранено", "ok");
  } catch (e) {
    syncToggle();
    setStatus("Ошибка сохранения", "err");
    setError(e?.message || "Не удалось сохранить настройки.");
  } finally {
    syncPendingSettings();
    resetSettingsBtn.disabled = false;
  }
}

async function resetSettings() {
  const approved = await confirmDialog({
    title: "Сбросить настройки?",
    message: "Настройки интерфейса и суточных напоминаний вернутся к исходным. Автосохранение включится, удержание экрана отключится на этом устройстве. Профиль, табели, защита выплат с PIN и подключённые push-уведомления сохранятся.",
    confirmText: "Сбросить",
    cancelText: "Отмена",
  });
  if (!approved) return;
  resetSettingsBtn.disabled = true;
  saveSettingsBtn.disabled = true;
  setError(null);
  try {
    const patch = { auto_collapse_table_panels: false, hide_calculator_nav: false };
    if (canUseEgaisFileReminders) patch.egais_file_reminders_enabled = false;
    await updateMyProfileFields(patch);
    currentSettings = { ...currentSettings, ...patch };
    pendingSettings = cloneSettings(currentSettings);
    setTimesheetAutosaveDisabled(false);
    setManualSaveWarningEnabled(true);
    syncToggle();
    applyScreenWakeState(await setScreenWakeEnabled(false));
    setStatus("Настройки сброшены", "ok");
  } catch (error) {
    setStatus("Сброс не завершён", "err");
    setError(error?.message || "Не удалось сбросить настройки. Попробуйте снова.");
  } finally {
    resetSettingsBtn.disabled = false;
    syncPendingSettings();
  }
}

async function handlePushNotificationsClick() {
  if (!pushNotificationsBtn) return;

  pushNotificationsBtn.disabled = true;
  pushNotificationsBtn.textContent = "Секунду…";
  setError(null);

  try {
    const state = await getPushNotificationState();
    const nextState = state.subscribed
      ? await disablePushNotifications()
      : await enablePushNotifications();

    applyPushButtonState(nextState);
    setStatus(nextState.subscribed ? "Уведомления включены" : "Уведомления отключены", "ok");
  } catch (e) {
    void reportHandledClientError("push_settings_error", e, { source: "settings:toggle-push" });
    await refreshPushNotificationState();
    setStatus("Ошибка уведомлений", "err");
    const reason = getPushFailureReason(e);
    pushNotificationsHint.textContent = reason;
    setError(reason);
  }
}

async function handlePushTestClick() {
  if (!pushTestBtn) return;
  pushTestBtn.disabled = true;
  pushTestBtn.textContent = "Отправляю…";
  setError(null);

  try {
    await sendPushTestNotification();
    setStatus("Тест отправлен", "ok");
    pushNotificationsHint.textContent = "Сервер принял отправку. Уведомление должно появиться в течение нескольких секунд.";
  } catch (e) {
    void reportHandledClientError("push_test_error", e, { source: "settings:test-push" });
    setStatus("Тест не прошёл", "err");
    const reason = getPushFailureReason(e);
    pushNotificationsHint.textContent = reason;
    setError(reason);
  } finally {
    pushTestBtn.disabled = false;
    pushTestBtn.textContent = "Проверить";
  }
}

hideMoneyToggle?.addEventListener("change", () => {
  void handleHideMoneyToggleChange();
});

autoCollapseTablePanelsToggle?.addEventListener("change", () => {
  handleAutoCollapseTablePanelsToggleChange();
});

hideCalculatorNavToggle?.addEventListener("change", () => {
  handleHideCalculatorNavToggleChange();
});

disableTimesheetAutosaveToggle?.addEventListener("change", () => {
  setTimesheetAutosaveDisabled(disableTimesheetAutosaveToggle.checked);
  syncManualSaveWarning();
  setStatus(
    disableTimesheetAutosaveToggle.checked
      ? "Автосохранение отключено на этом устройстве"
      : "Автосохранение включено",
    "ok"
  );
});
manualSaveWarningToggle?.addEventListener("change", () => {
  setManualSaveWarningEnabled(manualSaveWarningToggle.checked);
  setStatus("Настройка устройства изменена", "ok");
});
resetSettingsBtn?.addEventListener("click", () => void resetSettings());

screenWakeToggle?.addEventListener("change", () => {
  void handleScreenWakeToggleChange();
});

window.addEventListener("alvisa:screen-wake-state", (event) => {
  applyScreenWakeState(event.detail);
});

egaisFileRemindersToggle?.addEventListener("change", () => {
  handleEgaisFileRemindersToggleChange();
});

pushNotificationsBtn?.addEventListener("click", () => {
  void handlePushNotificationsClick();
});

pushTestBtn?.addEventListener("click", () => {
  void handlePushTestClick();
});

pwaInstallBtn?.addEventListener("click", () => {
  void handlePwaInstallClick();
});

window.addEventListener("alvisa:pwa-state", (event) => {
  applyPwaState(event.detail);
});

saveSettingsBtn?.addEventListener("click", () => void saveSettings());

(async () => {
  let session;
  try {
    session = await requireSession();
  } catch {
    location.href = "login.html?next=settings.html";
    return;
  }

  const uid = document.getElementById("myUid");
  if (uid) uid.textContent = session.user.id;

  startScreenWakeLock();
  startPresenceHeartbeat("Настройки");

  try {
    await loadSettings();
    applyScreenWakeState(getScreenWakeState());
    applyPwaState(getPwaState());
    await refreshPushNotificationState();
  } catch (e) {
    setStatus("Ошибка загрузки", "err");
    setError(e?.message || "Не удалось загрузить настройки.");
  }
})();
