import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра по сделка → текст на български, до полето, за което е. Кодовете са тези
// на deals/services.py; останалото минава през общото describeError.

export type DealWrite = "mark" | "confirm" | "takeBack" | "cancel";

const CODES: Record<string, MessageKey> = {
  over_instalment: "deals.errors.overInstalment",
  deal_cancelled: "deals.errors.cancelled",
  mark_confirmed: "deals.errors.markConfirmed",
  own_mark: "deals.errors.ownMark",
  not_your_mark: "deals.errors.notYourMark",
  couple_only: "deals.errors.coupleOnly",
};

/** Отказът е за това поле — текстът стои до него, а над формата остава общото изречение. */
const CODE_FIELDS: Record<string, string> = { over_instalment: "amount" };

const FIELDS: Record<string, MessageKey> = {
  amount: "deals.errors.amount",
  moved_on: "deals.errors.movedOn",
  note: "deals.errors.note",
  reason: "deals.errors.reason",
};

/** 404 при запис: вноската или отметката вече я няма. */
const GONE: Partial<Record<DealWrite, MessageKey>> = {
  mark: "deals.errors.instalmentGone",
  confirm: "deals.errors.markGone",
  takeBack: "deals.errors.markGone",
};

export function dealFailureState(failure: ApiFailure, write: DealWrite, values?: Record<string, string>): FormState {
  const state = failureState(failure, "general", values);
  const fields: Record<string, string> = {};
  for (const name of Object.keys(state.fieldErrors ?? {})) {
    const key = FIELDS[name];
    fields[name] = key ? t(key) : (state.fieldErrors?.[name] ?? "");
  }
  const code = failure.code ? CODES[failure.code] : undefined;
  if (failure.code && code) {
    const field = CODE_FIELDS[failure.code];
    if (field) return { ...state, message: t("errors.checkFields"), fieldErrors: { ...fields, [field]: t(code) } };
    return { ...state, message: t(code), fieldErrors: fields };
  }
  const gone = failure.status === 404 ? GONE[write] : undefined;
  return { ...state, message: gone ? t(gone) : state.message, fieldErrors: fields };
}
