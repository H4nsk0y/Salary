export function hasRecordedPaidLeavePayment(actual) {
  const value = actual?.paidLeaveNet;
  return value !== null && value !== undefined && String(value).trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0;
}

export function syncPaidLeavePaymentControls({ input, checkbox, hint, actual }) {
  const noPayment = hasRecordedPaidLeavePayment(actual) && Number(actual.paidLeaveNet) === 0;
  if (checkbox) checkbox.checked = noPayment;
  if (input) {
    input.disabled = false;
    input.readOnly = noPayment;
    input.classList.toggle("opacity-60", noPayment);
    input.classList.remove("cursor-not-allowed");
  }
  if (hint) hint.textContent = noPayment
    ? "В этом месяце отдельной выплаты не было. Ранее полученные отпускные остаются в месяце получения."
    : "Указывайте сумму только в месяце получения, даже если отпуск переходит на следующий месяц. Если отдельной выплаты не было, отметьте это выше.";
}

export function bindNoPaidLeavePayment({ checkbox, input, onChange }) {
  checkbox?.addEventListener("change", () => {
    if (!input) return;
    input.value = checkbox.checked ? "0" : "";
    onChange();
  });
}
