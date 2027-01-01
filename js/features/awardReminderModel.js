import {isAnnualAwardSeason} from './awardSchedule.js';
export const reminderDay = (now = Date.now()) => new Date(now + 10800000).toISOString().slice(0, 10);
export const isAwardReminderDay = (now = Date.now()) => new Date(now + 10800000).getUTCDay() === 5;

export function pendingAwardVotes(context, now = Date.now()) {
  if (context?.eligible !== true || !Array.isArray(context.periods)) return [];
  const serverNow = Date.parse(context.server_now) || now;
  return ['month', 'year'].filter(kind => (kind!=='year'||isAnnualAwardSeason(serverNow))&&context.periods.some(period =>
    period.kind === kind && period.closed === false && !period.own &&
    Number.isFinite(Date.parse(period.reveal_at)) && Date.parse(period.reveal_at) > serverNow));
}

export function awardReminderCopy(pending) {
  const both = pending.includes('month') && pending.includes('year');
  return {
    title: 'Не забудьте проголосовать',
    message: both
      ? 'Вы ещё не выбрали сотрудника месяца и сотрудника года. Поддержите коллег, чью работу вы особенно цените.'
      : `Вы ещё не выбрали сотрудника ${pending[0] === 'year' ? 'года' : 'месяца'}. Поддержите коллегу, чью работу вы особенно цените.`,
    note: 'Если вы не проголосуете, победителя выберут без вашего участия. Нет нужного сотрудника? Предложите ФИО и отдел — это не голос.',
    href: pending[0] === 'year' ? 'awards.html?tab=year' : 'awards.html',
  };
}
