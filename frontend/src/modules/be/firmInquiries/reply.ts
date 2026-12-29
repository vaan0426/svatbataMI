import { t } from "@/i18n";
import { describeError } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

// Проверката на отговора и превръщането на отказите от сървъра в думи за фирмата.

/** Границата на сървъра (TEXT_MAX_LENGTH в apps/inquiries). */
export const REPLY_MAX = 4000;

export type ParsedReply = { ok: true; text: string } | { ok: false; state: FormState };

/** Празно и твърде дълго не стигат до сървъра. Новият ред от браузъра (\r\n) се брои за един знак. */
export function parseReply(formData: FormData): ParsedReply {
  const raw = formData.get("text");
  const written = typeof raw === "string" ? raw.replace(/\r\n?/g, "\n").replace(/\u0000/g, "") : "";
  const text = written.trim();
  // Както брои сървърът: по знаци, не по половинки (емоджи е един).
  const error = text === "" ? "firmInquiries.reply.required" : [...text].length > REPLY_MAX ? "firmInquiries.reply.tooLong" : null;
  if (!error) return { ok: true, text };
  return {
    ok: false,
    state: { ok: false, message: t("errors.checkFields"), fieldErrors: { text: t(error) }, values: { text: written } },
  };
}

/** Кодовете, които значат „междувременно нещо се е променило“. */
const REFUSALS = {
  firm_not_available: "firmInquiries.refusal.notVisible",
  inquiry_declined: "firmInquiries.refusal.declined",
  offer_accepted: "firmInquiries.refusal.accepted",
} as const;

export function refusalState(failure: ApiFailure, values?: Record<string, string>): FormState {
  const code = failure.code;
  if (code && Object.prototype.hasOwnProperty.call(REFUSALS, code)) {
    return { ok: false, message: t(REFUSALS[code as keyof typeof REFUSALS]), values };
  }
  const texts = describeError(failure);
  return { ok: false, message: texts.message, fieldErrors: texts.fields, values };
}
