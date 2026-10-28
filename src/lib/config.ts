export const appConfig = {
  levelUnlockScore: 10,
  passingScoreBeforeFlags: 9,
  certificationCooldownDays: 3,
  maxStudentMessagesPerAttempt: 40,
  maxStudentMessageChars: 2000,
  minStudentMessagesForGrading: 6,
  maxAttemptsPerDay: 15,
  maxMessagesPerDay: 400,
  maxGradesPerHour: 5,
  roleMaxOutputTokens: 400,
  graderMaxOutputTokens: 2500,
  certificationSlots: [
    ["c1"],
    ["c4-1", "c4-2"],
    ["c5-1", "c5-2"]
  ],
  badges: [
    { id: "first-dialog", title: "Первый разговор", condition: "Первая завершённая попытка" },
    { id: "module-0", title: "Модуль 0 пройден", condition: "Все симуляции модуля пройдены на уровне 1 с баллом 7+" },
    { id: "module-1", title: "Модуль 1 пройден", condition: "Симуляция модуля 1 пройдена на уровне 1 с баллом 7+" },
    { id: "module-2", title: "Модуль 2 пройден", condition: "Симуляция модуля 2 пройдена на уровне 1 с баллом 7+" },
    { id: "module-3", title: "Модуль 3 пройден", condition: "Симуляция модуля 3 пройдена на уровне 1 с баллом 7+" },
    { id: "module-4", title: "Модуль 4 пройден", condition: "Все симуляции модуля 4 пройдены на уровне 1 с баллом 7+" },
    { id: "module-5", title: "Модуль 5 пройден", condition: "Все симуляции модуля 5 пройдены на уровне 1 с баллом 7+" },
    { id: "no-flags", title: "Без флагов", condition: "3 попытки подряд без красных флагов" },
    { id: "clean-12", title: "Чистые 12", condition: "12/12 в любой симуляции" },
    { id: "level-3-master", title: "Мастер уровня 3", condition: "Открыт уровень 3 в 4 симуляциях" },
    { id: "persistence", title: "Упорство", condition: "Улучшение балла на 4+ в одной симуляции" },
    { id: "certified", title: "Аттестация пройдена", condition: "Все аттестационные слоты закрыты" }
  ]
} as const;
