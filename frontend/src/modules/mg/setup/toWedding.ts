import { t } from "@/i18n";
import type { Wedding, WeddingInput } from "@/lib/api/types";

import { weddingFormValues } from "../wedding/form";
import { lastDayOfMonth } from "../wedding/when";

import { seasonEnd, type SetupAnswers } from "./answers";

// От отговорите на въпросите — към сватба. Чисти функции: тяло за сървъра и стойности за
// формата „Нова сватба“. Каквото сватбата не може да побере, не се преправя, а се казва.

export type SkippedAnswer = "city" | "guestsTo" | "budgetTo" | "seasonYear" | "passed" | "nameMissing";

export interface FromAnswers {
  input: WeddingInput;
  /** Отговорите, които няма да се запазят — казват се на човека преди да натисне. */
  skipped: SkippedAnswer[];
  /** false — нямаше да тръгне нищо освен готовото име. */
  savable: boolean;
}

export interface FromAnswersContext {
  /** Днес ("ГГГГ-ММ-ДД"). */
  today: string;
  /** Градовете от сървъра; null — списъкът не се зареди и градът тръгва, както е. */
  citySlugs: readonly string[] | null;
}

function title({ bride, groom }: SetupAnswers): string {
  return bride && groom ? t("setup.values.names", { bride, groom }) : t("answers.title");
}

/** „Кога“ за сървъра; "passed" или "seasonYear" — не може да се запази; null — не е казано. */
function whenInput({ when }: SetupAnswers, today: string): Partial<WeddingInput> | SkippedAnswer | null {
  switch (when.kind) {
    case "date":
      return when.date < today ? "passed" : { date: when.date, date_month_only: false, date_form: "" };
    case "month": {
      const [year, month] = when.month.split("-").map(Number);
      const last = lastDayOfMonth(year as number, month as number);
      return last < today ? "passed" : { date: last, date_month_only: true };
    }
    case "dates":
      // Сървърът отказва всички, ако дори един от дните е минал.
      return when.dates.some((day) => day < today) ? "passed" : { date_form: "dates", date_choices: [...when.dates] };
    case "period":
      return when.from < today ? "passed" : { date_form: "period", date_from: when.from, date_to: when.to };
    case "seasons": {
      const { year, seasons } = when;
      if (year === null) return "seasonYear";
      if (seasons.some((season) => seasonEnd(season, year) < today)) return "passed";
      return { date_form: "seasons", date_choices: seasons.map((season) => `${year}-${season}`) };
    }
    default:
      return null;
  }
}

export function weddingFromAnswers(answers: SetupAnswers, { today, citySlugs }: FromAnswersContext): FromAnswers {
  const input: WeddingInput = { title: title(answers) };
  const skipped: SkippedAnswer[] = [];
  const { city, guestsFrom, guestsTo, budgetFrom, budgetTo, bride, groom } = answers;

  if (city !== null) {
    if (citySlugs === null || citySlugs.includes(city)) input.city = city;
    else skipped.push("city");
  }
  if (guestsTo !== null) {
    input.expected_guests = guestsTo;
    if (guestsFrom !== null) input.guests_from = guestsFrom;
  } else if (guestsFrom !== null) skipped.push("guestsTo");
  if (budgetTo !== null) {
    input.budget_total = budgetTo;
    if (budgetFrom !== null) input.budget_from = budgetFrom;
  } else if (budgetFrom !== null) skipped.push("budgetTo");

  const when = whenInput(answers, today);
  if (typeof when === "string") skipped.push(when);
  else if (when) Object.assign(input, when);

  if (Boolean(bride) !== Boolean(groom)) skipped.push("nameMissing");
  const savable = Object.keys(input).length > 1 || Boolean(bride && groom);
  return { input, skipped, savable };
}

const EMPTY_WEDDING: Wedding = {
  id: 0,
  title: "",
  date: null,
  country: "BG",
  city: null,
  latitude: null,
  longitude: null,
  expected_guests: 0,
  currency: "EUR",
  venue: null,
  layout: null,
  menu: null,
  created_at: "",
  updated_at: "",
};

const money = (value: WeddingInput["budget_total"]) => (value === null || value === undefined ? value : String(value));

/** Стойностите за формата от тяло за сървъра (чакащите в профила отговори). */
export function formValuesFromInput(input: WeddingInput, citySlugs: readonly string[] | null): Record<string, string> {
  const known = !input.city || citySlugs === null || citySlugs.includes(input.city);
  return weddingFormValues({
    ...EMPTY_WEDDING,
    ...input,
    city: known ? (input.city ?? null) : null,
    date: input.date ?? null,
    expected_guests: input.expected_guests ?? 0,
    budget_total: money(input.budget_total),
    budget_from: money(input.budget_from),
  } as Wedding);
}

/**
 * Стойностите за формата от отговорите на устройството: ВСИЧКО написано, и което не може да
 * се запази само (само „от“, минал ден) — формата ще каже какво не става.
 */
export function formValuesFromAnswers(answers: SetupAnswers, citySlugs: readonly string[] | null): Record<string, string> {
  const { city, guestsFrom, guestsTo, budgetFrom, budgetTo, when } = answers;
  const text = (value: number | null) => (value === null ? "" : String(value));
  const values: Record<string, string> = {
    ...formValuesFromInput({ title: title(answers) }, citySlugs),
    city: city && (citySlugs === null || citySlugs.includes(city)) ? city : "",
    guests_from: text(guestsFrom),
    expected_guests: text(guestsTo),
    budget_from: text(budgetFrom),
    budget_total: text(budgetTo),
  };
  if (when.kind === "date") Object.assign(values, { when: "exact", date: when.date });
  else if (when.kind === "month") {
    const [year, month] = when.month.split("-").map(Number);
    Object.assign(values, { when: "month", month: String(month), month_year: String(year) });
  } else if (when.kind === "dates") {
    values.when = "dates";
    when.dates.forEach((day, index) => (values[`date_choice_${index + 1}`] = day));
  } else if (when.kind === "period") Object.assign(values, { when: "period", date_from: when.from, date_to: when.to });
  else if (when.kind === "seasons") {
    const { year, seasons } = when;
    Object.assign(values, { when: "seasons", season: year === null ? "" : seasons.map((s) => `${year}-${s}`).join(",") });
  }
  return values;
}
