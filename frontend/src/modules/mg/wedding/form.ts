import { t } from "@/i18n";
import { fieldErrorText } from "@/i18n/errors";
import type { Wedding, WeddingInput } from "@/lib/api/types";
import { parseIsoDate } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";

// Формата за сватбата (създаване и промяна): чете полетата, проверява ги, преди
// да питаме сървъра, и ги превръща в тялото на заявката. Само полета, които
// сървърът приема: title, date, city, expected_guests, budget_total.
// Поле, което формата не показва (например бюджетът за човек без право), не се праща.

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

  if ("date" in values) {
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
export function weddingFormValues(wedding: Wedding): Record<WeddingFormField, string> {
  return {
    title: wedding.title,
    date: wedding.date ?? "",
    city: wedding.city ?? "",
    expected_guests: String(wedding.expected_guests ?? 0),
    budget_total: moneyForField(wedding.budget_total),
  };
}
