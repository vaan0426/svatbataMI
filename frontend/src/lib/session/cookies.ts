// Бисквитките на входа: sm_at (ключ за достъп, 25 минути) и sm_rt (ключ за
// подновяване, 14 дни). И двете: HttpOnly, SameSite=Lax, Path=/, Secure при https.
// Тук няма зависимост от Next.js — ползва се и от src/proxy.ts, и от пробите.

export const ACCESS_COOKIE = "sm_at";
export const REFRESH_COOKIE = "sm_rt";
/** 25 минути — малко по-малко от 30-те минути на сървъра. */
export const ACCESS_MAX_AGE = 25 * 60;
/** 14 дни — колкото живее ключът за подновяване на сървъра. */
export const REFRESH_MAX_AGE = 14 * 24 * 60 * 60;
/**
 * sm_rx: кратък отпечатък (не самият ключ) на ключ за подновяване, който сървърът вече
 * отказа. Така proxy не пита сървъра пак за същия мъртъв ключ при всяка заявка, без
 * да маха бисквитките (махането може да изтрие нов вход, дошъл от друга заявка).
 */
export const REFUSED_COOKIE = "sm_rx";
/** Колко знака от отпечатъка (SHA-256, шестнайсетично) се пазят. */
export const FINGERPRINT_LENGTH = 32;

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  path: "/";
  secure: boolean;
  maxAge: number;
}

export function accessCookieOptions(secure: boolean): SessionCookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: ACCESS_MAX_AGE };
}

export function refreshCookieOptions(secure: boolean): SessionCookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: REFRESH_MAX_AGE };
}

/** Същите настройки с Max-Age 0 — така браузърът маха бисквитката. */
export function clearedCookieOptions(secure: boolean): SessionCookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: 0 };
}

/** sm_rx живее колкото най-дългия възможен ключ за подновяване. */
export function refusedCookieOptions(secure: boolean): SessionCookieOptions {
  return { httpOnly: true, sameSite: "lax", path: "/", secure, maxAge: REFRESH_MAX_AGE };
}

/** Отпечатъкът на ключ за подновяване: първите FINGERPRINT_LENGTH знака от SHA-256 (шестнайсетично). */
export async function refreshFingerprint(refresh: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(refresh));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, FINGERPRINT_LENGTH);
}

/** Дали заявката е по https: x-forwarded-proto (зад Vercel/Render), иначе адресът. */
export function isSecureRequest(headers: Pick<Headers, "get">, url?: string | null): boolean {
  const forwarded = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  if (url) {
    try {
      return new URL(url).protocol === "https:";
    } catch {
      return false;
    }
  }
  const origin = headers.get("origin");
  return Boolean(origin && origin.startsWith("https://"));
}

/** Сменя (или маха) бисквитки в заглавката Cookie на заявката — за страниците след proxy. */
export function rewriteCookieHeader(header: string | null, changes: Record<string, string | null>): string {
  const pairs = (header ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => {
      const name = part.split("=")[0]?.trim() ?? "";
      return !Object.prototype.hasOwnProperty.call(changes, name);
    });
  for (const [name, value] of Object.entries(changes)) {
    if (value !== null) pairs.push(`${name}=${value}`);
  }
  return pairs.join("; ");
}
