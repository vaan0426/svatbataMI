import { formatInteger, t, tn } from "@/i18n";
import type { City } from "@/lib/api/types";
import { formatDate, formatMonthYear } from "@/lib/format";

import { isPastWhen, type SetupAnswers, type SetupWhen } from "./answers";

// Отговорите с думи — за прегледа на /zapochnete и за краткия ред на началната страница.
// null значи, че въпросът е пропуснат. Сумата на бюджета е само за прегледа.

/** „от 80 до 120“, „до 120“ или „от 80“. */
function between(from: number | null, to: number | null): string | null {
  if (from !== null && to !== null) {
    return from === to
      ? formatInteger(from)
      : t("setup.values.between", { from: formatInteger(from), to: formatInteger(to) });
  }
  if (to !== null) return t("setup.values.upTo", { to: formatInteger(to) });
  return from === null ? null : t("setup.values.from", { from: formatInteger(from) });
}

export function budgetText({ budgetFrom, budgetTo }: SetupAnswers): string | null {
  const amount = between(budgetFrom, budgetTo);
  return amount === null ? null : t("setup.values.money", { amount });
}

export function guestsText({ guestsFrom, guestsTo }: SetupAnswers): string | null {
  const count = between(guestsFrom, guestsTo);
  if (count === null) return null;
  // „1 гост“, „до 120 гости“, „80 – 120 гости“.
  const only = guestsTo ?? guestsFrom;
  return count === "1" && only === 1 ? tn("common.count.guests", 1) : t("setup.values.guests", { count });
}

/** „a, b или c“. */
function either(values: readonly string[]): string {
  if (values.length < 2) return values[0] ?? "";
  return t("setup.values.either", { some: values.slice(0, -1).join(", "), last: values[values.length - 1] as string });
}

function whenWords(when: SetupWhen): string | null {
  switch (when.kind) {
    case "date":
      return formatDate(when.date);
    case "dates":
      return either(when.dates.map((date) => formatDate(date) ?? date));
    case "period":
      return t("setup.values.period", { from: formatDate(when.from) ?? when.from, to: formatDate(when.to) ?? when.to });
    case "month":
      return formatMonthYear(`${when.month}-01`);
    case "seasons": {
      const { year } = when;
      const words = when.seasons.map((season) => t(`setup.seasonWords.${season}`));
      if (year === null) return t("setup.values.seasonsNoYear", { seasons: either(words) });
      if (!when.seasons.includes("winter")) return t("setup.values.seasons", { seasons: either(words), year });
      // Зимата минава в следващата година: пише се с двете, а всеки друг сезон — със своята.
      return either(
        when.seasons.map((season, index) =>
          t("setup.values.seasons", {
            seasons: words[index] as string,
            year: season === "winter" ? `${year}/${year + 1}` : year,
          }),
        ),
      );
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
