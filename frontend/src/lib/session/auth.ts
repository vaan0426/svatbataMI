import "server-only";

import { cookies, headers } from "next/headers";

import { getMe, logoutEverywhere, obtainDemoTokens, obtainDemoVenueTokens, obtainTokens } from "@/lib/api";
import type { ApiResult } from "@/lib/api/core";
import type { TokenPair } from "@/lib/api/types";

import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  accessCookieOptions,
  clearedCookieOptions,
  isSecureRequest,
  refreshCookieOptions,
} from "./cookies";
import { toSession, type Session } from "./session";

// Вход и изход: слагат и махат бисквитките sm_at и sm_rt.
// Викат се САМО от Server Action или Route Handler — само там може да се пишат бисквитки.

async function secure(): Promise<boolean> {
  return isSecureRequest(await headers());
}

export async function setSessionCookies(tokens: TokenPair): Promise<void> {
  const store = await cookies();
  const isSecure = await secure();
  store.set(ACCESS_COOKIE, tokens.access, accessCookieOptions(isSecure));
  store.set(REFRESH_COOKIE, tokens.refresh, refreshCookieOptions(isSecure));
}

export async function clearSessionCookies(): Promise<void> {
  const store = await cookies();
  const isSecure = await secure();
  store.set(ACCESS_COOKIE, "", clearedCookieOptions(isSecure));
  store.set(REFRESH_COOKIE, "", clearedCookieOptions(isSecure));
}

/** След ключовете: слага бисквитките и взема профила. data е null, ако профилът не дойде. */
async function startSession(tokens: ApiResult<TokenPair>): Promise<ApiResult<Session | null>> {
  if (!tokens.ok) return tokens;
  await setSessionCookies(tokens.data);
  const me = await getMe(tokens.data.access);
  return { ok: true, data: me.ok ? toSession(me.data) : null };
}

/** Вход с имейл и парола. При неуспех — отказът на сървъра (виж describeError от "@/i18n/errors"). */
export async function signIn(credentials: { email: string; password: string }): Promise<ApiResult<Session | null>> {
  return startSession(await obtainTokens(credentials));
}

/** Кой пробен профил: на двойка или на ресторант. */
export type DemoProfile = "couple" | "venue";

/** Вход с пробен профил (когато сървърът го предлага). */
export async function signInDemo(profile: DemoProfile = "couple"): Promise<ApiResult<Session | null>> {
  return startSession(await (profile === "venue" ? obtainDemoVenueTokens() : obtainDemoTokens()));
}

/**
 * Изход: маха бисквитките. С everywhere: true първо казва на сървъра да спре
 * всички входове на човека (на всички устройства).
 */
export async function signOut(options: { everywhere?: boolean } = {}): Promise<ApiResult<null>> {
  let result: ApiResult<null> = { ok: true, data: null };
  if (options.everywhere) {
    const store = await cookies();
    const token = store.get(ACCESS_COOKIE)?.value;
    result = token ? await logoutEverywhere(token) : { ok: false, status: 401 };
  }
  await clearSessionCookies();
  return result;
}
