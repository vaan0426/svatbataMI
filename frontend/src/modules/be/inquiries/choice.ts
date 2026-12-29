import { parseFirmId } from "@/lib/routes";

// Изборът на няколко фирми: стои в адреса, за да преживее страниците и презареждането.
// В търсенето е „?izbrani=venue.12.15“ (видът и номерата), във формата — „?firmi=12.15“.
// Само проверки, без връзка със сървъра и с браузъра.

/** Повече номера от адреса не се четат — границата на сървъра е много по-ниска. */
export const MAX_READ_FIRMS = 30;

export interface FirmChoice {
  /** Видът на избраните; null — нищо не е избрано. */
  kind: string | null;
  ids: number[];
}

export const EMPTY_CHOICE: FirmChoice = { kind: null, ids: [] };

/** „12.15“ → [12, 15]: без повторения и без всичко, което не е номер на фирма. */
export function parseFirmIds(raw: string | string[] | null | undefined): number[] {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (!text) return [];
  const ids: number[] = [];
  for (const part of text.split(".")) {
    const id = parseFirmId(part);
    if (id !== null && !ids.includes(id)) ids.push(id);
    if (ids.length >= MAX_READ_FIRMS) break;
  }
  return ids;
}

/** „venue.12.15“ → { kind: "venue", ids: [12, 15] }; сгрешено → празен избор. */
export function parseChoice(raw: string | null | undefined): FirmChoice {
  if (!raw) return EMPTY_CHOICE;
  const dot = raw.indexOf(".");
  const kind = raw.slice(0, dot);
  if (dot < 1 || !/^[a-z_]{1,32}$/.test(kind)) return EMPTY_CHOICE;
  const ids = parseFirmIds(raw.slice(dot + 1));
  return ids.length > 0 ? { kind, ids } : EMPTY_CHOICE;
}

/** Обратното на parseChoice; празен избор → "" (параметърът се маха). */
export function formatChoice(choice: FirmChoice): string {
  return choice.kind && choice.ids.length > 0 ? [choice.kind, ...choice.ids].join(".") : "";
}

/** Защо фирмата не може да се добави: друг вид или изборът е пълен; null — може (или вече е вътре). */
export function choiceBlock(choice: FirmChoice, id: number, kind: string, max: number): "kind" | "full" | null {
  if (choice.ids.includes(id)) return null;
  if (choice.kind !== null && choice.kind !== kind) return "kind";
  return choice.ids.length >= max ? "full" : null;
}

/**
 * An inquiry from the page of one firm: together with the firms already chosen when they are of
 * the same kind and fit the limit; otherwise only to this firm. `others`: how many are chosen
 * besides it; `full`: this firm is left out only because the choice has no room for it.
 */
export function withChosen(
  choice: FirmChoice,
  id: number,
  kind: string,
  max: number,
): { ids: number[]; others: number; together: boolean; full: boolean } {
  const others = choice.ids.filter((item) => item !== id).length;
  const block = choiceBlock(choice, id, kind, max);
  const together = others > 0 && choice.kind === kind && block === null;
  if (!together) return { ids: [id], others, together, full: others > 0 && block === "full" };
  return { ids: choice.ids.includes(id) ? choice.ids : [...choice.ids, id], others, together, full: false };
}

/** Изборът след натискане на отметката. Забраненото не променя нищо; последната махната изчиства вида. */
export function toggleChoice(choice: FirmChoice, id: number, kind: string, max: number): FirmChoice {
  if (choice.ids.includes(id)) {
    const ids = choice.ids.filter((item) => item !== id);
    return ids.length > 0 ? { kind: choice.kind, ids } : EMPTY_CHOICE;
  }
  if (choiceBlock(choice, id, kind, max)) return choice;
  return { kind, ids: [...choice.ids, id] };
}
