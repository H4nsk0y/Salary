export const FORTUNE_ANSWERS = ["Да", "Нет", "Скорее да", "Скорее нет", "Возможно", "Точно нет!", "Точно да!", "Спроси еще раз"];

export function fortuneAnswerForTicket(ticket) {
  if (!Number.isInteger(ticket) || ticket < 0 || ticket >= 1600) throw new RangeError("Invalid fortune ticket");
  // Eight rare tickets out of 1600; each ordinary answer gets 199 tickets.
  return ticket < 8 ? "Увольняйся" : FORTUNE_ANSWERS[Math.floor((ticket - 8) / 199)];
}

export function pickFortuneAnswer(random = globalThis.crypto) {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / 1600) * 1600;
  do { random.getRandomValues(buffer); } while (buffer[0] >= limit);
  return fortuneAnswerForTicket(buffer[0] % 1600);
}
