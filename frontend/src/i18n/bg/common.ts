import { plural } from "../plural";

// Общи думи: бутони, полета, дати, пари и бройки.
export const common = {
  yes: "Да",
  no: "Не",
  send: "Изпратете",
  save: "Запазете",
  cancel: "Откажете",
  back: "Назад",
  more: "Още",
  close: "Затворете",
  loading: "Зареждане…",
  required: "задължително",
  optional: "по желание",
  showPassword: "Покажете паролата",
  hidePassword: "Скрийте паролата",
  chooseOption: "Изберете",
  photoOf: "Снимка: {name}",
  noPhoto: "Още няма снимки",
  money: {
    from: "от {amount}",
    to: "до {amount}",
    range: "от {from} до {to}",
    euro: "€",
  },
  date: {
    // Месеците в родителен падеж: „14 юни 2027 г.“
    months: [
      "януари",
      "февруари",
      "март",
      "април",
      "май",
      "юни",
      "юли",
      "август",
      "септември",
      "октомври",
      "ноември",
      "декември",
    ],
    // Годината и „г.“ не се разделят на два реда (непрекъсваем интервал).
    full: "{day} {month} {year}\u00a0г.",
    dayMonth: "{day} {month}",
    today: "днес",
    tomorrow: "утре",
    passed: "мина",
    daysLeft: plural("остава {count} ден", "остават {count} дни"),
    withTime: "{date}, {time} ч.",
    // Линия setup-home: когато се знае само месецът на сватбата.
    monthYear: "{month} {year}",
  },
  count: {
    guests: plural("{count} гост", "{count} гости"),
    firms: plural("{count} фирма", "{count} фирми"),
    results: plural("{count} резултат", "{count} резултата"),
    photos: plural("{count} снимка", "{count} снимки"),
    weddings: plural("{count} сватба", "{count} сватби"),
    days: plural("{count} ден", "{count} дни"),
  },
} as const;
