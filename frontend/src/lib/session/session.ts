import "server-only";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { getMe } from "@/lib/api";
import type { ApiFailure } from "@/lib/api/core";
import type { AccountKind, MeBusiness, MeResponse, MeUser, MeWedding, WeddingPlan } from "@/lib/api/types";
import { signInHref } from "@/lib/routes";

import { ACCESS_COOKIE, REFRESH_COOKIE } from "./cookies";
import { firstPageFor } from "./firstPage";
import { PATH_HEADER, PROXY_HEADER } from "./headers";
import { safeNext } from "./safeNext";

// Кой е влязъл — четене за страниците (Server Components) и Server Actions.
// Резултатът се пази за една заявка (React cache), за да не се пита сървърът два пъти.
// Ключът за достъп НЕ е в Session — Session може да се подаде и на Client Component.

export interface Session {
  user: MeUser;
  weddings: MeWedding[];
  businesses: MeBusiness[];
  /** Планът на сватбата: първата, на която човекът е собственик, иначе първата изобщо; null без сватба. */
  plan: WeddingPlan | null;
  /** Видът на профила (user.account_kind). */
  kind: AccountKind;
  /**
   * Общият пробен профил (user.is_demo от сървъра) — само за разглеждане: сървърът
   * отказва всеки запис, затова страниците не показват форми и бутони, които пишат.
   */
  isDemo: boolean;
}

export type SessionState =
  | { status: "signed-out" }
  | { status: "signed-in"; session: Session }
  /** Сървърът не отговори (спи, претоварен е) — не знаем дали човекът е влязъл. */
  | { status: "unavailable"; failure: ApiFailure };

/** Грешката, която requireUser() хвърля, когато сървърът не отговаря; хваща я error.tsx. */
export class SessionUnavailableError extends Error {
  constructor() {
    super("session-unavailable");
    this.name = "SessionUnavailableError";
  }
}

export function toSession(me: MeResponse): Session {
  const own = me.weddings.find((wedding) => wedding.my_role === "owner") ?? me.weddings[0];
  return {
    user: me.user,
    weddings: me.weddings,
    businesses: me.businesses,
    plan: own?.plan ?? null,
    kind: me.user.account_kind,
    isDemo: me.user.is_demo,
  };
}

/** Ключът за достъп от бисквитката sm_at — за функциите от "@/lib/api", които искат token. */
export async function getAccessToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACCESS_COOKIE)?.value || null;
}

/** Има ли ключ за подновяване (sm_rt) — без да казва дали още важи. */
export async function hasRefreshCookie(): Promise<boolean> {
  const store = await cookies();
  return Boolean(store.get(REFRESH_COOKIE)?.value);
}

/** Минала ли е заявката през proxy (там входът вече е подновен, ако е могло). */
async function passedProxy(): Promise<boolean> {
  try {
    return (await headers()).get(PROXY_HEADER) === "1";
  } catch {
    return false;
  }
}

export const getSessionState = cache(async (): Promise<SessionState> => {
  const token = await getAccessToken();
  if (!token) {
    // Ключ за подновяване, който proxy не успя да поднови (сървърът не отговори) —
    // не знаем дали човекът е влязъл; не го пращаме към входа.
    if ((await hasRefreshCookie()) && (await passedProxy())) {
      return { status: "unavailable", failure: { ok: false, status: 0, code: "unreachable" } };
    }
    return { status: "signed-out" };
  }
  const me = await getMe(token);
  if (me.ok) return { status: "signed-in", session: toSession(me.data) };
  if (me.status === 0 || me.status === 429 || me.status >= 500) return { status: "unavailable", failure: me };
  return { status: "signed-out" };
});

/** Влезлият човек или null (и когато сървърът не отговаря). */
export async function getSession(): Promise<Session | null> {
  const state = await getSessionState();
  return state.status === "signed-in" ? state.session : null;
}

/** Пътят на текущата страница (от proxy) — за „next“ и за „Опитайте пак“. */
export async function currentPath(): Promise<string | null> {
  try {
    return safeNext((await headers()).get(PATH_HEADER));
  } catch {
    return null;
  }
}

/**
 * Като requireUser, но когато сървърът не отговаря, връща състоянието "unavailable",
 * вместо да хвърля — за рамката след вход, която тогава показва „Опитайте пак“ в себе си.
 */
export async function requireUserState(
  next?: string | null,
): Promise<Exclude<SessionState, { status: "signed-out" }>> {
  const state = await getSessionState();
  if (state.status !== "signed-out") return state;
  redirect(signInHref(safeNext(next) ?? (await currentPath())));
}

/**
 * Влезлият човек; без вход — пренасочва към /vhod?next=<пътя>.
 * Подайте пътя на страницата (routes.profile), за да се върне човекът точно там.
 * Когато сървърът не отговаря, хвърля SessionUnavailableError (показва се error.tsx).
 */
export async function requireUser(next?: string | null): Promise<Session> {
  const state = await getSessionState();
  if (state.status === "signed-in") return state.session;
  if (state.status === "unavailable") throw new SessionUnavailableError();
  redirect(signInHref(safeNext(next) ?? (await currentPath())));
}

/** За /vhod и /registracia: влязъл човек отива на „next“ или на първата си страница. */
export async function redirectIfSignedIn(next?: string | null): Promise<void> {
  const session = await getSession();
  if (session) redirect(safeNext(next) ?? firstPageFor({ account_kind: session.kind }));
}
