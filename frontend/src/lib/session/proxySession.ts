// Работата на src/proxy.ts, отделена за пробите. Преди всяка страница:
// - няма sm_at, а има sm_rt → подновява входа (веднъж на ключ), слага двете нови
//   бисквитки на отговора и ги дава на същата заявка, за да ги видят страниците;
// - сървърът отказа ключа → тази заявка е без вход, а отпечатъкът на ключа отива в sm_rx,
//   за да не питаме пак за същия мъртъв ключ. Бисквитките НЕ се махат: друга заявка
//   (друг сървър на сайта) може точно сега да е сложила нов вход и махането би го изтрило;
// - защитена страница без вход → /vhod?next=<пътя>;
// - предварително зареждане (prefetch): на публичните страници — нищо; на защитените входът
//   се подновява (иначе с изтекъл sm_at рамката би пренасочила към входа), но proxy не
//   пренасочва сам — без вход това прави рамката, както и преди.

import { NextResponse, type NextRequest } from "next/server";

import { apiRequest, visitorIpFrom, type ApiResult } from "@/lib/api/core";
import type { TokenPair } from "@/lib/api/types";
import { getEnv } from "@/lib/env";
import { isProtectedPath, signInHref } from "@/lib/routes";

import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  REFUSED_COOKIE,
  accessCookieOptions,
  isSecureRequest,
  refreshCookieOptions,
  refreshFingerprint,
  refusedCookieOptions,
  rewriteCookieHeader,
} from "./cookies";
import { PATH_HEADER, PROXY_HEADER } from "./headers";
import { isRejectedRefresh, refreshOnce } from "./refresh";

export type RefreshCall = (refresh: string, clientIp: string | null) => Promise<ApiResult<TokenPair>>;

/**
 * Колко се чака подновяването. Нарочно дълго: сървърът сменя ключа при всяко подновяване и
 * ако отговорът се изгуби, докато заспал сървър се събужда (до около минута), следващият опит
 * със стария ключ би бил отказан и човекът би излязъл от профила. По-добре едно дълго чакане.
 */
export const REFRESH_TIMEOUT_MS = 55_000;

/** Подновяването през сървъра (POST /api/auth/token/refresh/). */
export const callRefreshEndpoint: RefreshCall = (refresh, clientIp) => {
  const env = getEnv();
  return apiRequest<TokenPair>(
    { origin: env.apiOrigin, proxyKey: env.proxyKey },
    {
      method: "POST",
      path: "/api/auth/token/refresh/",
      body: { refresh },
      clientIp,
      timeoutMs: REFRESH_TIMEOUT_MS,
    },
  );
};

/** Предварително зареждане от <Link> (Next.js праща една от тези заглавки). */
export function isPrefetchRequest(headers: Pick<Headers, "get">): boolean {
  return headers.get("next-router-prefetch") !== null || headers.get("purpose") === "prefetch";
}

/** Проверка на защитена страница с ключа на влезлия: адресът за 404 или null. */
export type SignedInGate = (pathname: string, access: string, headers: Pick<Headers, "get">) => Promise<string | null>;

/**
 * notFoundPath: страницата я няма (виж src/lib/firmGate.ts) — заявката се пренасочва
 * вътрешно към този адрес, за да дойде „Няма такава страница“ с 404 и с целия HTML.
 * gate: същото за защитените страници — пита се след подновяването на входа, само при
 * отваряне на страница (не при prefetch и не при изпращане на форма).
 */
export async function handleSession(
  request: NextRequest,
  call: RefreshCall = callRefreshEndpoint,
  notFoundPath: string | null = null,
  gate?: SignedInGate,
): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const prefetch = isPrefetchRequest(request.headers);
  // Публичните страници при prefetch не подновяват входа (както досега).
  if (prefetch && !isProtectedPath(pathname) && !notFoundPath) return NextResponse.next();

  const access = request.cookies.get(ACCESS_COOKIE)?.value;
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  const secure = isSecureRequest(request.headers, request.url);

  const forwarded = new Headers(request.headers);
  forwarded.set(PATH_HEADER, `${pathname}${search}`);
  forwarded.set(PROXY_HEADER, "1");

  let fresh: TokenPair | null = null;
  /** Отпечатъкът на току-що отказан ключ — за sm_rx. */
  let refused: string | null = null;
  // Има ли (вероятно) вход: ключ за достъп или ключ за подновяване, който още не е отказан.
  let signedIn = Boolean(access);

  /** За страниците тази заявка е без вход: двете бисквитки се махат само от заявката. */
  const forwardSignedOut = () => {
    signedIn = false;
    forwarded.set(
      "cookie",
      rewriteCookieHeader(request.headers.get("cookie"), { [ACCESS_COOKIE]: null, [REFRESH_COOKIE]: null }),
    );
  };

  if (!access && refresh) {
    const print = await refreshFingerprint(refresh);
    if (request.cookies.get(REFUSED_COOKIE)?.value === print) {
      // Същият ключ вече е отказан — не питаме сървъра пак.
      forwardSignedOut();
    } else {
      const ip = visitorIpFrom(request.headers, getEnv().clientIpHeader);
      const result = await refreshOnce(refresh, (token) => call(token, ip));
      if (result.ok) {
        fresh = result.data;
        signedIn = true;
        forwarded.set(
          "cookie",
          rewriteCookieHeader(request.headers.get("cookie"), {
            [ACCESS_COOKIE]: fresh.access,
            [REFRESH_COOKIE]: fresh.refresh,
          }),
        );
      } else if (isRejectedRefresh(result)) {
        refused = print;
        forwardSignedOut();
      } else {
        // Сървърът не отговори: бисквитките остават, страницата казва „Сървърът се събужда“.
        signedIn = true;
      }
    }
  }

  const token = fresh?.access ?? (signedIn ? access : undefined);
  const opening = request.method === "GET" || request.method === "HEAD";
  const missing =
    notFoundPath ?? (gate && token && opening && !prefetch ? await gate(pathname, token, request.headers) : null);

  let response: NextResponse;
  if (isProtectedPath(pathname) && !signedIn && !prefetch) {
    response = NextResponse.redirect(new URL(signInHref(`${pathname}${search}`), request.url));
  } else if (missing) {
    response = NextResponse.rewrite(new URL(missing, request.url), { request: { headers: forwarded } });
  } else {
    response = NextResponse.next({ request: { headers: forwarded } });
  }

  if (fresh) {
    response.cookies.set(ACCESS_COOKIE, fresh.access, accessCookieOptions(secure));
    response.cookies.set(REFRESH_COOKIE, fresh.refresh, refreshCookieOptions(secure));
  } else if (refused) {
    response.cookies.set(REFUSED_COOKIE, refused, refusedCookieOptions(secure));
  }
  return response;
}
