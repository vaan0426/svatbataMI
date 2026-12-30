import { t, type MessageKey } from "@/i18n";
import type { OwnerPartnerState } from "@/lib/api/partner";
import type { MeWedding } from "@/lib/api/types";
import { DELETE_STEP_PARAM, DONE_PARAM, PARTNER_DONE, PARTNER_STEPS, routes, stepHref, type PartnerDone, type PartnerStep } from "@/lib/routes";

// Стъпките и бележките на „Планирайте заедно“ в адреса на „Моята сватба“. Работят без JavaScript.

export type Query = Record<string, string | string[] | undefined>;

export const stepOf = (step: PartnerStep) => `${stepHref(routes.myWedding, DELETE_STEP_PARAM, step)}#${PARTNER_ANCHOR}`;
export const doneHref = (done: PartnerDone) => stepHref(routes.myWedding, DONE_PARAM, done);

/** Котвата на блока в „Моята сватба“. */
export const PARTNER_ANCHOR = "zaedno";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export function readStep(query: Query): PartnerStep | null {
  const value = first(query[DELETE_STEP_PARAM]);
  return Object.values(PARTNER_STEPS).find((step) => step === value) ?? null;
}

const DONE_TEXTS = new Map<string, MessageKey>(
  (Object.keys(PARTNER_DONE) as (keyof typeof PARTNER_DONE)[]).map((name) => [PARTNER_DONE[name], `partner.done.${name}`]),
);

/** Какво е станало с поканата според адреса; дали още е вярно, казва doneNote. */
export function readDone(query: Query): PartnerDone | null {
  const value = first(query[DONE_PARAM]);
  return DONE_TEXTS.has(value) ? (value as PartnerDone) : null;
}

/**
 * Бележката след действие — само ако още е вярна: адресът може да е отворен наново, запазен или
 * написан на ръка. `state` е положението при собственика; null — не е той или не е прочетено.
 */
export function doneNote(
  done: PartnerDone,
  role: "owner" | "partner" | null,
  state: OwnerPartnerState["state"] | null,
): string | null {
  const isTrue = {
    [PARTNER_DONE.joined]: role === "partner",
    [PARTNER_DONE.left]: role !== "partner",
    [PARTNER_DONE.invited]: state === "waiting",
    [PARTNER_DONE.invitedNoLetter]: state === "waiting",
    [PARTNER_DONE.again]: state === "waiting",
    [PARTNER_DONE.withdrawn]: state !== null && state !== "waiting" && state !== "joined",
    [PARTNER_DONE.removed]: state !== null && state !== "joined",
  }[done];
  return isTrue ? t(DONE_TEXTS.get(done) as MessageKey) : null;
}

/**
 * Изречение с име на сватба в кавички; име, което вече носи свои, не се огражда втори път.
 * `key` е текстът с кавичките, `plain` — без тях.
 */
export function withTitle(key: MessageKey, plain: MessageKey, title: string, params: Record<string, string> = {}): string {
  return t(/["„“”«»]/.test(title) ? plain : key, { ...params, title });
}

/** Кой от двамата е в тази сватба; помощникът — null (за него блок няма). */
export function coupleRole(me: MeWedding | null | undefined): "owner" | "partner" | null {
  return me?.my_role === "owner" || me?.my_role === "partner" ? me.my_role : null;
}
