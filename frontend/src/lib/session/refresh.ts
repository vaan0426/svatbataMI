// Подновяване на входа без двойни заявки. Сървърът сменя ключа за подновяване при
// всяко подновяване и убива стария — две едновременни заявки със същия ключ биха
// изхвърлили човека. Затова в един сървър на сайта едно подновяване на ключ се
// прави веднъж, а резултатът се пази кратко за заявките, дошли със същия стар ключ.

import type { ApiResult } from "@/lib/api/core";
import type { TokenPair } from "@/lib/api/types";

/** Колко дълго се пази резултатът след края (заявки, тръгнали преди новите бисквитки). */
export const REFRESH_REUSE_MS = 30_000;
const MAX_ENTRIES = 500;

interface Entry {
  promise: Promise<ApiResult<TokenPair>>;
  /** Кога записът спира да важи; Infinity, докато заявката още тече. */
  expiresAt: number;
}

const inflight = new Map<string, Entry>();

function prune(now: number): void {
  for (const [key, entry] of inflight) {
    if (entry.expiresAt <= now) inflight.delete(key);
  }
  while (inflight.size > MAX_ENTRIES) {
    const oldest = inflight.keys().next().value;
    if (oldest === undefined) break;
    inflight.delete(oldest);
  }
}

export function refreshOnce(
  refresh: string,
  call: (refresh: string) => Promise<ApiResult<TokenPair>>,
  now: () => number = Date.now,
): Promise<ApiResult<TokenPair>> {
  prune(now());
  const existing = inflight.get(refresh);
  if (existing) return existing.promise;
  const entry: Entry = { promise: Promise.resolve<ApiResult<TokenPair>>({ ok: false, status: 0 }), expiresAt: Infinity };
  entry.promise = call(refresh)
    .catch((): ApiResult<TokenPair> => ({ ok: false, status: 0, code: "unreachable" }))
    .then((result) => {
      // Неуспех заради връзката не се пази — следващата заявка опитва пак.
      entry.expiresAt = result.ok || result.status !== 0 ? now() + REFRESH_REUSE_MS : now();
      return result;
    });
  inflight.set(refresh, entry);
  return entry.promise;
}

/** Дали сървърът каза ясно, че ключът не важи (тогава заявката е без вход, виж proxySession.ts). */
export function isRejectedRefresh(result: ApiResult<TokenPair>): boolean {
  return !result.ok && (result.status === 400 || result.status === 401 || result.status === 403);
}

/** Само за пробите. */
export function resetRefreshCache(): void {
  inflight.clear();
}
