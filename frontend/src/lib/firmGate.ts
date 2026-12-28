// Страница на фирма, която я няма (/firmi/abc, /firmi/99999).
//
// notFound() в самата страница дава 404, но Next.js тогава праща празен HTML и
// рисува „Няма такава страница“ чак в браузъра (с JavaScript). Затова Proxy пита
// сървъра пръв и пренасочва вътрешно (rewrite) към адрес без страница: така идва
// 404 с целия HTML. Ако сървърът не отговори бързо или откаже по друга причина,
// страницата минава както досега (тя сама решава).

import { apiRequest, visitorIpFrom, type ApiRequest, type ApiResult } from "@/lib/api/core";
import { getEnv } from "@/lib/env";
import type { MeResponse } from "@/lib/api/types";
import { parseFirmId, routes } from "@/lib/routes";

/** Адрес, на който няма и не може да има страница (папките с "_" в src/app не са адреси). */
export const NOT_FOUND_PATH = "/_nyama-takava-stranica";

/** Колко чака Proxy сървъра; после пуска страницата да реши сама. */
export const FIRM_CHECK_TIMEOUT_MS = 4_000;

const FIRM_PATH = /^\/firmi\/([^/]+)\/?$/;

export type FirmLookup = (request: ApiRequest) => Promise<ApiResult<unknown>>;

const lookupFirm: FirmLookup = (request) => {
  const env = getEnv();
  return apiRequest<unknown>({ origin: env.apiOrigin, proxyKey: env.proxyKey }, request);
};

/**
 * Адресът за „Няма такава страница“, ако пътят е на фирма, която я няма; иначе null.
 * Заявката към сървъра не се пази и носи адреса на посетителя (брои се по посетител).
 */
export async function missingFirmPath(
  pathname: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const match = FIRM_PATH.exec(pathname);
  if (!match?.[1]) return null;
  let raw: string;
  try {
    // Страницата вижда номера разкодиран (/firmi/%31 е фирма 1) — тук също.
    raw = decodeURIComponent(match[1]);
  } catch {
    return NOT_FOUND_PATH;
  }
  const id = parseFirmId(raw);
  if (id === null) return NOT_FOUND_PATH;
  const result = await lookup({
    path: `/api/businesses/${id}/`,
    cache: "none",
    clientIp: visitorIpFrom(headers, getEnv().clientIpHeader),
    timeoutMs: FIRM_CHECK_TIMEOUT_MS,
  });
  return !result.ok && result.status === 404 ? NOT_FOUND_PATH : null;
}

// ——— Екраните на ресторанта (/moyata-firma/<фирма>/zali…, …/menyuta… и …/uslovia) ———
// Същото правило: чужда, липсваща и друг вид фирма, както и чужда или липсваща зала,
// подредба и меню, дават „Няма такава страница“ с 404 и целия HTML. Страниците са защитени,
// затова тук се пита с ключа на влезлия (proxy вика това след подновяването на входа).

const OWN_VENUE_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/zali(?:/([^/]+)(?:/([^/]+))?)?/?$`);
const OWN_MENU_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/menyuta(?:/([^/]+))?/?$`);
const OWN_TERMS_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/uslovia/?$`);

function idOf(raw: string): number | null {
  try {
    return parseFirmId(decodeURIComponent(raw));
  } catch {
    return null;
  }
}

/**
 * Адресът за „Няма такава страница“, ако екранът на ресторанта не е на този човек или го няма;
 * иначе null — и когато сървърът не отговаря (тогава страницата решава сама).
 */
export async function missingOwnVenuePath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const halls = OWN_VENUE_PATH.exec(pathname);
  const menus = halls ? null : OWN_MENU_PATH.exec(pathname);
  const firmRaw = (halls ?? menus ?? OWN_TERMS_PATH.exec(pathname))?.[1];
  if (!firmRaw) return null;
  const hallRaw = halls?.[2];
  const layoutRaw = halls?.[3];
  const menuRaw = menus?.[2];
  const firm = idOf(firmRaw);
  const hall = hallRaw === undefined ? undefined : idOf(hallRaw);
  const layout = layoutRaw === undefined ? undefined : idOf(layoutRaw);
  const menu = menuRaw === undefined ? undefined : idOf(menuRaw);
  if (firm === null || hall === null || layout === null || menu === null) return NOT_FOUND_PATH;

  const ask = (path: string) =>
    lookup({
      path,
      token: access,
      cache: "none",
      clientIp: visitorIpFrom(headers, getEnv().clientIpHeader),
      timeoutMs: FIRM_CHECK_TIMEOUT_MS,
    });

  const me = await ask("/api/auth/me/");
  if (!me.ok) return null;
  const owned = (me.data as MeResponse).businesses.some((item) => item.id === firm && item.category === "venue");
  if (!owned) return NOT_FOUND_PATH;
  if (menu !== undefined) {
    const one = await ask(`/api/businesses/${firm}/menus/${menu}/`);
    return !one.ok && one.status === 404 ? NOT_FOUND_PATH : null;
  }
  if (hall === undefined) return null;

  const found = await ask(`/api/businesses/${firm}/halls/${hall}/`);
  if (!found.ok) return found.status === 404 ? NOT_FOUND_PATH : null;
  if (layout === undefined) return null;
  const layouts = (found.data as { layouts: Array<{ id: number }> }).layouts;
  return layouts.some((item) => item.id === layout) ? null : NOT_FOUND_PATH;
}

// ——— „Запитвания“ на фирмата (/moyata-firma/<фирма>/zapitvania и …/<номер>), модул BE ———
// За всеки вид фирма: чужда и липсваща фирма, чуждо и липсващо запитване и боклук вместо номер
// дават „Няма такава страница“ с 404 и целия HTML.

const OWN_INQUIRY_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/zapitvania(?:/([^/]+))?/?$`);

/**
 * Същото като missingOwnVenuePath, но за запитванията. Четенето на едно запитване го отбелязва
 * като отворено — proxy пита само при отваряне на страницата, не при предварително зареждане.
 */
export async function missingFirmInquiryPath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const match = OWN_INQUIRY_PATH.exec(pathname);
  if (!match?.[1]) return null;
  const firm = idOf(match[1]);
  const inquiry = match[2] === undefined ? undefined : idOf(match[2]);
  if (firm === null || inquiry === null) return NOT_FOUND_PATH;

  const ask = (path: string) =>
    lookup({
      path,
      token: access,
      cache: "none",
      clientIp: visitorIpFrom(headers, getEnv().clientIpHeader),
      timeoutMs: FIRM_CHECK_TIMEOUT_MS,
    });

  const me = await ask("/api/auth/me/");
  if (!me.ok) return null;
  if (!(me.data as MeResponse).businesses.some((item) => item.id === firm)) return NOT_FOUND_PATH;
  if (inquiry === undefined) return null;

  const found = await ask(`/api/businesses/${firm}/inquiries/${inquiry}/`);
  return !found.ok && found.status === 404 ? NOT_FOUND_PATH : null;
}
