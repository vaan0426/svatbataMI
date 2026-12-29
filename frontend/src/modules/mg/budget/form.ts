import { t } from "@/i18n";
import type { BudgetLineInput } from "@/lib/api/budget";
import { isCategoryKey } from "@/lib/categories";
import { parseIsoDate } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";
import type { BudgetLine } from "@/lib/api/tasks";

import { loadedPrice } from "../tasks/money";
import { normalizeMoney } from "../wedding/form";

// Формите за разход: нов, промяна на вписан на ръка и промяна на ред от задача.
// Нов разход праща само попълненото. При промяна формата показва всичко, затова празна сума
// става 0, а празна дата маха срока. Редът от задача никога не праща име, вид и договорена цена.

export const TITLE_MAX = 160;
/** Залата и храната не са редове в разходите (apps/budget/services.py). */
export const VENUE_KIND = "venue";

const AMOUNTS = ["planned", "agreed", "paid"] as const;

export type ParsedLine =
  | { ok: true; input: BudgetLineInput; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

type Errors = Record<string, string>;

/** Какво стои в полетата на формата. */
export interface LineValues {
  title: string;
  category: string;
  planned: string;
  agreed: string;
  paid: string;
  due_date: string;
}

/** "1200.00" → "1200"; "1200.50" → "1200,50"; нулата е празно поле. */
const forField = (value: string): string => (loadedPrice(value) ?? "").replace(/\.0+$/, "").replace(".", ",");

/** Записаният ред, както се показва във формата за промяна. */
export function lineValues(line: BudgetLine): LineValues {
  return {
    title: line.title,
    category: line.category,
    planned: forField(line.planned),
    agreed: forField(line.agreed),
    paid: forField(line.paid),
    due_date: line.due_date ?? "",
  };
}

function money(
  formData: FormData,
  names: ReadonlyArray<(typeof AMOUNTS)[number]>,
  keep: boolean,
  input: BudgetLineInput,
  values: Record<string, string>,
  errors: Errors,
) {
  for (const name of names) {
    values[name] = formText(formData, name);
    const amount = normalizeMoney(values[name] ?? "");
    if (amount === null) errors[name] = t("budget.errors.amount");
    else if (amount !== "") input[name] = amount;
    else if (keep) input[name] = "0";
  }
}

function dueDate(
  formData: FormData,
  keep: boolean,
  input: BudgetLineInput,
  values: Record<string, string>,
  errors: Errors,
) {
  const date = formText(formData, "due_date");
  values.due_date = date;
  if (date && !parseIsoDate(date)) errors.due_date = t("budget.errors.due");
  else if (date) input.due_date = date;
  else if (keep) input.due_date = null;
}

function outcome(input: BudgetLineInput, values: Record<string, string>, errors: Errors): ParsedLine {
  if (Object.keys(errors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
}

/** Разход, вписан на ръка: „add“ — нов, „edit“ — промяна. */
export function parseLineForm(formData: FormData, mode: "add" | "edit"): ParsedLine {
  const values: Record<string, string> = {};
  const errors: Errors = {};
  const input: BudgetLineInput = {};

  const title = formText(formData, "title");
  values.title = title;
  // Както брои сървърът: по знаци, не по UTF-16.
  if (!title || [...title].length > TITLE_MAX) errors.title = t("budget.errors.title");
  else input.title = title;

  const category = formText(formData, "category");
  values.category = category;
  if (!isCategoryKey(category) || category === VENUE_KIND) errors.category = t("budget.errors.category");
  else input.category = category;

  const keep = mode === "edit";
  money(formData, AMOUNTS, keep, input, values, errors);
  dueDate(formData, keep, input, values, errors);

  // „Виждам го само аз“ — само при нов; „направете го споделен“ — само при промяна на скрит.
  if (mode === "add" && formData.has("hidden")) {
    values.hidden = "1";
    input.is_private = true;
  }
  if (mode === "edit" && formData.has("share")) {
    values.share = "1";
    input.is_private = false;
  }
  return outcome(input, values, errors);
}

/** Ред от задача: само плануваното, даденото и срокът. */
export function parseTaskLineForm(formData: FormData): ParsedLine {
  const values: Record<string, string> = {};
  const errors: Errors = {};
  const input: BudgetLineInput = {};
  money(formData, ["planned", "paid"], true, input, values, errors);
  dueDate(formData, true, input, values, errors);
  return outcome(input, values, errors);
}
