import { t, type MessageKey } from "@/i18n";
import { BUDGET_TURN_PARAM, DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM } from "@/lib/routes";

// Какво показва екранът „Разходи“: самият екран, стъпка за един ред или бележка — всичко идва
// от адреса. Адресът на бележката не носи име на разход: то може да е изненада.

export type Query = Record<string, string | string[] | undefined>;

/** Кодовете на бележката „готово“ в адреса. */
export const DONE = {
  added: "vpisan",
  saved: "zapisan",
  deleted: "iztrit",
  missing: "lipsva",
} as const;

const DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.added]: "budget.done.added",
  [DONE.saved]: "budget.done.saved",
  [DONE.deleted]: "budget.done.deleted",
  [DONE.missing]: "budget.done.missing",
};

export interface Step {
  /** Кой ред се променя; null — никой. */
  edit: number | null;
  /** Кой ред чака потвърждение за триене; null — никой. */
  remove: number | null;
  /** Бележката след готово действие; null — няма или кодът е непознат. */
  note: string | null;
  /** Бележката е за разход, който вече го няма. */
  missing: boolean;
  /** Кое действие я е показало; няма — бележката не идва от действие. */
  turn: string | undefined;
}

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

const lineId = (raw: string): number | null => (/^\d{1,12}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null);

export function readStep(query: Query): Step {
  const code = first(query[DONE_PARAM]);
  const key = Object.prototype.hasOwnProperty.call(DONE_TEXTS, code) ? DONE_TEXTS[code] : undefined;
  const turn = first(query[BUDGET_TURN_PARAM]);
  return {
    edit: lineId(first(query[EDIT_STEP_PARAM])),
    remove: lineId(first(query[DELETE_STEP_PARAM])),
    note: key ? t(key) : null,
    missing: code === DONE.missing,
    turn: key && /^[0-9a-z]{1,16}$/.test(turn) ? turn : undefined,
  };
}
