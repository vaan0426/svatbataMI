import { t } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, formText, type FormState } from "@/lib/forms";
import { parseFirmId } from "@/lib/routes";

import { MESSAGE_MAX } from "./form";

// Репликата до една фирма: полетата на формата и отказите на сървъра с български думи.

export type ParsedMessage =
  | { ok: true; wedding: number; inquiry: number; recipient: number; text: string; values: Record<string, string> }
  | { ok: false; state: FormState; values: Record<string, string> };

export function parseMessageForm(formData: FormData): ParsedMessage {
  // Браузърът праща нов ред като два знака, а полето брои един.
  const text = formText(formData, "text").replace(/\r\n/g, "\n");
  const values = { text };
  const [wedding, inquiry, recipient] = ["wedding", "inquiry", "recipient"].map((name) =>
    parseFirmId(formText(formData, name)),
  );
  if (!wedding || !inquiry || !recipient) {
    return { ok: false, values, state: { ok: false, message: t("errors.generic"), values } };
  }
  const problem =
    text === ""
      ? t("inquiries.talk.errors.message")
      : text.length > MESSAGE_MAX
        ? t("inquiries.talk.errors.tooLong")
        : null;
  if (problem) {
    return {
      ok: false,
      values,
      state: { ok: false, message: t("inquiries.talk.errors.notSent"), fieldErrors: { text: problem }, values },
    };
  }
  return { ok: true, wedding, inquiry, recipient, text, values };
}

export function messageFailureState(failure: ApiFailure, values: Record<string, string>): FormState {
  const state = failureState(failure, "general", values);
  if (failure.status === 400 && failure.fieldErrors?.text) {
    return {
      ...state,
      message: t("inquiries.talk.errors.notSent"),
      fieldErrors: { text: t("inquiries.talk.errors.message") },
    };
  }
  // 403 без код: помощник без право; 404: запитването или фирмата в него вече ги няма за този човек.
  if (failure.status === 403 && !failure.code) return { ...state, message: t("inquiries.talk.errors.rights") };
  if (failure.status === 404) return { ...state, message: t("inquiries.talk.errors.gone") };
  return state;
}
