import { t } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, formText, type FormState } from "@/lib/forms";
import { DONE_PARAM, inquiryOffersHref, OFFER_PARAM, parseFirmId, REFUSAL_PARAM, stepHref } from "@/lib/routes";

import { OFFER_ACCEPTED, OFFER_DECLINED } from "./steps";

// Приемане и отказ на оферта: полетата на формата, отказите на сървъра и накъде след тях.

export type Decision = "accept" | "decline";

/** Отказите, след които офертата вече изглежда другояче (inquiries и deals services.py). */
export const REFUSAL_CODES = [
  "offer_not_open",
  "offer_expired",
  "offer_incomplete",
  "firm_not_available",
  "deal_cancelled",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

/** Само познат код — от адреса на страницата не се показва нищо друго. */
export function refusalCode(value: unknown): RefusalCode | null {
  return REFUSAL_CODES.find((code) => code === value) ?? null;
}

export function parseDecisionForm(
  formData: FormData,
): { wedding: number; inquiry: number; offer: number; firm: number | null } | null {
  const [wedding, inquiry, offer, firm] = ["wedding", "inquiry", "offer", "firm"].map((name) =>
    parseFirmId(formText(formData, name)),
  );
  return wedding && inquiry && offer ? { wedding, inquiry, offer, firm: firm ?? null } : null;
}

/** Отказ, след който човекът остава на стъпката и може да опита пак. */
export function decisionFailureState(failure: ApiFailure): FormState {
  const state = failureState(failure, "general");
  // 403 без код: помощник без право; 404: запитването или офертата вече ги няма за този човек.
  if (failure.status === 403 && !failure.code) return { ...state, message: t("inquiries.compare.refusals.rights") };
  if (failure.status === 404) return { ...state, message: t("inquiries.compare.refusals.gone") };
  if (failure.status === 400) return { ...state, message: t("inquiries.compare.refusals.notDone") };
  return state;
}

export function decisionDoneHref(inquiry: number, offer: number, decision: Decision): string {
  const done = decision === "accept" ? OFFER_ACCEPTED : OFFER_DECLINED;
  return `${stepHref(inquiryOffersHref(inquiry), DONE_PARAM, done)}&${OFFER_PARAM}=${offer}`;
}

export function decisionRefusedHref(inquiry: number, code: RefusalCode): string {
  return stepHref(inquiryOffersHref(inquiry), REFUSAL_PARAM, code);
}
