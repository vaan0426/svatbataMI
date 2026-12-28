// Страница на фирма, която я няма (/firmi/abc, /firmi/99999).
//
// notFound() в самата страница дава 404, но Next.js тогава праща празен HTML и
// рисува „Няма такава страница“ чак в браузъра (с JavaScript). Затова Proxy пита
// сървъра пръв и пренасочва вътрешно (rewrite) към адрес без страница: така идва
// 404 с целия HTML. Ако сървърът не отговори бързо или откаже по друга причина,
// страницата минава както досега (тя сама решава).

import { apiRequest, visitorIpFrom, type ApiRequest, type ApiResult } from "@/lib/api/core";
import { getEnv } from "@/lib/env";
import { parseFirmId } from "@/lib/routes";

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
