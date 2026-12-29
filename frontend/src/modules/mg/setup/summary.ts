import { formatInteger, t, tn } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { SetupStep } from "@/lib/routes";

import { lastDayOfMonth, seasonName, whenText as weddingWhenText } from "../wedding/when";

import { isPastWhen, type SetupAnswers, type SetupWhen } from "./answers";

// Отговорите с думи — за прегледа на /zapochnete и за краткия ред на началната страница.
// null значи, че въпросът е пропуснат. Сумата на бюджета е само за прегледа. „Кога“ се казва със
// същата функция като на записаната сватба: двете места не могат да се разминат.

/** „от 80 до 120“, „до 120“ или „от 80“. */
function between(from: number | null, to: number | null): string | null {
  if (from !== null && to !== null) {
    return from === to
      ? formatInteger(from)
      : t("wedding.ranges.range", { from: formatInteger(from), to: formatInteger(to) });
  }
  if (to !== null) return t("setup.values.upTo", { to: formatInteger(to) });
  return from === null ? null : t("setup.values.from", { from: formatInteger(from) });
}

export function budgetText({ budgetFrom, budgetTo }: SetupAnswers): string | null {
  const amount = between(budgetFrom, budgetTo);
  return amount === null ? null : t("setup.values.money", { amount });
}

export function guestsText({ guestsFrom, guestsTo }: SetupAnswers): string | null {
  const amount = between(guestsFrom, guestsTo);
  // Думата е според числото пред нея: „до 1 гост“, „от 80 гости“, „80 – 120 гости“.
  return amount === null ? null : tn("setup.values.guests", guestsTo ?? guestsFrom ?? 0, { amount });
}

/** „a, b или c“. */
function either(values: readonly string[]): string {
  if (values.length < 2) return values[0] ?? "";
  return t("setup.values.either", { some: values.slice(0, -1).join(", "), last: values[values.length - 1] as string });
}

/** Отговорът във вида, в който го пази сватбата: последният ден на месец, кодовете на сезоните. */
function whenWords(when: SetupWhen): string | null {
  const empty = { date: null, date_month_only: false };
  switch (when.kind) {
    case "date":
      return weddingWhenText({ ...empty, date: when.date });
    case "dates":
      return weddingWhenText({ ...empty, date_form: "dates", date_choices: [...when.dates] });
    case "period":
      return weddingWhenText({ ...empty, date_form: "period", date_from: when.from, date_to: when.to });
    case "month": {
      const [year, month] = when.month.split("-").map(Number);
      return weddingWhenText({ date: lastDayOfMonth(year as number, month as number), date_month_only: true });
    }
    case "seasons": {
      const { year, seasons } = when;
      if (year === null) return t("setup.values.seasonsNoYear", { seasons: either(seasons.map(seasonName)) });
      return weddingWhenText({ ...empty, date_form: "seasons", date_choices: seasons.map((season) => `${year}-${season}`) });
    }
    default:
      return null;
  }
}

export function whenText({ when }: SetupAnswers, today: string): string | null {
  const words = whenWords(when);
  if (words === null) return null;
  const text = words.charAt(0).toUpperCase() + words.slice(1);
  return isPastWhen(when, today) ? t("setup.values.passed", { value: text }) : text;
}

/** Името на града; „Избран град“, ако списъкът не се зареди или градът вече го няма в него. */
export function cityText({ city }: SetupAnswers, cities: readonly City[] | null): string | null {
  if (city === null) return null;
  return cities?.find((item) => item.slug === city)?.name ?? t("setup.values.cityChosen");
}

export function namesText({ bride, groom }: SetupAnswers): string | null {
  if (bride && groom) return t("setup.values.names", { bride, groom });
  return bride ?? groom;
}

/** Отговорът на всеки въпрос с думи — за прегледа и за знака при отговорените стъпки. */
export function answerTexts(
  answers: SetupAnswers,
  cities: readonly City[] | null,
  today: string,
): Record<Exclude<SetupStep, "pregled">, string | null> {
  return {
    kade: cityText(answers, cities),
    byudzhet: budgetText(answers),
    gosti: guestsText(answers),
    koga: whenText(answers, today),
    imena: namesText(answers),
  };
}
