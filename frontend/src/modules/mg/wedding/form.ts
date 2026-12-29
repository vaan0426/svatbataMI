import { t } from "@/i18n";
import { fieldErrorText } from "@/i18n/errors";
import type { Wedding, WeddingInput } from "@/lib/api/types";
import { parseIsoDate } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";

import { DATE_CHOICES_DEFAULT, lastDayOfMonth, seasonCode, SEASONS_MAX, WHEN_FORMS, whenForm, type WhenForm } from "./when";

// Формата за сватбата (създаване и промяна): чете полетата, проверява ги, преди
// да питаме сървъра, и ги превръща в тялото на заявката. Само полета, които
// сървърът приема: title, date, city, expected_guests, budget_total.
// Поле, което формата не показва (например бюджетът за човек без право), не се праща.
// „Основни данни“ пита и „кога“ (полето when): точна дата, месец, възможни дни, период,
// сезони или още нищо — четат се само полетата на избраното. Новата сватба пита само за дата.

export const WEDDING_FORM_FIELDS = ["title", "date", "city", "expected_guests", "budget_total"] as const;
export type WeddingFormField = (typeof WEDDING_FORM_FIELDS)[number];

export const TITLE_MAX = 160;
const GUESTS_PATTERN = /^\d{1,5}$/;
const MONEY_PATTERN = /^\d{1,10}(?:\.\d{1,2})?$/;
const CITY_PATTERN = /^[a-z0-9-]{1,64}$/;

export type WeddingFormResult =
  | { ok: true; input: Partial<WeddingInput>; values: Record<string, string> }
  | { ok: false; state: FormState };

/** „8 000,50“ → "8000.50"; празно → ""; не е сума → null. */
export function normalizeMoney(raw: string): string | null {
  const compact = raw.replace(/[\s\u00a0]/g, "").replace(",", ".");
  if (compact === "") return "";
  return MONEY_PATTERN.test(compact) ? compact : null;
}

type Errors = Record<string, string>;

/** Имената на дните в състоянието на формата: date_choice_1, date_choice_2 … */
export const dayField = (number: number) => `date_choice_${number}`;

/** Границата на възможните дни, както я е казал сървърът при показването на формата. */
function maxDays(raw: string | undefined): number {
  return raw && /^\d{1,2}$/.test(raw) && Number(raw) > 1 ? Number(raw) : DATE_CHOICES_DEFAULT;
}

/** „Кога“ от „Основни данни“: полетата на избрания вид; другите не се четат. */
function parseWhen(formData: FormData, values: Errors, errors: Errors, input: Partial<WeddingInput>): void {
  const kind = formText(formData, "when") as WhenForm;
  values.when = kind;
  for (const field of ["date", "month", "month_year", "date_from", "date_to", "date_choices_max"]) {
    if (formData.has(field)) values[field] = formText(formData, field);
  }
  const days = formData.getAll("date_choice").map((value) => (typeof value === "string" ? value.trim() : ""));
  days.forEach((day, index) => (values[dayField(index + 1)] = day));
  const seasons = formData.getAll("season").map(String);
  values.season = seasons.join(",");

  if (!(WHEN_FORMS as readonly string[]).includes(kind)) {
    errors.date_form = fieldErrorText("date_form", "wedding");
    return;
  }
  if (kind === "exact") {
    const date = values.date ?? "";
    if (date === "") errors.date = t("wedding.ranges.errors.dateNeeded");
    else if (!parseIsoDate(date)) errors.date = t("wedding.fields.dateInvalid");
    else Object.assign(input, { date, date_month_only: false, date_form: "" });
  } else if (kind === "month") {
    const month = Number(values.month);
    const year = /^\d{4}$/.test(values.month_year ?? "") ? Number(values.month_year) : 0;
    if (!Number.isInteger(month) || month < 1 || month > 12 || !year) errors.month = t("wedding.ranges.errors.monthNeeded");
    else Object.assign(input, { date: lastDayOfMonth(year, month), date_month_only: true, date_form: "" });
  } else if (kind === "dates") {
    const written = days.filter((day) => day !== "");
    const chosen = [...new Set(written)].sort();
    const most = maxDays(values.date_choices_max);
    if (written.some((day) => !parseIsoDate(day))) errors.date_choices = t("wedding.fields.dateInvalid");
    else if (chosen.length < 2) errors.date_choices = t("wedding.ranges.errors.daysFew");
    else if (chosen.length > most) errors.date_choices = t("wedding.ranges.errors.daysMany", { max: most });
    else Object.assign(input, { date_form: "dates", date_choices: chosen });
  } else if (kind === "period") {
    const from = values.date_from ?? "";
    const to = values.date_to ?? "";
    for (const [name, value] of [["date_from", from], ["date_to", to]] as const) {
      if (value === "") errors[name] = t("wedding.ranges.errors.periodEnds");
      else if (!parseIsoDate(value)) errors[name] = t("wedding.fields.dateInvalid");
    }
    if (errors.date_from || errors.date_to) return;
    if (from >= to) errors.date_to = t("wedding.ranges.errors.periodOrder");
    else Object.assign(input, { date_form: "period", date_from: from, date_to: to });
  } else if (kind === "seasons") {
    const chosen = [...new Set(seasons)].filter((code) => seasonCode(code) !== null);
    if (chosen.length === 0) errors.date_choices = t("wedding.ranges.errors.seasonNeeded");
    else if (chosen.length > SEASONS_MAX) errors.date_choices = t("wedding.ranges.errors.seasonMany", { max: SEASONS_MAX });
    else Object.assign(input, { date_form: "seasons", date_choices: chosen });
  } else {
    Object.assign(input, { date: null, date_form: "" });
  }
}

export function parseWeddingForm(formData: FormData): WeddingFormResult {
  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  const input: Partial<WeddingInput> = {};

  for (const field of WEDDING_FORM_FIELDS) {
    if (formData.has(field)) values[field] = formText(formData, field);
  }

  // Името е задължително и в двата случая.
  const title = values.title ?? "";
  if (title === "") errors.title = t("wedding.fields.titleRequired");
  else if (title.length > TITLE_MAX) errors.title = t("wedding.fields.titleTooLong");
  else input.title = title;

  if (formData.has("when")) {
    parseWhen(formData, values, errors, input);
  } else if ("date" in values) {
    const date = values.date ?? "";
    if (date === "") input.date = null;
    else if (parseIsoDate(date)) input.date = date;
    else errors.date = t("wedding.fields.dateInvalid");
  }

  if ("city" in values) {
    const city = values.city ?? "";
    if (city === "") input.city = null;
    else if (CITY_PATTERN.test(city)) input.city = city;
    else errors.city = fieldErrorText("city", "wedding");
  }

  if ("expected_guests" in values) {
    const guests = values.expected_guests ?? "";
    if (guests === "") input.expected_guests = 0;
    else if (GUESTS_PATTERN.test(guests)) input.expected_guests = Number(guests);
    else errors.expected_guests = t("wedding.fields.guestsInvalid");
  }

  if ("budget_total" in values) {
    const money = normalizeMoney(values.budget_total ?? "");
    if (money === null) errors.budget_total = t("wedding.fields.budgetInvalid");
    else input.budget_total = money === "" ? null : money;
  }

  // „От“ на гостите и бюджета: по желание, само заедно с „До“ и не по-голямо от него.
  if (formData.has("guests_from")) {
    const raw = formText(formData, "guests_from");
    values.guests_from = raw;
    const from = raw === "" ? null : GUESTS_PATTERN.test(raw) ? Number(raw) : Number.NaN;
    if (Number.isNaN(from) || from === 0) errors.guests_from = t("wedding.ranges.errors.guestsFrom");
    else {
      input.guests_from = from;
      const to = input.expected_guests;
      if (from !== null && to !== undefined) {
        if (to === 0) errors.expected_guests = t("wedding.ranges.errors.guestsTo");
        else if (from > to) errors.expected_guests = t("wedding.ranges.errors.guestsOrder");
      }
    }
  }
  if (formData.has("budget_from")) {
    values.budget_from = formText(formData, "budget_from");
    const from = normalizeMoney(values.budget_from);
    if (from === null) errors.budget_from = t("wedding.fields.budgetInvalid");
    else {
      input.budget_from = from === "" ? null : from;
      const to = input.budget_total;
      if (from !== "" && to !== undefined) {
        if (to === null) errors.budget_total = t("wedding.ranges.errors.budgetTo");
        else if (Number(from) > Number(to)) errors.budget_total = t("wedding.ranges.errors.budgetOrder");
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values } };
  }
  return { ok: true, input, values };
}

/** "8000.00" → "8000"; "8000.50" → "8000.50" — за стойността в полето. */
function moneyForField(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\.0+$/, "");
}

/** Стойностите на сватбата за полетата на формата. */
export function weddingFormValues(wedding: Wedding): Record<WeddingFormField, string> & Record<string, string> {
  const kind = whenForm(wedding);
  const choices = wedding.date_choices ?? [];
  const month = kind === "month" ? parseIsoDate(wedding.date) : null;
  return {
    title: wedding.title,
    // Последният ден на месеца не е ден на сватбата — полето за точна дата остава празно.
    date: kind === "exact" ? (wedding.date ?? "") : "",
    city: wedding.city ?? "",
    // 0 значи „не е казано“: полето остава празно.
    expected_guests: wedding.expected_guests ? String(wedding.expected_guests) : "",
    budget_total: moneyForField(wedding.budget_total),
    guests_from: wedding.guests_from ? String(wedding.guests_from) : "",
    budget_from: moneyForField(wedding.budget_from),
    when: kind,
    month: month ? String(month.month) : "",
    month_year: month ? String(month.year) : "",
    date_from: kind === "period" ? (wedding.date_from ?? "") : "",
    date_to: kind === "period" ? (wedding.date_to ?? "") : "",
    season: kind === "seasons" ? choices.join(",") : "",
    date_choices_max: String(wedding.date_choices_max ?? DATE_CHOICES_DEFAULT),
    ...Object.fromEntries(kind === "dates" ? choices.map((day, index) => [dayField(index + 1), day]) : []),
  };
}
