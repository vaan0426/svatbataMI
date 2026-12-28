import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра при създаване или промяна на сватба → текст на български.
// Трите отказа с код (непотвърден имейл, вече има сватба, профилът не е личен)
// получават свое обяснение; останалото минава през общото describeError.

const REFUSALS: Record<string, MessageKey> = {
  email_not_verified: "wedding.refusals.emailNotVerified",
  active_wedding_exists: "wedding.refusals.activeWeddingExists",
  personal_account_required: "wedding.refusals.personalAccountRequired",
  needs_staff: "wedding.refusals.needsStaff",
};

export function weddingFailureState(failure: ApiFailure, values?: Record<string, string>): FormState {
  const state = failureState(failure, "wedding", values);
  const refusal = failure.code ? REFUSALS[failure.code] : undefined;
  if (refusal) return { ...state, message: t(refusal) };
  // 403 без код: помощник без право да променя сватбата.
  if (failure.status === 403 && !failure.code) return { ...state, message: t("wedding.refusals.forbidden") };
  return state;
}
