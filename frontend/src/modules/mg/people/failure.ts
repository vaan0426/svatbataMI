import { t, type MessageKey } from "@/i18n";
import type { ApiFailure } from "@/lib/api/core";
import { failureState, type FormState } from "@/lib/forms";

// Отказ на сървъра за списъка с хора → текст на български. Пълният списък и полетата имат свой
// текст; останалото минава през общото describeError.

/** Поле на сървъра и на формата (имената им са едни и същи) → текстът му. */
const FIELDS: Record<string, MessageKey> = {
  names: "people.fields.namesRequired",
  full_name: "people.fields.nameRequired",
  side: "people.fields.side",
  family: "people.fields.family",
  new_family: "people.fields.newFamilyTooLong",
};

export function peopleFailure(failure: ApiFailure, values?: Record<string, string>): FormState {
  // Числото идва от сървъра заедно с отказа; в кода на сайта го няма.
  if (failure.code === "guest_list_full") {
    const limit = failure.fieldErrors?.limit?.[0];
    const message = limit ? t("people.refusals.full", { limit }) : t("errors.generic");
    return { ok: false, message, values };
  }
  if (failure.status === 404) return { ok: false, message: t("people.gone"), values };
  // 403 без код: човек без право да променя гостите.
  if (failure.status === 403 && !failure.code) {
    return { ok: false, message: t("people.refusals.forbidden"), values };
  }
  const state = failureState(failure, "general", values);
  const fieldErrors: Record<string, string> = {};
  for (const name of Object.keys(failure.fieldErrors ?? {})) {
    const key = Object.prototype.hasOwnProperty.call(FIELDS, name) ? FIELDS[name] : undefined;
    if (key) fieldErrors[name] = t(key);
  }
  // Грешка само по поле, което формата няма — общият текст вместо „проверете отбелязаните“.
  const unmarked = failure.status === 400 && !failure.code && Object.keys(fieldErrors).length === 0;
  return { ...state, message: unmarked ? t("errors.generic") : state.message, fieldErrors };
}
