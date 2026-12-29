import { t, tn } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import type { InquiryLimits } from "@/lib/api/inquiries";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра при ново запитване → български текст до нещото, което го е причинило.
// Границите идват с код; отказ по „businesses“ без код значи фирма, която не може да получи
// запитване (скрита, чакаща, затворен вид) — сървърът нарочно не казва кое от тези.

const FIELD_TEXTS: Record<string, () => string> = {
  message: () => t("inquiries.errors.message"),
  event_date: () => t("inquiries.errors.date"),
  guests_count: () => t("inquiries.errors.guests"),
  task: () => t("inquiries.refusals.task"),
  businesses: () => t("inquiries.refusals.firm"),
};

const LIMIT_TEXTS: Record<string, (limits: InquiryLimits) => string> = {
  inquiry_too_many_firms: (limits) => tn("inquiries.refusals.tooMany", limits.firms_per_inquiry),
  inquiry_kind_limit: (limits) => tn("inquiries.refusals.kindLimit", limits.firms_per_kind),
  inquiry_day_limit: (limits) => tn("inquiries.refusals.dayLimit", limits.firms_per_day),
};

/** Дали отказът е за самите фирми (а не за някоя граница) — тогава списъкът им се чете наново. */
export function isFirmRefusal(failure: ApiFailure): boolean {
  return failure.status === 400 && !failure.code && Boolean(failure.fieldErrors?.businesses);
}

export function inquiryFailureState(
  failure: ApiFailure,
  values: Record<string, string>,
  limits: InquiryLimits,
): FormState {
  const state = failureState(failure, "general", values);
  const limit = failure.code ? LIMIT_TEXTS[failure.code] : undefined;
  if (limit) {
    return { ...state, message: t("inquiries.refusals.nothingSent"), fieldErrors: { businesses: limit(limits) } };
  }
  const fields = Object.keys(failure.fieldErrors ?? {});
  for (const field of fields) {
    const text = FIELD_TEXTS[field];
    if (text && state.fieldErrors) state.fieldErrors[field] = text();
  }
  // Задачата и фирмите нямат поле за писане — обяснението е до тях и в бележката за фокуса.
  if (failure.status === 400 && fields.includes("task")) return { ...state, message: t("inquiries.refusals.task") };
  if (isFirmRefusal(failure)) return { ...state, message: t("inquiries.refusals.nothingSent") };
  // 403 без код: помощник без право; 404: сватбата вече я няма за този човек.
  if (failure.status === 403 && !failure.code) return { ...state, message: t("inquiries.refusals.rights") };
  if (failure.status === 404) return { ...state, message: t("inquiries.refusals.wedding") };
  return state;
}
