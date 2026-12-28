import { t } from "@/i18n";
import type { CoupleOfTheDay } from "@/lib/api/types";

import { safeHttpUrl } from "../firm/helpers";

// Помощници за двойките на деня — без връзка със сървъра, за да се проверяват с проби.

/** „Мария и Георги“ */
export function coupleNames(couple: Pick<CoupleOfTheDay, "first_name" | "second_name">): string {
  return t("home.couples.names", { first: couple.first_name, second: couple.second_name });
}

/** Адрес от сървъра: път в нашия сайт ("/…") или http(s); всичко друго → null. */
export function safeAddress(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  return /^\/(?![/\\])/.test(raw) ? raw : safeHttpUrl(raw);
}

/**
 * Коя двойка е първа: всяка минута — следващата, а останалите са след нея в същия ред.
 * Така през деня всяка е първа еднакво дълго. Смята се само на сървъра и редът отива готов
 * в браузъра, затова двете места показват едно и също.
 */
export function fairOrder<T>(couples: readonly T[], now: Date = new Date()): T[] {
  if (couples.length < 2) return [...couples];
  const first = Math.floor(now.getTime() / 60_000) % couples.length;
  return [...couples.slice(first), ...couples.slice(0, first)];
}
