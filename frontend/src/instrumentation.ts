// Пуска се веднъж, когато сървърът на сайта тръгва (Next.js: instrumentation).
//
// Безплатните услуги заспиват, когато няма посетители. Сайтът и сървърът (Django) най-често
// заспиват заедно, затова щом сайтът се събуди, веднага буди и сървъра: докато първата
// страница се подготвя, той вече тръгва. Не се чака отговор и грешка тук не спира нищо.

import { getEnv } from "@/lib/env";

/** Колко най-много трае будещата заявка. */
export const WAKE_TIMEOUT_MS = 60_000;

/** Една заявка към /healthz на сървъра; никога не хвърля. */
export async function wakeServer(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  try {
    const response = await fetchImpl(`${getEnv().apiOrigin}/healthz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(WAKE_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function register(): void {
  // Само в истинския сървър на сайта; при строене и в пробите няма кого да будим.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  void wakeServer();
}
