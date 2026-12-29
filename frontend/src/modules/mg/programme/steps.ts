import { t, type MessageKey } from "@/i18n";
import type { ProgrammeKind } from "@/lib/api/programme";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM, programmeHref, stepHref } from "@/lib/routes";

import { asKind } from "./view";

// Добавянето, промяната и триенето са отделни стъпки на същия адрес (?promyana=…, ?iztrivane=…):
// работят и без JavaScript, а „Назад“ в браузъра се връща, както човек очаква.

export type Step =
  | { type: "addPart"; kind: ProgrammeKind | null }
  | { type: "addBlock"; part: number }
  | { type: "editPart"; part: number }
  | { type: "editBlock"; block: number }
  | { type: "removePart"; part: number }
  | { type: "removeBlock"; block: number };

export type Query = Record<string, string | string[] | undefined>;

const ADD_PART = "nova-chast";
const ADD_BLOCK = "nov-red";
const PART = "chast";
const BLOCK = "red";

/** Кодовете на бележката „готово“ в адреса. */
export const DONE = {
  partAdded: "chast-dobavena",
  partSaved: "chast-zapisana",
  partDeleted: "chast-iztrita",
  blockAdded: "red-dobaven",
  blockSaved: "red-zapisan",
  blockDeleted: "red-iztrit",
} as const;

const DONE_TEXTS = new Map<string, MessageKey>(
  (Object.keys(DONE) as (keyof typeof DONE)[]).map((name) => [DONE[name], `programme.done.${name}`]),
);

export const addPartHref = (kind?: ProgrammeKind) =>
  stepHref(programmeHref, EDIT_STEP_PARAM, kind ? `${ADD_PART}-${kind}` : ADD_PART);
export const addBlockHref = (part: number) => stepHref(programmeHref, EDIT_STEP_PARAM, `${ADD_BLOCK}-${part}`);
export const editPartHref = (part: number) => stepHref(programmeHref, EDIT_STEP_PARAM, `${PART}-${part}`);
export const editBlockHref = (block: number) => stepHref(programmeHref, EDIT_STEP_PARAM, `${BLOCK}-${block}`);
export const removePartHref = (part: number) => stepHref(programmeHref, DELETE_STEP_PARAM, `${PART}-${part}`);
export const removeBlockHref = (block: number) => stepHref(programmeHref, DELETE_STEP_PARAM, `${BLOCK}-${block}`);
export const doneHref = (code: (typeof DONE)[keyof typeof DONE]) => stepHref(programmeHref, DONE_PARAM, code);

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

const NUMBERED = new RegExp(`^(${ADD_BLOCK}|${PART}|${BLOCK})-([1-9]\\d{0,8})$`);

/** Стъпката от адреса; непозната или сгрешена → null (показва се самата програма). */
export function readStep(query: Query): Step | null {
  const remove = first(query[DELETE_STEP_PARAM]);
  if (remove) {
    const [, name, id] = NUMBERED.exec(remove) ?? [];
    if (name === PART) return { type: "removePart", part: Number(id) };
    if (name === BLOCK) return { type: "removeBlock", block: Number(id) };
    return null;
  }
  const edit = first(query[EDIT_STEP_PARAM]);
  if (edit === ADD_PART) return { type: "addPart", kind: null };
  if (edit.startsWith(`${ADD_PART}-`)) return { type: "addPart", kind: asKind(edit.slice(ADD_PART.length + 1)) };
  const [, name, id] = NUMBERED.exec(edit) ?? [];
  if (name === ADD_BLOCK) return { type: "addBlock", part: Number(id) };
  if (name === PART) return { type: "editPart", part: Number(id) };
  if (name === BLOCK) return { type: "editBlock", block: Number(id) };
  return null;
}

/** Бележката след готово действие; null — няма или кодът е непознат. */
export function readDone(query: Query): string | null {
  const key = DONE_TEXTS.get(first(query[DONE_PARAM]));
  return key ? t(key) : null;
}
