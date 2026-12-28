import "server-only";

import { cookies, headers } from "next/headers";

import { routes } from "@/lib/routes";
import { isSecureRequest } from "@/lib/session/cookies";

import { looksLikeEmail } from "./authForms";

// Имейлът след регистрация — за страницата „Проверете пощата“ и бутона „Изпратете писмото пак“.
// Пази се в кратка бисквитка само за сървъра (HttpOnly), а не в адреса: така не остава
// в историята на браузъра и в дневниците. Важи само за пътя на тази страница.

export const PENDING_EMAIL_COOKIE = "sm_pe";
/** 30 минути — колкото човекът да отвори пощата си. */
export const PENDING_EMAIL_MAX_AGE = 30 * 60;

export function pendingEmailCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: routes.checkEmail,
    secure,
    maxAge: PENDING_EMAIL_MAX_AGE,
  } as const;
}

/** Слага имейла (само от Server Action). */
export async function rememberPendingEmail(email: string): Promise<void> {
  if (!looksLikeEmail(email)) return;
  const store = await cookies();
  store.set(PENDING_EMAIL_COOKIE, email, pendingEmailCookieOptions(isSecureRequest(await headers())));
}

/** Чете имейла; липсва или не прилича на имейл → null. */
export async function readPendingEmail(): Promise<string | null> {
  const value = (await cookies()).get(PENDING_EMAIL_COOKIE)?.value;
  return looksLikeEmail(value) ? value : null;
}
