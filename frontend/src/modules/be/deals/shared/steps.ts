import { t, type MessageKey } from "@/i18n";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM, stepHref } from "@/lib/routes";

// Стъпките на картона живеят в адреса — така работят и без JavaScript, а „Назад“ в браузъра
// се връща, както човек очаква: ?promyana=suma-<вноска> | potvardi-<отметка> | otmyana,
// ?iztrivane=<отметка> (връщане на своя отметка) и ?gotovo=… (бележката след запис).

export type DealStep =
  | { kind: "mark"; instalment: number }
  | { kind: "confirm"; mark: number }
  | { kind: "takeBack"; mark: number }
  | { kind: "cancel" };

export const DONE = {
  marked: "otbelyazano",
  confirmed: "potvardeno",
  takenBack: "varnato",
  cancelled: "otmeneno",
} as const;

const DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.marked]: "deals.done.marked",
  [DONE.confirmed]: "deals.done.confirmed",
  [DONE.takenBack]: "deals.done.takenBack",
  [DONE.cancelled]: "deals.done.cancelled",
};

export const markStepHref = (base: string, instalment: number) => stepHref(base, EDIT_STEP_PARAM, `suma-${instalment}`);
export const confirmStepHref = (base: string, mark: number) => stepHref(base, EDIT_STEP_PARAM, `potvardi-${mark}`);
export const takeBackStepHref = (base: string, mark: number) => stepHref(base, DELETE_STEP_PARAM, mark);
export const cancelStepHref = (base: string) => stepHref(base, EDIT_STEP_PARAM, "otmyana");
export const doneHref = (base: string, code: string) => stepHref(base, DONE_PARAM, code);

export type Query = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function readDealStep(query: Query): DealStep | null {
  const edit = first(query[EDIT_STEP_PARAM]);
  if (edit === "otmyana") return { kind: "cancel" };
  const match = /^(suma|potvardi)-([1-9]\d{0,11})$/.exec(edit);
  if (match) {
    const id = Number(match[2]);
    return match[1] === "suma" ? { kind: "mark", instalment: id } : { kind: "confirm", mark: id };
  }
  const remove = first(query[DELETE_STEP_PARAM]);
  return /^[1-9]\d{0,11}$/.test(remove) ? { kind: "takeBack", mark: Number(remove) } : null;
}

/** `own` сменя изреченията, които назовават другата страна (на фирмата: „двойката“). */
export function readDone(query: Query, own: Record<string, MessageKey> = {}): string | null {
  const code = first(query[DONE_PARAM]);
  const texts = { ...DONE_TEXTS, ...own };
  const key = Object.prototype.hasOwnProperty.call(texts, code) ? texts[code] : undefined;
  return key ? t(key) : null;
}
