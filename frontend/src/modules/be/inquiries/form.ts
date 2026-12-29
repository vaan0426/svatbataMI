import { t } from "@/i18n";
import type { NewInquiryInput } from "@/lib/api/inquiries";
import { isCategoryKey } from "@/lib/categories";
import { parseIsoDate } from "@/lib/format";
import { formText, type FormState } from "@/lib/forms";
import { parseFirmId } from "@/lib/routes";

// Полетата на формата за ново запитване → тялото, което сървърът приема.

/** Колкото приема сървърът (backend/apps/inquiries/serializers.py). */
export const MESSAGE_MAX = 4000;
export const GUESTS_MAX = 100_000;

export type ParsedInquiry =
  | { ok: true; wedding: number; input: NewInquiryInput; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

export function parseInquiryForm(formData: FormData, today: string): ParsedInquiry {
  const businesses = [
    ...new Set(
      formData
        .getAll("firm")
        .map((value) => (typeof value === "string" ? parseFirmId(value) : null))
        .filter((id): id is number => id !== null),
    ),
  ];
  // Браузърът праща нов ред като два знака, а полето брои един — иначе дългото съобщение би отпаднало.
  const message = formText(formData, "message").replace(/\r\n/g, "\n");
  const date = formText(formData, "event_date");
  const guests = formText(formData, "guests_count").replace(/\s/g, "");
  // „firms“ помни за кои фирми е бил отговорът: след махане на фирма отказът за тях не важи.
  const values = { message, event_date: date, guests_count: guests, firms: businesses.join(".") };

  const wedding = parseFirmId(formText(formData, "wedding"));
  const category = formText(formData, "category");
  if (wedding === null || !isCategoryKey(category)) {
    return { ok: false, values, state: { ok: false, message: t("errors.generic"), values } };
  }

  const fieldErrors: Record<string, string> = {};
  if (businesses.length === 0) fieldErrors.businesses = t("inquiries.errors.noFirms");
  if (message === "") fieldErrors.message = t("inquiries.errors.message");
  else if (message.length > MESSAGE_MAX) fieldErrors.message = t("inquiries.errors.messageLong");
  if (date !== "") {
    if (!parseIsoDate(date)) fieldErrors.event_date = t("inquiries.errors.date");
    else if (date < today) fieldErrors.event_date = t("inquiries.errors.datePassed");
  }
  const count = guests === "" ? null : /^\d{1,6}$/.test(guests) ? Number(guests) : Number.NaN;
  if (count !== null && !(count >= 1 && count <= GUESTS_MAX)) fieldErrors.guests_count = t("inquiries.errors.guests");
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, values, state: { ok: false, message: t("errors.checkFields"), fieldErrors, values } };
  }

  // Изтритите дата и гости се пращат като null: без ключа сървърът би взел тези от сватбата.
  const input: NewInquiryInput = { category, message, businesses, event_date: date || null, guests_count: count };
  const task = parseFirmId(formText(formData, "task"));
  if (task !== null) input.task = task;
  return { ok: true, wedding, input, values };
}
