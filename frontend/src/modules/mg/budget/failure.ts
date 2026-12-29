import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра за разход → текст на български. Кодовете и полетата, които значат нещо
// само тук, имат свой текст; останалото минава през общото describeError.

const REFUSALS: Record<string, MessageKey> = {
  no_personal_list: "budget.refusals.noPersonalList",
  venue_not_a_row: "budget.refusals.venue",
};

const FIELDS: Record<string, MessageKey> = {
  title: "budget.errors.title",
  category: "budget.errors.category",
  planned: "budget.errors.amount",
  agreed: "budget.errors.amount",
  paid: "budget.errors.amount",
  due_date: "budget.errors.due",
  is_private: "budget.errors.private",
};

export function budgetFailureState(failure: ApiFailure, values?: Record<string, string>): FormState {
  const state = failureState(failure, "general", values);
  const fieldErrors = { ...state.fieldErrors };
  for (const name of Object.keys(failure.fieldErrors ?? {})) {
    const known = FIELDS[name];
    if (known) fieldErrors[name] = t(known);
  }
  const refusal = failure.code ? REFUSALS[failure.code] : undefined;
  // 403 без код: помощник без право да променя разходите.
  const forbidden = failure.status === 403 && !failure.code;
  const message = refusal ? t(refusal) : forbidden ? t("budget.refusals.forbidden") : state.message;
  return { ...state, message, fieldErrors };
}
