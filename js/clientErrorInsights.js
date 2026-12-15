function normalizedMessage(row) {
  return String(row?.message || "").trim();
}

export function readableClientError(value) {
  const message = String(value?.message || value || "");
  if (message.includes('TRANSFER_PERIOD_ACCESS_DENIED')) return 'Нельзя менять смены за период работы сотрудника в другом отделе. Обратитесь к владельцу сайта.';
  if (message.includes('USE_DATED_TRANSFER')) return 'У сотрудника есть перевод с датой. Меняйте условия через «Перевести с даты» в карточке сотрудника у владельца сайта.';
  if (/failed to fetch|networkerror|load failed|timeout|timed out|ERR_CONNECTION/i.test(message)) {
    return "Не удалось получить ответ от сервера. Проверьте интернет и VPN. Несохранённые изменения остаются на экране; повторите действие после восстановления связи.";
  }
  if (/JWT expired|invalid.*JWT|refresh token.*(invalid|not found)|NO_SESSION/i.test(message)) {
    return "Сеанс входа закончился. Скопируйте несохранённые правки и войдите в аккаунт заново.";
  }
  if (/permission denied|row-level security|ACCESS_DENIED|FORBIDDEN/i.test(message)) {
    return "Сервер не разрешил это действие для вашей учётной записи. Возможно, права доступа изменились. Обратитесь к руководителю или владельцу сайта.";
  }
  if (/could not find the function|does not provide an export|ReferenceError|Cannot read properties|is not defined/i.test(message)) {
    const insight = classifyClientError({ message });
    return `${insight.title}. ${insight.explanation} Обновите страницу после сохранения своих правок; если ошибка повторится, сообщите владельцу сайта код ${insight.code}.`;
  }
  return message;
}

export function classifyClientError(row) {
  const message = normalizedMessage(row);
  const combined = `${message} ${row?.stack || ""}`;

  if (/does not provide an export|failed to fetch dynamically imported module|importing a module script failed|expected a javascript.*module|module.*mime/i.test(combined)) {
    return {
      code: "JS-VERSION-001",
      title: "Не совпали версии файлов страницы",
      explanation: "Браузер получил несовместимые версии сценариев либо не смог скачать нужный модуль. Это возможно после обновления сайта или при обрыве связи; само по себе это не означает повреждение табеля.",
      recommendation: "Скопируйте несохранённые правки и обновите страницу при стабильном соединении. Если база недоступна, откройте сохранённую копию только для чтения.",
      confidence: "Тип сбоя определён",
    };
  }

  if (/Edge Function returned a non-2xx|FunctionsHttpError/i.test(combined)) {
    return {
      code: "PUSH-SERVER-001",
      title: "Сервер отклонил запрос уведомления",
      explanation: "Запрос дошёл до сервера, но тот не смог его выполнить. Одна эта запись не позволяет отличить проблему подписки от настройки или ошибки функции.",
      recommendation: "Проверьте статус ответа и журнал Edge Function. Отправка уведомления не должна отменять уже сохранённые данные.",
      confidence: "Требуется ответ сервера",
    };
  }

  if (/could not find the function|schema cache.*function|PGRST202/i.test(combined)) {
    return {
      code: "DB-RPC-001",
      title: "На сервере отсутствует необходимая функция",
      explanation: "Страница обратилась к функции базы данных, которая ещё не установлена или не успела обновиться в серверном кеше.",
      recommendation: "Проверьте применение последней SQL-миграции и обновление Edge Function для этой возможности.",
      confidence: "Причина определена",
    };
  }

  if (/^script error\.?$/i.test(message)) {
    return {
      code: "JS-OPAQUE-001",
      title: "Браузер скрыл подробности ошибки",
      explanation: "На странице произошёл сбой внешнего сценария, но браузер не передал его источник и причину. По этой записи нельзя достоверно определить, какое действие не сработало.",
      recommendation: "Если ошибка повторится, новая версия журнала постарается сохранить источник и последнее действие пользователя.",
      confidence: "Деталей недостаточно",
    };
  }

  if (/Array\.from requires an array-like object/i.test(combined)) {
    return {
      code: "JS-LIST-001",
      title: "Не удалось обработать список на странице",
      explanation: "Сценарий ожидал список элементов, но получил пустое значение. Часть профиля могла не загрузиться или перестать реагировать.",
      recommendation: "Чаще всего это связано с несовпадением версии страницы и сценария в кеше. Защитная проверка добавлена; при повторении нужен источник из технических деталей.",
      confidence: "Причина определена",
    };
  }

  if (row?.kind === "unhandled_rejection") {
    return {
      code: "JS-ASYNC-001",
      title: "Фоновая операция завершилась с ошибкой",
      explanation: "Одна из асинхронных операций страницы не была обработана корректно. Пользователь мог не получить ожидаемый результат после действия.",
      recommendation: "Проверьте страницу, источник и последнее действие пользователя в технических деталях.",
      confidence: "Тип сбоя определён",
    };
  }

  if (/null|undefined|not a function|cannot read/i.test(combined)) {
    return {
      code: "JS-DATA-001",
      title: "Страница получила неожиданные данные",
      explanation: "Сценарий попытался использовать отсутствующее значение или функцию. Отдельный блок интерфейса мог работать неправильно.",
      recommendation: "Проверьте источник, строку и последнее действие. При повторении на одной странице нужен точечный разбор.",
      confidence: "Тип сбоя определён",
    };
  }

  return {
    code: "JS-RUNTIME-001",
    title: "Ошибка выполнения страницы",
    explanation: "Во время работы интерфейса возникла непредусмотренная ошибка. Подробности сохранены ниже для диагностики.",
    recommendation: "Сопоставьте страницу, время и последнее действие пользователя. Повторяющиеся записи требуют отдельного исправления.",
    confidence: "Общая классификация",
  };
}

function csvCell(value) {
  let text = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildClientErrorsCsv(rows) {
  const header = [
    "Дата", "Пользователь", "Код", "Объяснение", "Страница", "Последнее действие",
    "Тип", "Техническое сообщение", "Источник", "Строка", "Столбец", "Браузер",
  ];
  const body = (rows || []).map((row) => {
    const insight = classifyClientError(row);
    const context = row?.context || {};
    return [
      row?.created_at || "", row?.display_name || "Сотрудник", insight.code,
      `${insight.title}. ${insight.explanation}`, row?.page || "", context.lastAction?.target || "",
      row?.kind || "", row?.message || "", context.source || "", context.line || "",
      context.column || "", context.userAgent || "",
    ].map(csvCell).join(";");
  });
  return `\uFEFF${[header.map(csvCell).join(";"), ...body].join("\r\n")}`;
}
