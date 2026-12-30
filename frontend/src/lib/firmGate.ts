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
import {
  coupleDealsPath,
  FIRM_REPORT_SEGMENT,
  inquiriesPath,
  isInvitationPath,
  newInquiryPath,
  parseFirmId,
  routes,
} from "@/lib/routes";

/** Адрес, на който няма и не може да има страница (папките с "_" в src/app не са адреси). */
export const NOT_FOUND_PATH = "/_nyama-takava-stranica";

/** Колко чака Proxy сървъра; после пуска страницата да реши сама. */
export const FIRM_CHECK_TIMEOUT_MS = 4_000;

// Страницата на фирмата и сигналът за нея (…/dokladvai).
const FIRM_PATH = new RegExp(`^/firmi/([^/]+)(?:/${FIRM_REPORT_SEGMENT})?/?$`);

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

// ——— Картонът на сделка на двойката (/moyata-svatba/sdelki/<номер>) ———
// Чужда, липсваща и скрита от другия сделка дават едно и също „Няма такава страница“ с 404.
// Адресът не носи номера на сватбата: пита се всяка, в която човекът е един от двамата.

const COUPLE_DEAL_PATH = new RegExp(`^${coupleDealsPath}/([^/]+)/?$`);

/** Адресът за „Няма такава страница“, ако сделката не е на този човек; иначе null. */
export async function missingCoupleDealPath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const raw = COUPLE_DEAL_PATH.exec(pathname)?.[1];
  if (!raw) return null;
  const deal = idOf(raw);
  if (deal === null) return NOT_FOUND_PATH;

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
  for (const wedding of (me.data as MeResponse).weddings) {
    if (wedding.my_role === "helper") continue;
    const found = await ask(`/api/weddings/${wedding.id}/deals/${deal}/`);
    // Намерена е — или сървърът не отговаря и страницата ще реши сама.
    if (found.ok || found.status !== 404) return null;
  }
  return NOT_FOUND_PATH;
}

// ——— Сделките на фирмата (/moyata-firma/<фирма>/sdelki и …/sdelki/<номер>) ———
// За всеки вид фирма и във всяко състояние. Чужда и липсваща фирма, както и чужда или
// липсваща сделка, дават „Няма такава страница“ с 404 и целия HTML.

const OWN_DEALS_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/sdelki(?:/([^/]+))?/?$`);

/** Адресът за „Няма такава страница“, ако фирмата или сделката не са на този човек; иначе null. */
export async function missingFirmDealsPath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const match = OWN_DEALS_PATH.exec(pathname);
  if (!match?.[1]) return null;
  const firm = idOf(match[1]);
  const deal = match[2] === undefined ? undefined : idOf(match[2]);
  if (firm === null || deal === null) return NOT_FOUND_PATH;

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
  if (deal === undefined) return null;
  const found = await ask(`/api/businesses/${firm}/deals/${deal}/`);
  // Сървърът не отговаря → страницата решава сама.
  return !found.ok && found.status === 404 ? NOT_FOUND_PATH : null;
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

// ——— Едно запитване на двойката (/moyata-svatba/zapitvania/<номер> и …/<номер>/oferti) ———
// Чуждо, измислено и по скрита задача на другия са едно и също: „Няма такава страница“ с 404.

const COUPLE_INQUIRY_PATH = new RegExp(`^${inquiriesPath}/([^/]+)(?:/oferti)?/?$`);

/**
 * Адресът за „Няма такава страница“, ако запитването го няма в никоя сватба, чиито запитвания
 * човекът чете; иначе null — и когато сървърът не отговаря, и за човек без такава сватба
 * (тогава страницата сама казва защо).
 */
export async function missingInquiryPath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const raw = COUPLE_INQUIRY_PATH.exec(pathname)?.[1];
  if (!raw || `${inquiriesPath}/${raw}` === newInquiryPath) return null;
  const inquiry = idOf(raw);
  if (inquiry === null) return NOT_FOUND_PATH;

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
  const weddings = (me.data as MeResponse).weddings.filter((item) => item.rights.includes("inquiries:read"));
  if (weddings.length === 0) return null;
  for (const wedding of weddings) {
    const found = await ask(`/api/weddings/${wedding.id}/inquiries/${inquiry}/`);
    if (found.ok || found.status !== 404) return null;
  }
  return NOT_FOUND_PATH;
}

// ——— Страницата на фирмата (/moyata-firma/<фирма>/stapki, …/stranitsa, …/uslugi и …/zaeti-dni) ———
// За всеки вид фирма и във всяко състояние: чужда и липсваща фирма и боклук вместо номер дават
// „Няма такава страница“ с 404 и целия HTML. „/moyata-firma/nova“ не е номер на фирма.

const OWN_PAGE_PATH = new RegExp(`^${routes.myFirm}/([^/]+)/(?:stapki|stranitsa|uslugi|zaeti-dni)/?$`);

/** Адресът за „Няма такава страница“, ако фирмата не е на този човек; иначе null. */
export async function missingFirmPagePath(
  pathname: string,
  access: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  const raw = OWN_PAGE_PATH.exec(pathname)?.[1];
  if (!raw) return null;
  const firm = idOf(raw);
  if (firm === null) return NOT_FOUND_PATH;

  const me = await lookup({
    path: "/api/auth/me/",
    token: access,
    cache: "none",
    clientIp: visitorIpFrom(headers, getEnv().clientIpHeader),
    timeoutMs: FIRM_CHECK_TIMEOUT_MS,
  });
  // Сървърът не отговаря → страницата решава сама.
  if (!me.ok) return null;
  return (me.data as MeResponse).businesses.some((item) => item.id === firm) ? null : NOT_FOUND_PATH;
}

// ——— Връзката от поканата към другия от двойката (/zaedno/<връзката>), модул MG ———
// Публична страница: негодна, изтекла, оттеглена и използвана връзка дават едно и също, с 404 и
// целия HTML. Пита се без вход; връзката пътува само в тялото на заявката.

const INVITATION_LINK = /^[0-9a-f]{64}$/;

/** Адресът за „Няма такава страница“, ако връзката не важи; иначе null (и когато сървърът мълчи). */
export async function missingInvitationPath(
  pathname: string,
  headers: Pick<Headers, "get">,
  lookup: FirmLookup = lookupFirm,
): Promise<string | null> {
  if (!isInvitationPath(pathname)) return null;
  const link = pathname.split("/")[2] ?? "";
  if (!INVITATION_LINK.test(link)) return NOT_FOUND_PATH;
  const result = await lookup({
    method: "POST",
    path: "/api/partner-invitations/look/",
    body: { token: link },
    clientIp: visitorIpFrom(headers, getEnv().clientIpHeader),
    timeoutMs: FIRM_CHECK_TIMEOUT_MS,
  });
  return !result.ok && result.status === 404 ? NOT_FOUND_PATH : null;
}
