import { t, type MessageKey } from "@/i18n";
import { DELETE_STEP_PARAM, DONE_PARAM, EDIT_STEP_PARAM } from "@/lib/routes";

// Стъпките на екраните на ресторанта живеят в адреса (?promyana=…, ?iztrivane=…, ?gotovo=…):
// така работят и без JavaScript, а „Назад“ в браузъра се връща, както човек очаква.

/** Кодовете на бележката „готово“ в адреса. */
export const DONE = {
  saved: "zapisano",
  hallDeleted: "iztrita-zala",
  layoutDeleted: "iztrita-podredba",
  tableDeleted: "iztrita-masa",
} as const;

const DONE_TEXTS: Record<string, MessageKey> = {
  [DONE.saved]: "res.done.saved",
  [DONE.hallDeleted]: "res.done.hallDeleted",
  [DONE.layoutDeleted]: "res.done.layoutDeleted",
  [DONE.tableDeleted]: "res.done.tableDeleted",
};

/** Кое се променя или трие: залата, подредбата (по име на стъпката) или маса (по номер). */
export const HALL_STEP = "zala";
export const LAYOUT_STEP = "podredba";

export type Query = Record<string, string | string[] | undefined>;

export interface Steps {
  /** Какво се променя; null — нищо. */
  edit: string | null;
  /** Какво чака потвърждение за триене; null — нищо. */
  remove: string | null;
  /** Бележката след готово действие; null — няма или кодът е непознат. */
  done: string | null;
}

function first(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw ? raw : null;
}

export function readSteps(query: Query): Steps {
  const code = first(query[DONE_PARAM]);
  const key = code && Object.prototype.hasOwnProperty.call(DONE_TEXTS, code) ? DONE_TEXTS[code] : undefined;
  return {
    edit: first(query[EDIT_STEP_PARAM]),
    remove: first(query[DELETE_STEP_PARAM]),
    done: key ? t(key) : null,
  };
}
