import { t } from "@/i18n";
import type { CorkageUnit, TermAnswer, VenueTerms, VenueTermsInput } from "@/lib/api/venues";
import { formText } from "@/lib/forms";

import { outcome, parseMoney, parseWhole, type Parsed } from "./form";

// Формата за условията: чете полетата, проверява ги със същите правила като сървъра
// (apps/venues, VenueTerms) и ги превръща в тялото на PUT. PUT заменя всичко, затова
// тялото винаги носи всяко поле. Празният избор е „Не е посочено“ — не е „Не“.

export const TERM_ANSWERS: readonly Exclude<TermAnswer, "">[] = ["not_allowed", "free", "fee", "ask"];
export const CORKAGE_UNITS: readonly Exclude<CorkageUnit, "">[] = ["per_bottle", "per_guest"];
/** Отговорите за кухнята във формата. */
export const KITCHEN_ANSWERS = ["yes", "no"] as const;
/** Границите на срока за крайния брой гости (сървърът пази същите). */
export const DAYS_MIN = 1;
export const DAYS_MAX = 365;

export type TermsField = keyof VenueTermsInput;
export type TermsValues = Record<TermsField, string>;

/** Непознат отговор → null; празен си остава празен („Не е посочено“). */
function answerOf<T extends string>(raw: string, allowed: readonly T[]): T | "" | null {
  if (raw === "") return "";
  return allowed.find((item) => item === raw) ?? null;
}

/**
 * Сумите и мярката вървят само с „срещу такса“. При друг отговор полетата им са скрити на
 * екрана и каквото е останало в тях не се праща.
 */
export function parseTermsForm(formData: FormData): Parsed<VenueTermsInput> {
  const values: TermsValues = {
    own_drinks: formText(formData, "own_drinks"),
    corkage_unit: formText(formData, "corkage_unit"),
    corkage_fee: formText(formData, "corkage_fee"),
    outside_cake: formText(formData, "outside_cake"),
    outside_catering: formText(formData, "outside_catering"),
    outside_food_fee: formText(formData, "outside_food_fee"),
    final_count_days: formText(formData, "final_count_days"),
    has_kitchen: formText(formData, "has_kitchen"),
  };
  const errors: Record<string, string> = {};
  const invalid = t("res.fields.answerInvalid");

  const input: VenueTermsInput = {
    own_drinks: "",
    corkage_unit: "",
    corkage_fee: null,
    outside_cake: "",
    outside_catering: "",
    outside_food_fee: null,
    final_count_days: null,
    has_kitchen: null,
  };

  for (const field of ["own_drinks", "outside_cake", "outside_catering"] as const) {
    const answer = answerOf(values[field], TERM_ANSWERS);
    if (answer === null) errors[field] = invalid;
    else input[field] = answer;
  }

  if (input.own_drinks === "fee") {
    const unit = answerOf(values.corkage_unit, CORKAGE_UNITS);
    if (unit === null || unit === "") errors.corkage_unit = t("res.fields.corkageUnitRequired");
    else input.corkage_unit = unit;
    const fee = parseMoney(values.corkage_fee);
    if (fee === "") errors.corkage_fee = t("res.fields.corkageFeeRequired");
    else if (fee === null) errors.corkage_fee = t("res.fields.feeInvalid");
    else input.corkage_fee = fee;
  }

  if (input.outside_cake === "fee" || input.outside_catering === "fee") {
    const fee = parseMoney(values.outside_food_fee);
    if (fee === "") errors.outside_food_fee = t("res.fields.foodFeeRequired");
    else if (fee === null) errors.outside_food_fee = t("res.fields.feeInvalid");
    else input.outside_food_fee = fee;
  }

  if (values.final_count_days !== "") {
    const days = parseWhole(values.final_count_days, DAYS_MIN, DAYS_MAX);
    if (days === null) errors.final_count_days = t("res.fields.daysInvalid");
    else input.final_count_days = days;
  }

  const kitchen = answerOf(values.has_kitchen, KITCHEN_ANSWERS);
  if (kitchen === null) errors.has_kitchen = invalid;
  else if (kitchen !== "") input.has_kitchen = kitchen === "yes";

  return outcome(input, errors, values);
}

/** "30.00" → "30"; "5.50" → "5,50" — за стойността в полето. */
function moneyForField(value: string | null): string {
  return value === null ? "" : value.replace(/\.0+$/, "").replace(".", ",");
}

/** Записаните условия като стойности на полетата. */
export function termsFormValues(terms: VenueTerms): TermsValues {
  return {
    own_drinks: terms.own_drinks,
    corkage_unit: terms.corkage_unit,
    corkage_fee: moneyForField(terms.corkage_fee),
    outside_cake: terms.outside_cake,
    outside_catering: terms.outside_catering,
    outside_food_fee: moneyForField(terms.outside_food_fee),
    final_count_days: terms.final_count_days === null ? "" : String(terms.final_count_days),
    has_kitchen: terms.has_kitchen === null ? "" : terms.has_kitchen ? "yes" : "no",
  };
}
