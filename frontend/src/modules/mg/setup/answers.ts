import { parseIsoDate } from "@/lib/format";

// Отговорите на двойката от настройката без регистрация: видовете, границите и проверките на
// една стойност. Ползват се и от формите в браузъра, и от бисквитката на сървъра на сайта
// (draft.ts) — затова тук няма нищо само за сървъра.

export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type Season = (typeof SEASONS)[number];

/** Шестте начина да се отговори на „Кога“. */
export const WHEN_KINDS = ["unknown", "seasons", "date", "dates", "period", "month"] as const;
export type WhenKind = (typeof WHEN_KINDS)[number];

export type SetupWhen =
  | { kind: "unknown" }
  | { kind: "date"; date: string }
  /** От две до пет възможни дати, по ред и без повторения. */
  | { kind: "dates"; dates: readonly string[] }
  | { kind: "period"; from: string; to: string }
  /** „2027-06“. */
  | { kind: "month"; month: string }
  /** year: null — сезонът е ясен, годината още не. */
  | { kind: "seasons"; seasons: readonly Season[]; year: number | null };

export interface SetupAnswers {
  /** Градът по slug. */
  city: string | null;
  /** Цели евро. */
  budgetFrom: number | null;
  budgetTo: number | null;
  /** Без двамата. */
  guestsFrom: number | null;
  guestsTo: number | null;
  when: SetupWhen;
  /** Само малките имена. */
  bride: string | null;
  groom: string | null;
}

export const EMPTY_ANSWERS: SetupAnswers = {
  city: null,
  budgetFrom: null,
  budgetTo: null,
  guestsFrom: null,
  guestsTo: null,
  when: { kind: "unknown" },
  bride: null,
  groom: null,
};

export const LIMITS = {
  guests: 99_999,
  budget: 9_999_999,
  name: 40,
  /** Възможните дати: на страницата с въпросите и на картата на началната. */
  dates: 5,
  cardDates: 3,
  /** Колко години напред се предлагат за сезона и месеца. */
  yearsAhead: 3,
  /** Дата по-далеч от толкова години е грешка при писане. */
  farYears: 10,
} as const;

export function isEmptyAnswers(answers: SetupAnswers): boolean {
  return (
    answers.city === null &&
    answers.budgetFrom === null &&
    answers.budgetTo === null &&
    answers.guestsFrom === null &&
    answers.guestsTo === null &&
    answers.when.kind === "unknown" &&
    answers.bride === null &&
    answers.groom === null
  );
}

// Градът е slug от сървъра; започва с буква, за да не мине номер или телефон.
const CITY_SLUG = /^[a-z][a-z0-9-]{0,63}$/;
// Малко име: букви, интервал, тире, апостроф и точка. Без цифри и „@“ — в отговорите не
// влизат телефон и имейл.
const NAME = /^\p{L}[\p{L}\p{M} .'’-]*$/u;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const isCitySlug = (value: unknown): value is string => typeof value === "string" && CITY_SLUG.test(value);

export const isName = (value: unknown): value is string =>
  typeof value === "string" && value.length <= LIMITS.name && NAME.test(value);

export const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseIsoDate(value) !== null;

export const isMonth = (value: unknown): value is string => typeof value === "string" && MONTH.test(value);

export const isSeason = (value: unknown): value is Season => (SEASONS as readonly unknown[]).includes(value);

const wholeUpTo = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;

export const isGuests = (value: unknown): value is number => wholeUpTo(value, LIMITS.guests);
export const isBudget = (value: unknown): value is number => wholeUpTo(value, LIMITS.budget);

/** Последният ден на сезона; зимата на 2027 г. свършва в края на февруари 2028 г. */
export function seasonEnd(season: Season, year: number): string {
  if (season === "spring") return `${year}-05-31`;
  if (season === "summer") return `${year}-08-31`;
  if (season === "autumn") return `${year}-11-30`;
  const lastOfFebruary = new Date(Date.UTC(year + 1, 2, 0)).getUTCDate();
  return `${year + 1}-02-${lastOfFebruary}`;
}

/**
 * Годините, които се предлагат за сезона. През януари и февруари зимата от миналата година още
 * тече, затова и тя е сред тях.
 */
export function seasonYears(today: string): number[] {
  const year = Number(today.slice(0, 4));
  const first = seasonEnd("winter", year - 1) >= today ? year - 1 : year;
  return Array.from({ length: year + LIMITS.yearsAhead - first + 1 }, (_, index) => first + index);
}

/** Дали казаното време вече е минало (за целия отговор). */
export function isPastWhen(when: SetupWhen, today: string): boolean {
  switch (when.kind) {
    case "date":
      return when.date < today;
    case "dates":
      return when.dates.every((date) => date < today);
    case "period":
      return when.to < today;
    case "month":
      return when.month < today.slice(0, 7);
    case "seasons": {
      const { year } = when;
      return year !== null && when.seasons.every((season) => seasonEnd(season, year) < today);
    }
    default:
      return false;
  }
}

// ——— Стойностите за полетата на формите ———

export interface SetupFields {
  city: string;
  budget_from: string;
  budget_to: string;
  guests_from: string;
  guests_to: string;
  when: string;
  date: string;
  /** Възможните дати, поле по поле. */
  day: readonly string[];
  period_from: string;
  period_to: string;
  month: string;
  season: readonly string[];
  year: string;
  bride: string;
  groom: string;
}

const text = (value: number | null) => (value === null ? "" : String(value));

export function fieldsFromAnswers(answers: SetupAnswers): SetupFields {
  const { when } = answers;
  return {
    city: answers.city ?? "",
    budget_from: text(answers.budgetFrom),
    budget_to: text(answers.budgetTo),
    guests_from: text(answers.guestsFrom),
    guests_to: text(answers.guestsTo),
    when: when.kind,
    date: when.kind === "date" ? when.date : "",
    day: when.kind === "dates" ? when.dates : [],
    period_from: when.kind === "period" ? when.from : "",
    period_to: when.kind === "period" ? when.to : "",
    month: when.kind === "month" ? when.month : "",
    season: when.kind === "seasons" ? when.seasons : [],
    year: when.kind === "seasons" ? text(when.year) : "",
    bride: answers.bride ?? "",
    groom: answers.groom ?? "",
  };
}

export const EMPTY_FIELDS: SetupFields = fieldsFromAnswers(EMPTY_ANSWERS);
