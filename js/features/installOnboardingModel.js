import { isProfileCompleteForTimesheet } from '../profileCompletion.js';

export const profileJustCompleted = (previous, next) => !isProfileCompleteForTimesheet(previous) && isProfileCompleteForTimesheet(next);
export const installOnboardingKey = userId => `alvisa.install-onboarding.v1:${userId}`;
export function installOnboardingCopy(state) {
  return {
    title: 'Добавить ALVISA SALARY?',
    message: 'Иконка сайта будет на рабочем столе или экране телефона.',
    action: state.canPromptInstall ? 'Установить' : 'Как добавить',
    steps: state.ios ? [
      'Откройте сайт в Safari и нажмите «Поделиться».',
      'Выберите «На экран Домой».',
      'Если доступно, включите «Открывать как веб-приложение» и нажмите «Добавить».',
    ] : [
      'Откройте меню браузера.',
      'Выберите «Установить приложение» или «Добавить на главный экран». Название пункта зависит от браузера.',
      'Если такого пункта нет, попробуйте открыть сайт в Chrome или Edge.',
    ],
  };
}
