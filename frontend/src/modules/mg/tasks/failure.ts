import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра за задача → текст на български. Кодовете и полетата, които значат нещо
// само тук, имат свой текст; останалото минава през общото describeError.

const REFUSALS: Record<string, MessageKey> = {
  not_track_owner: "tasks.refusals.notTrackOwner",
  couple_only: "tasks.refusals.coupleOnly",
  module_row_stays: "tasks.refusals.moduleRowStays",
  track_taken: "tasks.refusals.trackTaken",
  other_track_is_yours: "tasks.refusals.otherTrackIsYours",
};

/** Полето на сървъра -> полето на формата и текстът му. */
const FIELDS: Record<string, [string, MessageKey]> = {
  title: ["title", "tasks.errors.title"],
  due_date: ["due_date", "tasks.errors.due"],
  track: ["list", "tasks.errors.list"],
  is_private: ["list", "tasks.errors.list"],
  category: ["category", "tasks.errors.category"],
  notes: ["notes", "tasks.errors.notes"],
  default_private: ["default_private", "tasks.plan.start.choose"],
  agreed: ["agreed", "tasks.firm.errors.amount"],
  paid: ["paid", "tasks.firm.errors.amount"],
  name: ["name", "tasks.firm.errors.name"],
  city: ["city", "tasks.firm.errors.city"],
  phone: ["phone", "tasks.firm.errors.phone"],
  website: ["website", "tasks.firm.errors.website"],
  note: ["note", "tasks.firm.errors.note"],
};

export function taskFailureState(failure: ApiFailure, values?: Record<string, string>): FormState {
  const state = failureState(failure, "general", values);
  const fieldErrors = { ...state.fieldErrors };
  for (const name of Object.keys(failure.fieldErrors ?? {})) {
    const known = FIELDS[name];
    if (!known) continue;
    delete fieldErrors[name];
    fieldErrors[known[0]] = t(known[1]);
  }
  const refusal = failure.code ? REFUSALS[failure.code] : undefined;
  // 403 без код: помощник без право да променя задачите.
  const forbidden = failure.status === 403 && !failure.code;
  // Избраната фирма не е поле, което човек пише: отказът ѝ е изречението над формата.
  const gone = failure.fieldErrors?.business !== undefined;
  if (gone) delete fieldErrors.business;
  const message = refusal
    ? t(refusal)
    : forbidden
      ? t("tasks.refusals.forbidden")
      : gone
        ? t("tasks.firm.errors.business")
        : state.message;
  return { ...state, message, fieldErrors };
}
