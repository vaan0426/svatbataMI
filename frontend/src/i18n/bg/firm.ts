// Текстовете на страницата на фирма (/firmi/[id]). Четат се с t("firm.<ключ>").
export const firm = {
  // Без описание: само това, което е вярно за всяка фирма (не обещава цени и пакети).
  metaFallback: "{place} — страница на фирмата в svatbataMI.",
  metaLead: "{place}.",
  backToResults: "Към резултатите: {place}",
  about: "За фирмата",
  noDescription: "Фирмата още няма описание.",
  details: "Накратко",
  price: "Цени",
  noPrice: "Фирмата още не е посочила цени.",
  address: "Адрес",
  contact: "Връзка",
  phone: "Телефон",
  website: "Сайт",
  photos: {
    title: "Снимки",
    alt: "Снимка {number}: {name}",
  },
  packages: {
    title: "Пакети",
    none: "Фирмата още няма пакети.",
    price: "{price} {unit}",
    unit: {
      event: "за събитието",
      hour: "на час",
      person: "на човек",
      item: "за брой",
    },
  },
  inquiry: {
    title: "Запитване",
    text: "Изпращането на запитване и искането на оферта оттук предстои. Дотогава се свържете с фирмата по телефона или сайта ѝ, ако са посочени.",
  },
} as const;
