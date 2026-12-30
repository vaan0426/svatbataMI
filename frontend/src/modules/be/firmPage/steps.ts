import { t, type MessageKey } from "@/i18n";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM } from "@/lib/routes";

// Стъпките и бележките „готово“ живеят в адреса — работят и без JavaScript:
// ?promyana=<номер на услуга или ден>, ?iztrivane=<номер на услуга | chernova>, ?gotovo=…

export type Query = Record<string, string | string[] | undefined>;

export const DONE = {
  created: "vpisana",
  sent: "izpratena",
  draftDeleted: "iztrita",
  packageSaved: "zapazena",
  packageRemoved: "premahnata",
  packageOnRequest: "po-zapitvane",
  noteSaved: "belezhka",
  marked: "otbelyazani",
} as const;

/** Колко дни са отбелязани и колко вече са били заети (след формата за период). */
export const ADDED_PARAM = "broi";
export const ALREADY_PARAM = "veche";
/** Стойността на ?iztrivane= при черновата. */
export const DRAFT_STEP = "chernova";

const DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.created]: "firmPage.steps.done.created",
  [DONE.sent]: "firmPage.steps.done.sent",
  [DONE.draftDeleted]: "firmPage.list.deleted",
  [DONE.packageSaved]: "firmPage.packages.done.saved",
  [DONE.packageRemoved]: "firmPage.packages.done.removed",
  [DONE.packageOnRequest]: "firmPage.packages.done.priceRemoved",
  [DONE.noteSaved]: "firmPage.busy.done.noteSaved",
};

export function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** Бележката от ?gotovo= — само от тези на екрана; непознат код → нищо. */
export function readDone(query: Query, allowed: readonly string[]): string | null {
  const code = first(query[DONE_PARAM]);
  const key = allowed.includes(code) ? DONE_TEXTS[code] : undefined;
  return key ? t(key) : null;
}

/** Бележката след отбелязан период: „Отбелязани дни: 3. Вече заети: 1 …“. */
export function readMarked(query: Query): string | null {
  if (first(query[DONE_PARAM]) !== DONE.marked) return null;
  const count = (name: string) => {
    const raw = first(query[name]);
    return /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
  };
  const already = count(ALREADY_PARAM);
  const added = t("firmPage.busy.done.added", { count: count(ADDED_PARAM) });
  return already > 0 ? `${added} ${t("firmPage.busy.done.already", { count: already })}` : added;
}

export function editStep(query: Query): string {
  return first(query[EDIT_STEP_PARAM]);
}

export function removeStep(query: Query): string {
  return first(query[DELETE_STEP_PARAM]);
}
