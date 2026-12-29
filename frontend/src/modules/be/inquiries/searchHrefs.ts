import { CHOICE_PARAM, INQUIRY_TASK_PARAM, parseFirmId } from "@/lib/routes";

import { formatChoice, parseChoice } from "./choice";

// Какво пътува с посетителя в адреса между търсенето, страницата на фирма и формата: изборът
// на фирми и задачата, от която тръгва запитването. Изпусната по пътя задача би направила
// скрито запитване видимо за другия от двойката.

export interface Carried {
  /** Изборът, както е в адреса ("venue.12.15"); "" — нищо не е избрано. */
  choice: string;
  task: number | null;
}

export function readCarried(params: Pick<URLSearchParams, "get"> | null | undefined): Carried {
  return {
    choice: formatChoice(parseChoice(params?.get(CHOICE_PARAM))),
    task: parseFirmId(params?.get(INQUIRY_TASK_PARAM) ?? ""),
  };
}

/** Добавя ги към адрес. Стойностите са само от букви, цифри, „_“ и точки. */
export function withCarried(href: string, { choice, task }: Carried): string {
  const parts: string[] = [];
  if (choice) parts.push(`${CHOICE_PARAM}=${choice}`);
  if (task !== null) parts.push(`${INQUIRY_TASK_PARAM}=${task}`);
  return parts.length > 0 ? `${href}${href.includes("?") ? "&" : "?"}${parts.join("&")}` : href;
}
