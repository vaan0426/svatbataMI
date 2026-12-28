// Видовете фирми (ключовете от GET /api/categories/) — етикетите на сайта.
// Сървърът дава етикетите на английски, затова тук са нашите.
export const kinds = {
  label: "Вид фирма",
  all: "Всички видове",
  venue: "Ресторанти",
  decor: "Украса",
  music: "DJ и музика",
  dress: "Рокли",
  suit: "Костюми",
  photo: "Фотографи",
  video: "Видео",
  gifts: "Подаръци",
  invitations: "Покани",
  agency: "Агенции",
  other: "Други",
} as const;
