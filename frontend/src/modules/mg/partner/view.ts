import { t, type MessageKey } from "@/i18n";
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

export function readDone(query: Query): string | null {
  const key = DONE_TEXTS.get(first(query[DONE_PARAM]));
  return key ? t(key) : null;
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
