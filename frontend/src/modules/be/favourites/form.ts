import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import type { ApiFailure } from "@/lib/api/core";
import type { FavouriteChange } from "@/lib/api/favourites";
import { formRaw, formText, type FormState } from "@/lib/forms";
import {
  CHOICE_PARAM,
  DELETE_STEP_PARAM,
  DONE_PARAM,
  favouritesPath,
  INQUIRY_TASK_PARAM,
  parseFirmId,
  stepHref,
  TASKS_TURN_PARAM,
} from "@/lib/routes";

import { formatChoice, parseChoice } from "../inquiries/choice";
import { withCarried, type Carried } from "../inquiries/searchHrefs";

// Четене на формите на „Любими“, отказите на сървъра и бележката „готово“ в адреса.

export const NOTE_MAX = 500;

/** Кой вижда реда — стойностите на радио бутоните. */
export const WHO_BOTH = "both";
export const WHO_MINE = "mine";

/** Кодовете на ?gotovo= и редът, за който е „Запазено“. */
export const DONE = { removed: "mahnata", saved: "zapisana", missing: "lipsva" } as const;
export const DONE_ROW_PARAM = "red";

/** Номер от скрито поле на формата; нещо друго → null. */
export function formId(formData: FormData, name: string): number | null {
  const raw = formText(formData, name);
  return /^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null;
}

/** Избраните за запитване от формата — без фирмата `without`, ако е дадена. "" — няма. */
export function keptChoice(formData: FormData, without: number | null): string {
  const choice = parseChoice(formText(formData, CHOICE_PARAM));
  return formatChoice({ kind: choice.kind, ids: choice.ids.filter((id) => id !== without) });
}

/**
 * Какво носи адресът и трябва да остане след действието: изборът (без фирмата `without`) и
 * задачата. Изпусната задача би направила скрито запитване видимо за другия от двойката.
 */
export function keptCarried(formData: FormData, without: number | null = null): Carried {
  return { choice: keptChoice(formData, without), task: parseFirmId(formText(formData, INQUIRY_TASK_PARAM)) };
}

/** Стъпката с потвърждение за един ред, с избора и задачата. */
export function removeStepHref(row: number, carried: Carried): string {
  return withCarried(stepHref(favouritesPath, DELETE_STEP_PARAM, row), carried);
}

/** Обратно към списъка с бележка. `turn` прави адреса нов, за да се види и второто еднакво действие. */
export function doneHref(
  code: string,
  turn: string,
  { row, choice, task }: { row?: number } & Partial<Carried> = {},
): string {
  const params = new URLSearchParams({ [DONE_PARAM]: code });
  if (row) params.set(DONE_ROW_PARAM, String(row));
  if (choice) params.set(CHOICE_PARAM, choice);
  if (task) params.set(INQUIRY_TASK_PARAM, String(task));
  params.set(TASKS_TURN_PARAM, turn);
  return `${favouritesPath}?${params.toString()}`;
}

export type ChangeForm =
  | { ok: true; wedding: number; favourite: number; change: FavouriteChange; values: Record<string, string> }
  | { ok: false; state: FormState };

/** Формата „Бележка“: бележката и, когато може, „само аз / двамата“. */
export function parseChangeForm(formData: FormData): ChangeForm {
  // Браузърът праща нов ред като два знака — тук и на сървъра той е един.
  const note = formRaw(formData, "note").replace(/\r\n/g, "\n").trim();
  const who = formText(formData, "who");
  const values: Record<string, string> = who ? { note, who } : { note };
  const wedding = formId(formData, "wedding");
  const favourite = formId(formData, "favourite");
  if (wedding === null || favourite === null || (who !== "" && who !== WHO_BOTH && who !== WHO_MINE)) {
    return { ok: false, state: { ok: false, message: t("errors.generic"), values } };
  }
  if (note.length > NOTE_MAX) {
    return { ok: false, state: { ok: false, message: t("errors.checkFields"), fieldErrors: { note: t("favourites.errors.note") }, values } };
  }
  const change: FavouriteChange = who ? { note, is_private: who === WHO_MINE } : { note };
  return { ok: true, wedding, favourite, change, values };
}

/** Отказ при добавяне или промяна → едно изречение на български. */
export function favouriteFailure(failure: ApiFailure, values?: Record<string, string>): FormState {
  const fields = failure.status === 400 ? (failure.fieldErrors ?? {}) : {};
  if (fields.business) return { ok: false, message: t("favourites.errors.firm"), values };
  if (fields.task) return { ok: false, message: t("favourites.errors.task"), values };
  if (fields.note) {
    return { ok: false, message: t("errors.checkFields"), fieldErrors: { note: t("favourites.errors.note") }, values };
  }
  return { ok: false, message: errorMessage(failure), values };
}
