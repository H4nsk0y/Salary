export function parseParticipants(text) {
  const names = String(text).split(/\r?\n/).map(name => name.trim().replace(/\s+/g, ' ')).filter(Boolean);
  if (names.length < 2) throw new Error('Добавьте хотя бы два имени, каждое с новой строки.');
  if (names.length > 500 || names.some(name => name.length > 120)) throw new Error('Не больше 500 участников, до 120 символов в имени.');
  const seen = new Set();
  for (const name of names) {
    const key = name.toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
    if (seen.has(key)) throw new Error(`Имя «${name}» повторяется. Для тёзок укажите фамилию или другое отличие.`);
    seen.add(key);
  }
  return names;
}

export function pickParticipant(names, random = globalThis.crypto) {
  if (!Array.isArray(names) || names.length < 2 || names.length > 500) throw new RangeError('Invalid participant list');
  const ticket = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / names.length) * names.length;
  do { random.getRandomValues(ticket); } while (ticket[0] >= limit);
  return names[ticket[0] % names.length];
}
