import { t } from "@/i18n";
import type { DealMarkInput } from "@/lib/api/deals";
import { parseIsoDate, todayIso } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";

// Четене на формите за отметка и за отмяна преди да питаме сървъра. Границите са тези на
// сървъра (deals/serializers.py): сума над нула до две цифри след запетаята, ден не по-късно
// от днес, бележка до 200 и причина до 2000 знака.

export const NOTE_MAX = 200;
export const REASON_MAX = 2000;

/** "1 200,50 €" → "1200.50"; нула, буква или повече от две цифри след запетаята → null. */
export function parseAmount(raw: string): string | null {
  const clean = raw.replace(/[\s€]/g, "").replace(",", ".");
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const whole = String(Number(match[1]));
  const cents = (match[2] ?? "").padEnd(2, "0");
  return whole === "0" && cents === "00" ? null : `${whole}.${cents}`;
}

/** Предлаганата сума в полето: "900.00" → "900", "900.50" → "900,50". */
export function amountInput(value: string): string {
  return value.replace(/\.00$/, "").replace(".", ",");
}

type Parsed<T> = { ok: true; input: T; values: Record<string, string> } | { ok: false; state: FormState; values: Record<string, string> };

function result<T>(input: T, values: Record<string, string>, fieldErrors: Record<string, string>): Parsed<T> {
  if (Object.keys(fieldErrors).length === 0) return { ok: true, input, values };
  return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values }, values };
}

export function parseMarkForm(formData: FormData, today: string = todayIso()): Parsed<DealMarkInput> {
  const values = {
    amount: formText(formData, "amount"),
    moved_on: formText(formData, "moved_on"),
    note: formText(formData, "note"),
  };
  const errors: Record<string, string> = {};
  const amount = parseAmount(values.amount);
  if (amount === null) errors.amount = t("deals.errors.amount");
  if (!parseIsoDate(values.moved_on) || values.moved_on > today) errors.moved_on = t("deals.errors.movedOn");
  if (values.note.length > NOTE_MAX) errors.note = t("deals.errors.note");
  return result({ amount: amount ?? "", moved_on: values.moved_on, note: values.note }, values, errors);
}

export function parseCancelForm(formData: FormData): Parsed<{ reason: string }> {
  const values = { reason: formText(formData, "reason") };
  const errors: Record<string, string> = {};
  // Браузърът праща нов ред като два знака; сървърът брои след своята обработка.
  const reason = values.reason.replace(/\r\n/g, "\n");
  if (reason === "" || reason.length > REASON_MAX) errors.reason = t("deals.errors.reason");
  return result({ reason }, values, errors);
}

/** Номер от скрито поле на формата; нещо друго → null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^[1-9]\d{0,11}$/.test(raw) ? Number(raw) : null;
}
