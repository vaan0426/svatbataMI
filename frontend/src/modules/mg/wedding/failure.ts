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

/**
 * „Основни данни“: грешката на сървъра отива при полето, което човекът вижда за избраното
 * „кога“. Грешка за датата при месец е при месеца; при варианти датата я няма като поле и
 * значи, че платената сватба има нужда от един ден.
 */
export function whenFailureState(state: FormState, kind: string | undefined): FormState {
  const errors = { ...state.fieldErrors };
  if (errors.date && kind && kind !== "exact") {
    // При месец сървърът отказва датата само когато месецът е минал.
    if (kind === "month") errors.month = t("wedding.ranges.errors.monthPassed");
    else errors.date_form = t("wedding.ranges.errors.paidNeedsDay");
    delete errors.date;
  }
  if (errors.date_choices && kind === "seasons") errors.date_choices = t("wedding.ranges.errors.seasonsRefused");
  return { ...state, fieldErrors: errors };
}
