export const normalizeEmployeeSearch = value => String(value ?? '').toLocaleLowerCase('ru-RU').replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
export const employeeSearchWords = value => normalizeEmployeeSearch(value).split(' ').filter(Boolean);
export const matchesEmployeeSearch = (indexed, words) => words.every(word => indexed.includes(word));

export function createEmployeeSearchIndex(fields) {
  const index = new WeakMap();
  return row => {
    if (!index.has(row)) index.set(row, normalizeEmployeeSearch(fields(row).join(' ')));
    return index.get(row);
  };
}
