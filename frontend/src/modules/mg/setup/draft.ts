import "server-only";

import { cookies, headers } from "next/headers";

import { isSecureRequest } from "@/lib/session/cookies";

import {
  EMPTY_ANSWERS,
  isBudget,
  isCitySlug,
  isDay,
  isEmptyAnswers,
  isGuests,
  isMonth,
  isName,
  isSeason,
  LIMITS,
  type SetupAnswers,
  type SetupWhen,
} from "./answers";

// Отговорите на посетителя без профил — единственото място, което чете, проверява, пише и
// изтрива бисквитката им. Пазят се на устройството на човека, не при нас: HttpOnly, SameSite=Lax,
// Path=/, Secure при https, 30 дни. Вътре са само отговорите — никога номер на фирма или задача,
// имейл или телефон. Бисквитката е бележка на самия посетител и нищо не доказва: при всяко четене
// се проверява цялата и нередната се брои за празна, без грешка на екрана.
// Пише се само от Server Action и само за човек без вход (actions.ts).

export const SETUP_COOKIE = "sm_su";
export const SETUP_MAX_AGE = 30 * 24 * 60 * 60;
/** Най-дългата бисквитка (след кодирането за адрес), която пишем и четем. */
export const SETUP_COOKIE_MAX = 3500;
const VERSION = 1;
/** Часовникът на сървъра може да е малко напред спрямо друг сървър на сайта. */
const CLOCK_SLACK = 24 * 60 * 60;

const KEYS = new Set(["v", "at", "city", "budgetFrom", "budgetTo", "guestsFrom", "guestsTo", "when", "bride", "groom"]);

export function setupCookieOptions(secure: boolean, maxAge: number = SETUP_MAX_AGE) {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge } as const;
}

/** Бисквитката като текст: само попълнените отговори, версията и кога е записана. */
export function encodeDraft(answers: SetupAnswers, now: number = Date.now()): string {
  const filled = Object.fromEntries(
    Object.entries(answers).filter(([key, value]) => value !== null && !(key === "when" && answers.when.kind === "unknown")),
  );
  return JSON.stringify({ v: VERSION, at: Math.floor(now / 1000), ...filled });
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const sorted = (values: readonly string[]) => values.every((value, index) => index === 0 || (values[index - 1] as string) < value);

function decodeWhen(value: unknown): SetupWhen | null {
  if (value === undefined) return { kind: "unknown" };
  const when = record(value);
  if (!when) return null;
  if (when.kind === "date") return isDay(when.date) ? { kind: "date", date: when.date } : null;
  if (when.kind === "month") return isMonth(when.month) ? { kind: "month", month: when.month } : null;
  if (when.kind === "period") {
    const { from, to } = when;
    return isDay(from) && isDay(to) && from <= to ? { kind: "period", from, to } : null;
  }
  if (when.kind === "dates") {
    const { dates } = when;
    if (!Array.isArray(dates) || dates.length < 2 || dates.length > LIMITS.dates) return null;
    return dates.every(isDay) && sorted(dates) ? { kind: "dates", dates } : null;
  }
  if (when.kind === "seasons") {
    const { seasons, year } = when;
    if (!Array.isArray(seasons) || seasons.length === 0 || !seasons.every(isSeason)) return null;
    if (new Set(seasons).size !== seasons.length) return null;
    if (year === null) return { kind: "seasons", seasons, year };
    return typeof year === "number" && Number.isInteger(year) && year >= 2000 && year <= 2100
      ? { kind: "seasons", seasons, year }
      : null;
  }
  return null;
}

/** Отговорите от текста на бисквитката; липсваща, дълга, изтекла, развалена или пипната → null. */
export function decodeDraft(raw: string | undefined, now: number = Date.now()): SetupAnswers | null {
  if (!raw || raw.length > SETUP_COOKIE_MAX) return null;
  let data: Record<string, unknown> | null;
  try {
    data = record(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!data || data.v !== VERSION || Object.keys(data).some((key) => !KEYS.has(key))) return null;
  const at = data.at;
  const seconds = Math.floor(now / 1000);
  if (typeof at !== "number" || !Number.isInteger(at) || at > seconds + CLOCK_SLACK || seconds - at > SETUP_MAX_AGE) return null;

  const read = <T,>(key: string, ok: (value: unknown) => value is T): T | null | undefined => {
    const value = data[key];
    if (value === undefined) return null;
    return ok(value) ? value : undefined;
  };
  const city = read("city", isCitySlug);
  const budgetFrom = read("budgetFrom", isBudget);
  const budgetTo = read("budgetTo", isBudget);
  const guestsFrom = read("guestsFrom", isGuests);
  const guestsTo = read("guestsTo", isGuests);
  const when = decodeWhen(data.when);
  const bride = read("bride", isName);
  const groom = read("groom", isName);
  if (
    city === undefined ||
    budgetFrom === undefined ||
    budgetTo === undefined ||
    guestsFrom === undefined ||
    guestsTo === undefined ||
    when === null ||
    bride === undefined ||
    groom === undefined
  ) {
    return null;
  }
  if ((budgetFrom ?? 0) > (budgetTo ?? Infinity) || (guestsFrom ?? 0) > (guestsTo ?? Infinity)) return null;
  const answers = { ...EMPTY_ANSWERS, city, budgetFrom, budgetTo, guestsFrom, guestsTo, when, bride, groom };
  return isEmptyAnswers(answers) ? null : answers;
}

/** Отговорите от това устройство; null — няма такива. */
export async function readSetupDraft(): Promise<SetupAnswers | null> {
  return decodeDraft((await cookies()).get(SETUP_COOKIE)?.value);
}

/**
 * Записва отговорите (само от Server Action); празните отговори изтриват бисквитката.
 * false — не се побират и нищо не е записано.
 */
export async function writeSetupDraft(answers: SetupAnswers): Promise<boolean> {
  if (isEmptyAnswers(answers)) {
    await clearSetupDraft();
    return true;
  }
  const value = encodeDraft(answers);
  if (encodeURIComponent(value).length > SETUP_COOKIE_MAX) return false;
  const store = await cookies();
  store.set(SETUP_COOKIE, value, setupCookieOptions(isSecureRequest(await headers())));
  return true;
}

/** Изтрива отговорите от устройството (само от Server Action). */
export async function clearSetupDraft(): Promise<void> {
  const store = await cookies();
  store.set(SETUP_COOKIE, "", setupCookieOptions(isSecureRequest(await headers()), 0));
}
