export const IDEA_STATUSES = { new: 'Новая', reviewed: 'Рассмотрено', archived: 'В архиве' };
export function ideaDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
}
export function ideaElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}
export function renderIdeaReplies(replies = []) {
  const list = ideaElement('div', 'idea-replies');
  for (const reply of replies ?? []) {
    const item = ideaElement('section', 'idea-reply');
    const heading = ideaElement('div', 'idea-reply-head');
    const time = ideaElement('time', 'idea-date', ideaDate(reply.created_at));
    time.dateTime = reply.created_at;
    heading.append(ideaElement('strong', '', 'Ответ владельца'), time);
    item.append(heading, ideaElement('p', 'idea-text', reply.text));
    list.append(item);
  }
  return list;
}
export function ideaError(error) {
  const raw = String(error?.message ?? error ?? '');
  if (/PGRST202|function.*(?:project_idea|project_ideas)/i.test(raw)) return 'Для ответов на заявки нужно выполнить SQL-скрипт 091_project_idea_replies.sql.';
  if (/INVALID_IDEA_REPLY/.test(raw)) return 'Введите ответ от 1 до 4000 символов.';
  if (/IDEA_NOT_FOUND/.test(raw)) return 'Заявка уже удалена. Обновите список.';
  if (/ACCESS_DENIED|permission denied/i.test(raw)) return 'У вашей учётной записи нет доступа к этому действию.';
  return 'Не удалось получить ответ от сервера. Проверьте соединение и повторите. Текст ответа остаётся в поле.';
}
