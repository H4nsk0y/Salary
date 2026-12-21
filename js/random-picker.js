import { parseParticipants, pickParticipant } from './features/randomPicker.js';

const form = document.getElementById('pickerForm');
const input = document.getElementById('participants');
const error = document.getElementById('pickerError');
const result = document.getElementById('pickerResult');
input.addEventListener('input', () => {
  input.removeAttribute('aria-invalid');
  error.textContent = '';
  result.textContent = '';
  result.classList.remove('is-picked');
});
form.addEventListener('submit', event => {
  event.preventDefault();
  try {
    const winner = pickParticipant(parseParticipants(input.value));
    input.removeAttribute('aria-invalid');
    error.textContent = '';
    result.classList.remove('is-picked');
    result.textContent = winner;
    void result.offsetWidth;
    result.classList.add('is-picked');
  } catch (reason) {
    result.textContent = '';
    error.textContent = reason.message;
    input.setAttribute('aria-invalid', 'true');
    input.focus();
  }
});
