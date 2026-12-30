import { t } from "@/i18n";
import { formText } from "@/lib/forms";

import {
  EMPTY_FIELDS,
  fieldsFromAnswers,
  isCitySlug,
  isDay,
  isMonth,
  isName,
  isSeason,
  LIMITS,
  SEASONS,
  seasonEnd,
  seasonYears,
  WHEN_KINDS,
  type SetupAnswers,
  type SetupFields,
  type SetupWhen,
  type WhenKind,
} from "./answers";

// Проверката на изпратена форма от въпросите на /zapochnete. Всичко пратено е непроверено.
// Пипат се само частите, чиито полета са във формата (presence), затова един въпрос не изтрива
// отговорите на другите. При „Кога“ се четат само полетата на избрания вариант — останалите се
// пренебрегват, дори да са пратени.

export interface ParsedSetup {
  /** Само частите от тази форма. Важи, когато errors е празен. */
  patch: Partial<SetupAnswers>;
  /** Каквото човекът е написал — за да не го пише пак. */
  fields: SetupFields;
  /** Грешка под всяко сгрешено поле. */
  errors: Record<string, string>;
}

export interface ParseOptions {
  /** Днес по българския календар. */
  today: string;
  /** Градовете от сървъра; null — списъкът не се зареди (проверява се само видът на стойността). */
  citySlugs: readonly string[] | null;
}

/** „1 500 €“ → "1500". */
const compact = (value: string) => value.replace(/[\s\u00a0€]/g, "");

function number(raw: string, max: number): number | null | "invalid" {
  const digits = compact(raw);
  if (digits === "") return null;
  if (!/^\d{1,12}$/.test(digits)) return "invalid";
  const value = Number(digits);
  return value >= 1 && value <= max ? value : "invalid";
}

/** Двойката „от – до“: и двете по избор; „до“ не може да е по-малко от „от“. */
function range(
  fields: SetupFields,
  errors: Record<string, string>,
  from: "guests_from" | "budget_from",
  to: "guests_to" | "budget_to",
  max: number,
  invalid: string,
): [number | null, number | null] {
  const low = number(fields[from], max);
  const high = number(fields[to], max);
  if (low === "invalid") errors[from] = invalid;
  if (high === "invalid") errors[to] = invalid;
  if (low === "invalid" || high === "invalid") return [null, null];
  if (low !== null && high !== null && high < low) errors[to] = t("setup.errors.upsideDown");
  return [low, high];
}

/** Дата за избор: истинска, не е минала и не е прекалено далеч; иначе текстът на грешката. */
function dayError(value: string, today: string): string | null {
  if (!isDay(value)) return t("setup.errors.date");
  if (value < today) return t("setup.errors.datePassed");
  if (Number(value.slice(0, 4)) > Number(today.slice(0, 4)) + LIMITS.farYears) return t("setup.errors.dateFar");
  return null;
}

function seasonsAnswer(fields: SetupFields, errors: Record<string, string>, today: string): SetupWhen {
  const chosen = SEASONS.filter((season) => fields.season.includes(season));
  if (fields.season.some((value) => !isSeason(value))) errors.season = t("setup.errors.season");
  let year: number | null = null;
  if (fields.year !== "") {
    year = /^\d{4}$/.test(fields.year) ? Number(fields.year) : null;
    // Минала година (записана отдавна) не е „извън списъка“: долу се казва, че сезонът е минал.
    const gone = year !== null && year >= 2000 && year < (seasonYears(today)[0] as number);
    if (year === null || (!gone && !seasonYears(today).includes(year))) errors.year = t("setup.errors.year");
  }
  if (chosen.length === 0) {
    if (year !== null) errors.season = t("setup.errors.seasonMissing");
    return { kind: "unknown" };
  }
  if (year !== null && !errors.year && chosen.some((season) => seasonEnd(season, year) < today)) {
    errors.season = t("setup.errors.seasonPassed");
  }
  return { kind: "seasons", seasons: chosen, year };
}

function datesAnswer(fields: SetupFields, errors: Record<string, string>, today: string): SetupWhen {
  if (fields.day.length > LIMITS.dates) errors.day_0 = t("setup.errors.tooManyDates");
  const good: string[] = [];
  fields.day.slice(0, LIMITS.dates).forEach((value, index) => {
    if (value === "") return;
    const error = dayError(value, today);
    if (error) errors[`day_${index}`] = error;
    else good.push(value);
  });
  const dates = [...new Set(good)].sort();
  if (dates.length === 0) return { kind: "unknown" };
  // Една възможна дата е точната дата.
  if (dates.length === 1) return { kind: "date", date: dates[0] as string };
  return { kind: "dates", dates };
}

function periodAnswer(fields: SetupFields, errors: Record<string, string>, today: string): SetupWhen {
  const { period_from: from, period_to: to } = fields;
  if (from === "" && to === "") return { kind: "unknown" };
  const fromError = from === "" ? t("setup.errors.periodOpen") : dayError(from, today);
  const toError = to === "" ? t("setup.errors.periodOpen") : dayError(to, today);
  if (fromError) errors.period_from = fromError;
  if (toError) errors.period_to = toError;
  if (!fromError && !toError && to < from) errors.period_to = t("setup.errors.periodUpsideDown");
  // Период от един ден е точната дата (сървърът не приема такъв период).
  if (!fromError && !toError && from === to) return { kind: "date", date: from };
  return { kind: "period", from, to };
}

function whenAnswer(fields: SetupFields, errors: Record<string, string>, today: string): SetupWhen {
  if (!(WHEN_KINDS as readonly string[]).includes(fields.when)) {
    errors.when = t("setup.errors.when");
    return { kind: "unknown" };
  }
  switch (fields.when as WhenKind) {
    case "seasons":
      return seasonsAnswer(fields, errors, today);
    case "date": {
      if (fields.date === "") return { kind: "unknown" };
      const error = dayError(fields.date, today);
      if (error) errors.date = error;
      return { kind: "date", date: fields.date };
    }
    case "dates":
      return datesAnswer(fields, errors, today);
    case "period":
      return periodAnswer(fields, errors, today);
    case "month": {
      if (fields.month === "") return { kind: "unknown" };
      const last = `${Number(today.slice(0, 4)) + LIMITS.yearsAhead}-12`;
      if (!isMonth(fields.month) || fields.month > last) errors.month = t("setup.errors.month");
      else if (fields.month < today.slice(0, 7)) errors.month = t("setup.errors.monthPassed");
      return { kind: "month", month: fields.month };
    }
    default:
      return { kind: "unknown" };
  }
}

/** Малкото име: излишните интервали се махат; празно → null. */
function name(fields: SetupFields, errors: Record<string, string>, key: "bride" | "groom"): string | null {
  const value = fields[key].replace(/\s+/g, " ").trim();
  if (value === "") return null;
  const long = value.length > LIMITS.name;
  if (!isName(value)) errors[key] = t(long ? "setup.errors.nameLong" : "setup.errors.name");
  return value;
}

export function parseSetupForm(formData: FormData, { today, citySlugs }: ParseOptions): ParsedSetup {
  const all = (key: string) =>
    formData
      .getAll(key)
      .map((value) => (typeof value === "string" ? value.trim().slice(0, 200) : ""));
  const one = (key: string) => formText(formData, key).slice(0, 200);
  const fields: SetupFields = {
    ...EMPTY_FIELDS,
    city: one("city"),
    budget_from: one("budget_from"),
    budget_to: one("budget_to"),
    guests_from: one("guests_from"),
    guests_to: one("guests_to"),
    when: one("when"),
    date: one("date"),
    day: all("day").slice(0, LIMITS.dates + 1),
    period_from: one("period_from"),
    period_to: one("period_to"),
    month: one("month"),
    season: all("season").slice(0, 10),
    year: one("year"),
    bride: one("bride"),
    groom: one("groom"),
  };
  const errors: Record<string, string> = {};
  const patch: Partial<SetupAnswers> = {};

  if (formData.has("city")) {
    const city = fields.city;
    if (city === "") patch.city = null;
    else if (isCitySlug(city) && (citySlugs === null || citySlugs.includes(city))) patch.city = city;
    else errors.city = t("setup.errors.city");
  }
  if (formData.has("budget_from") || formData.has("budget_to")) {
    [patch.budgetFrom, patch.budgetTo] = range(fields, errors, "budget_from", "budget_to", LIMITS.budget, t("setup.errors.budget"));
  }
  if (formData.has("guests_from") || formData.has("guests_to")) {
    [patch.guestsFrom, patch.guestsTo] = range(fields, errors, "guests_from", "guests_to", LIMITS.guests, t("setup.errors.guests"));
  }
  if (formData.has("when")) patch.when = whenAnswer(fields, errors, today);
  if (formData.has("bride")) patch.bride = name(fields, errors, "bride");
  if (formData.has("groom")) patch.groom = name(fields, errors, "groom");

  return { patch, fields, errors };
}

const filled = (values: readonly string[]) => values.filter(Boolean).sort().join();

/** Полетата на всеки вариант на „Кога“; останалите не се четат. */
const WHEN_FIELDS: Record<string, readonly (keyof SetupFields)[]> = {
  seasons: ["season", "year"],
  date: ["date"],
  dates: ["day"],
  period: ["period_from", "period_to"],
  month: ["month"],
};

/**
 * Дали въпросът е изпратен така, както е показан за записаните отговори — тоест човекът не е
 * пипал нищо. Тогава може да си тръгне и когато записаното вече не минава проверката (минал ден,
 * месец, сезон): нищо не се пише и отговорът остава.
 */
export function isUntouched(
  formData: FormData,
  fields: SetupFields,
  saved: SetupAnswers,
  citySlugs: readonly string[] | null,
): boolean {
  const shown = fieldsFromAnswers(saved);
  // Град, който вече не е в списъка, се показва като „Още не знаем“ — и това не е промяна.
  const city = citySlugs && !citySlugs.includes(shown.city) ? "" : shown.city;
  const same = (key: keyof SetupFields) => {
    const [now, was] = [fields[key], key === "city" ? city : shown[key]];
    return typeof now === "string" ? now === was : filled(now) === filled(was as readonly string[]);
  };
  const keys = (["city", "budget_from", "budget_to", "guests_from", "guests_to", "when", "bride", "groom"] as const).filter(
    (key) => formData.has(key),
  );
  return [...keys, ...(formData.has("when") ? (WHEN_FIELDS[fields.when] ?? []) : [])].every(same);
}
