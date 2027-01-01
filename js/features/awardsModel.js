export const MIN_AWARD_REASON = 30;
export const AWARD_REVEAL_MUSIC = '';
export const normalizeAwardReason = value => String(value ?? '').trim().replace(/\s+/gu,' ');
export function canChangeAward(period) { return !period?.closed&&(!period?.own || (period.kind==='month' && period.own.changes<1)); }
export function awardPeriodLabel(kind,start) {
  return new Date(`${start}T12:00:00+03:00`).toLocaleDateString('ru-RU', kind==='year'?{year:'numeric',timeZone:'Europe/Moscow'}:{month:'long',year:'numeric',timeZone:'Europe/Moscow'});
}
export function awardGroups(candidates,query='') {
  const normalize = s => String(s ?? '').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean), groups=new Map();
  for (const person of candidates) {
    if (!terms.every(t=>normalize(`${person.display_name} ${person.department_name} ${person.position}`).includes(t))) continue;
    if (!groups.has(person.department_key)) groups.set(person.department_key,{name:person.department_name,people:[]});
    groups.get(person.department_key).people.push(person);
  }
  return [...groups.values()];
}
export function awardError(error) {
  const raw=String(error?.message ?? error);
  const messages={AWARD_MEMBERSHIP_REQUIRED:'Сначала необходимо быть добавленным в отдел.',AWARD_REASON_REQUIRED:'Обоснование должно содержать от 30 до 2000 символов.',
    MONTH_VOTE_LOCKED:'В этом месяце вы уже меняли голос. Больше изменить его нельзя.',YEAR_VOTE_LOCKED:'Годовой голос уже принят и не может быть изменён.',AWARD_YEAR_NOT_OPEN:'Выбор сотрудника года откроется в декабре.',
    SELF_VOTE_DENIED:'Нельзя голосовать за себя.',SAME_NOMINEE:'Вы уже проголосовали за этого сотрудника.',NOMINEE_NOT_FOUND:'Сотрудник больше недоступен. Обновите список.',
    AWARD_PROPOSAL_NAME_REQUIRED:'Укажите фамилию и имя сотрудника: от 5 до 200 символов.',AWARD_DEPARTMENT_REQUIRED:'Выберите отдел сотрудника.',
    AWARD_CANDIDATE_EXISTS:'Этот сотрудник уже есть в списке кандидатов. Найдите его по ФИО.',AWARD_PROPOSAL_LIMIT:'На проверке уже пять ваших предложений или достигнут суточный лимит. Дождитесь рассмотрения.',
    AWARD_PROPOSAL_NOT_FOUND:'Предложение больше не найдено. Обновите список.',AWARD_PROPOSAL_REVIEWED:'Предложение уже рассмотрено с другим решением. Откройте список заново.',OWNER_REQUIRED:'Рассматривать предложения может только овнер.',
    AWARD_PERIOD_CHANGED:'Период голосования изменился. Обновите страницу перед отправкой.',AWARD_CLOSED:'Голосование завершено.',AWARD_NOT_CLOSED:'Голосование ещё не завершено.',AWARD_RESULT_EXPIRED:'Этот результат уже перенесён в краткую историю. Откройте последние итоги.',NO_SESSION:'Сеанс закончился. Войдите заново.'};
  if (/PGRST202|function.*staff_awards_propo|function.*staff_award_proposal/i.test(raw)) return 'Предложения кандидатов ещё не подключены. Необходимо выполнить SQL 100_award_candidate_proposals.sql.';
  if (/PGRST202|function.*staff_awards/i.test(raw)) return 'Для голосования необходимо выполнить SQL 092, 093 и 094_award_deadlines_and_retention.sql.';
  return Object.entries(messages).find(([key])=>raw.includes(key))?.[1] ?? 'Не удалось сохранить голос. Проверьте соединение и повторите. Выбранный сотрудник и текст сохранены на экране.';
}
