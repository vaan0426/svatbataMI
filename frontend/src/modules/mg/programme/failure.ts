import { t, type MessageKey } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import type { FormState } from "@/lib/forms";

import type { BlockField, PartField } from "./form";

// Отказ на сървъра за програмата → текст на български. Трите отказа с код и имената на полетата
// на сървъра получават свое обяснение; останалото минава през общото errorMessage. Не се ползва
// describeError за полетата: там „title“ и „date“ са за самата сватба.

const REFUSALS: Record<string, MessageKey> = {
  couple_only: "programme.refusals.coupleOnly",
  surprise: "programme.refusals.surprise",
  fixed_time: "programme.refusals.fixedTime",
};

/** Поле на сървъра → поле на формата и текстът му. */
type FieldMap<Field extends string> = Record<string, readonly [Field, MessageKey]>;

export const PART_FIELDS: FieldMap<PartField> = {
  kind: ["kind", "programme.fields.kind"],
  event_date: ["date", "programme.fields.date"],
  event_time: ["time", "programme.fields.time"],
  place_name: ["place_name", "programme.fields.placeTooLong"],
  address: ["address", "programme.fields.addressTooLong"],
};

export const BLOCK_FIELDS: FieldMap<BlockField> = {
  title: ["title", "programme.fields.titleRequired"],
  planned_start: ["from", "programme.fields.time"],
  duration_min: ["to", "programme.fields.endBeforeStart"],
  place_note: ["place_note", "programme.fields.noteTooLong"],
  lead_name: ["lead_name", "programme.fields.leadTooLong"],
  hidden_from: ["hide", "programme.fields.hidden"],
  event: ["event", "programme.fields.part"],
};

function refusalText(failure: ApiFailure): string {
  const refusal = failure.code ? REFUSALS[failure.code] : undefined;
  if (refusal) return t(refusal);
  if (failure.status === 404) return t("programme.refusals.gone");
  return errorMessage(failure);
}

/** Отказ на записа на частта или на реда (и на триенето — тогава без полета). */
export function saveFailure(
  failure: ApiFailure,
  map: FieldMap<string> = {},
  values?: Record<string, string>,
): FormState {
  const fieldErrors: Record<string, string> = {};
  for (const name of Object.keys(failure.fieldErrors ?? {})) {
    const known = Object.prototype.hasOwnProperty.call(map, name) ? map[name] : undefined;
    if (known) fieldErrors[known[0]] = t(known[1]);
  }
  // Грешка само по поле, което формата няма — общият текст вместо „проверете отбелязаните“.
  const unmarked = failure.status === 400 && !failure.code && Object.keys(fieldErrors).length === 0;
  const message = unmarked ? t("errors.generic") : refusalText(failure);
  return { ok: false, message, fieldErrors, values };
}

/** Отказ на местенето: 400 по „after“ или „before“ значи, че там няма място в деня. */
export function moveFailure(failure: ApiFailure): FormState {
  const fields = failure.fieldErrors ?? {};
  if (failure.status === 400 && ("after" in fields || "before" in fields)) {
    return { ok: false, message: t("programme.move.noRoom") };
  }
  if (failure.status === 400 && !failure.code) return { ok: false, message: t("errors.generic") };
  return { ok: false, message: refusalText(failure) };
}
