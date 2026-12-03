import {
  createMoneyAccessGuard,
  EYE_ICON,
  EYE_OFF_ICON,
  isMoneyProtectionEnabled,
  setRevealButtonState,
} from "../moneyPrivacy.js?v=20261203-2";

function replaceElementWithClone(element) {
  if (!element) return null;
  const clone = element.cloneNode(true);
  element.replaceWith(clone);
  return clone;
}

async function initializeCalculatorPrivacy() {
  const okladInput = document.getElementById("oklad");
  const resultsWrap = document.getElementById("resultsWrap");
  const resultsPeekText = document.getElementById("resultsPeekText");
  const resultsPeekIcon = document.getElementById("resultsPeekIcon");

  let protectionEnabled = false;
  let ensureMoneyAccess = async () => true;
  let okladVisible = false;
  let resultsVisible = false;
  let okladTouched = false;
  let resultsTouched = false;
  const okladPeekBtn = replaceElementWithClone(document.getElementById("okladPeekBtn"));
  const resultsPeekBtn = replaceElementWithClone(document.getElementById("resultsPeekBtn"));

  const applyOkladVisibility = () => {
    if (!okladInput) return;
    okladInput.type = okladVisible ? "text" : "password";
    if (!okladPeekBtn) return;
    okladPeekBtn.innerHTML = okladVisible ? EYE_OFF_ICON : EYE_ICON;
    okladPeekBtn.setAttribute("aria-label", okladVisible ? "Скрыть оклад" : "Показать оклад");
  };

  const applyResultsVisibility = () => {
    resultsWrap?.classList.toggle("is-hidden", !resultsVisible);
    if (!resultsPeekBtn) return;
    setRevealButtonState({
      hidden: !resultsVisible,
      button: resultsPeekBtn,
      textEl: resultsPeekText,
      iconEl: resultsPeekIcon,
      showText: "Показать",
      hideText: "Скрыть",
      showAria: "Показать результаты",
      hideAria: "Скрыть результаты",
    });
  };

  applyOkladVisibility();
  applyResultsVisibility();

  okladPeekBtn?.addEventListener("click", async (event) => {
    event.preventDefault();
    if (!okladVisible && protectionEnabled && !(await ensureMoneyAccess())) return;
    okladTouched = true;
    okladVisible = !okladVisible;
    applyOkladVisibility();
  });

  resultsPeekBtn?.addEventListener("click", async () => {
    if (!resultsVisible && protectionEnabled && !(await ensureMoneyAccess())) return;
    resultsTouched = true;
    resultsVisible = !resultsVisible;
    applyResultsVisibility();
  });

  try {
    const { getMyProfile } = await import("../db.js");
    const profile = await getMyProfile();
    protectionEnabled = isMoneyProtectionEnabled(profile);
    ensureMoneyAccess = createMoneyAccessGuard(profile, {
      title: "Показать результаты",
      description: "Введите 4-значный PIN-код, чтобы показать оклад и расчёт зарплаты.",
      confirmText: "Показать",
    });
    if (protectionEnabled) {
      okladVisible = false;
      resultsVisible = false;
    } else {
      if (!okladTouched) okladVisible = true;
      if (!resultsTouched) resultsVisible = true;
    }
    applyOkladVisibility();
    applyResultsVisibility();
    return profile;
  } catch {
    // Only manually entered numbers are available when the profile cannot be loaded.
    return null;
  }
}

export const calculatorPrivacyReady = initializeCalculatorPrivacy();
