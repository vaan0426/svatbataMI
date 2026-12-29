import { t, type MessageKey } from "@/i18n";
import type { FirmAmounts, OutsideFirmInput } from "@/lib/api/tasks";
import { parseIsoDate } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";

import { normalizeMoney } from "../wedding/form";

// Формите „Избрахме тази“ и „Впиши фирма“: четене, проверка и тяло на заявката.
// Празно поле не се праща (сървърът оставя вписаното), освен когато формата го е показала
// попълнено и човекът го е изтрил — скритите „had_…“ казват това: сумата става 0, срокът се маха,
// телефонът, сайтът и бележката се изчистват.

export const FIRM_NAME_MAX = 160;
export const CITY_MAX = 120;
export const PHONE_MAX = 32;
export const WEBSITE_MAX = 200;
export const NOTE_MAX = 500;

export type ParsedFirm<T> =
  | { ok: true; input: T; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

type Errors = Record<string, string>;

function amounts(formData: FormData, values: Record<string, string>, errors: Errors): FirmAmounts {
  const out: FirmAmounts = {};
  for (const name of ["agreed", "paid"] as const) {
    if (!formData.has(name)) continue;
    values[name] = formText(formData, name);
    const money = normalizeMoney(values[name] ?? "");
    if (money === null) errors[name] = t("tasks.firm.errors.amount");
    else if (money !== "") out[name] = money;
    else if (formData.has(`had_${name}`)) out[name] = "0";
  }
  if (formData.has("due_date")) {
    const date = formText(formData, "due_date");
    values.due_date = date;
    if (date && !parseIsoDate(date)) errors.due_date = t("tasks.errors.due");
    else if (date) out.due_date = date;
    else if (formData.has("had_due_date")) out.due_date = null;
  }
  return out;
}

function outcome<T>(input: T, values: Record<string, string>, errors: Errors): ParsedFirm<T> {
  if (Object.keys(errors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: errors, values }, values };
}

export function parseChosenForm(formData: FormData): ParsedFirm<FirmAmounts> {
  const values: Record<string, string> = {};
  const errors: Errors = {};
  const input = amounts(formData, values, errors);
  return outcome(input, values, errors);
}

/** „www.primer.bg“ → „https://www.primer.bg“; празно → ""; не прилича на адрес → null. */
export function normalizeWebsite(raw: string): string | null {
  if (raw === "") return "";
  const full = raw.includes("://") ? raw : `https://${raw}`;
  if (/\s/.test(full) || full.length > WEBSITE_MAX) return null;
  try {
    const url = new URL(full);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".") ? full : null;
  } catch {
    return null;
  }
}

type Contacts = Pick<OutsideFirmInput, "phone" | "website" | "note">;

/** Както сървърът сравнява имена и градове: без излишно празно място и без главни букви. */
const folded = (text: string) => text.trim().split(/\s+/).join(" ").toLowerCase();

/**
 * Телефон, сайт и бележка. Сървърът помни вписаната фирма по име и град — и от друга задача — и
 * презаписва всеки изпратен контакт. Затова празен се праща само когато формата го е показала
 * попълнен и човекът го е изтрил; при сменено име или град изтритото е било на предишната фирма.
 */
function contacts(formData: FormData, typed: Required<Contacts>): Contacts {
  const renamed = (["name", "city"] as const).some(
    (key) => formData.has(`was_${key}`) && folded(formText(formData, `was_${key}`)) !== folded(formText(formData, key)),
  );
  const out: Contacts = {};
  for (const key of ["phone", "website", "note"] as const) {
    if (typed[key] !== "") out[key] = typed[key];
    else if (formData.has(`had_${key}`) && !renamed) out[key] = "";
  }
  return out;
}

export function parseTypedForm(formData: FormData): ParsedFirm<OutsideFirmInput> {
  const values: Record<string, string> = {};
  const errors: Errors = {};
  for (const name of ["name", "city", "phone", "website", "note"]) values[name] = formText(formData, name);
  const note = (values.note ?? "").replace(/\r\n/g, "\n");

  const limit = (field: string, text: string, max: number, key: MessageKey) => {
    if ([...text].length > max) errors[field] = t(key);
  };
  if (!values.name) errors.name = t("tasks.firm.errors.name");
  limit("name", values.name ?? "", FIRM_NAME_MAX, "tasks.firm.errors.name");
  // Без град на сватбата сървърът няма какво да запише вместо празното.
  if (!values.city && formData.has("needs_city")) errors.city = t("tasks.firm.errors.city");
  limit("city", values.city ?? "", CITY_MAX, "tasks.firm.errors.city");
  limit("phone", values.phone ?? "", PHONE_MAX, "tasks.firm.errors.phone");
  limit("note", note, NOTE_MAX, "tasks.firm.errors.note");
  const website = normalizeWebsite(values.website ?? "");
  if (website === null) errors.website = t("tasks.firm.errors.website");

  const input: OutsideFirmInput = {
    name: values.name ?? "",
    city: values.city ?? "",
    ...contacts(formData, { phone: values.phone ?? "", website: website ?? "", note }),
    ...amounts(formData, values, errors),
  };
  return outcome(input, values, errors);
}
