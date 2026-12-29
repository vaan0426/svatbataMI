import { t, type MessageKey } from "@/i18n";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM, peoplePath, stepHref } from "@/lib/routes";

// Промяната и триенето на един човек са отделни стъпки на същия адрес (?promyana=…,
// ?iztrivane=…): работят и без JavaScript. В адреса стои само номерът — никога име.

export type Step = { type: "edit" | "remove"; person: number };

export type Query = Record<string, string | string[] | undefined>;

/** Кодовете на бележката „готово“ в адреса. */
export const DONE = { added: "dobaveni", saved: "zapisan", removed: "iztrit" } as const;

const DONE_TEXTS = new Map<string, MessageKey>(
  (Object.keys(DONE) as (keyof typeof DONE)[]).map((name) => [DONE[name], `people.done.${name}`]),
);

export const editPersonHref = (person: number) => stepHref(peoplePath, EDIT_STEP_PARAM, person);
export const removePersonHref = (person: number) => stepHref(peoplePath, DELETE_STEP_PARAM, person);
export const doneHref = (code: (typeof DONE)[keyof typeof DONE]) => stepHref(peoplePath, DONE_PARAM, code);

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** Стъпката от адреса; непозната или сгрешена → null (показва се самият списък). */
export function readStep(query: Query): Step | null {
  for (const [param, type] of [
    [DELETE_STEP_PARAM, "remove"],
    [EDIT_STEP_PARAM, "edit"],
  ] as const) {
    const value = first(query[param]);
    if (/^[1-9]\d{0,8}$/.test(value)) return { type, person: Number(value) };
  }
  return null;
}

/** Бележката след готово действие; null — няма или кодът е непознат. */
export function readDone(query: Query): string | null {
  const key = DONE_TEXTS.get(first(query[DONE_PARAM]));
  return key ? t(key) : null;
}
