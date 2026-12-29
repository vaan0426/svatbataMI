// Настройките от средата (env). Четат се при всяко извикване, за да може пробите
// да ги сменят. Тук няма тайни: ключът FRONTEND_PROXY_KEY се ползва само на сървъра
// (в src/lib/api и в src/proxy.ts) и никога не стига до браузъра.

export interface SiteEnv {
  /** Адресът на сървъра (Django), без наклонена черта накрая. */
  apiOrigin: string;
  /** Общият ключ със сървъра; празен низ, когато няма. */
  proxyKey: string;
  /** Пълният адрес на сайта, без наклонена черта накрая. */
  siteUrl: string;
  /** Дали търсачките да показват сайта (само при SITE_INDEXABLE=true). */
  siteIndexable: boolean;
  /**
   * Името (с малки букви) на заглавката, в която хостингът слага адреса (IP) на посетителя
   * и която посетителят не може да подмени; празно — няма такава (виж visitorIpFrom).
   */
  clientIpHeader: string;
  /**
   * Адресът на стила на картата (MAP_STYLE_URL). Стига до браузъра — каквото е в него (и
   * ключ след „?“), го вижда всеки посетител.
   */
  mapStyleUrl: string;
}

export const DEFAULT_API_ORIGIN = "http://127.0.0.1:8000";
export const DEFAULT_SITE_URL = "http://localhost:3000";
/** Светъл и спокоен стил на OpenFreeMap: без ключ и без чужди заведения по него. */
export const DEFAULT_MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
/** Как се назовава този доставчик в кредита върху картата. */
export const DEFAULT_MAP_PROVIDER = { name: "OpenFreeMap", href: "https://openfreemap.org" };

/** Маха наклонените черти накрая и оставя адреса без промяна иначе. */
function trimSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}

/** Връща адреса, ако е истински http(s) адрес; иначе — стойността по подразбиране. */
function originOr(value: string | undefined, fallback: string): string {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return fallback;
    return trimSlashes(url.origin + url.pathname);
  } catch {
    return fallback;
  }
}

/** Име на заглавка: само букви, цифри и тире; иначе празно. */
function headerNameOr(value: string | undefined): string {
  const raw = (value ?? "").trim().toLowerCase();
  return /^[a-z0-9-]{1,64}$/.test(raw) ? raw : "";
}

/** Адресът на стила: само https (http — на самия компютър), с въпросителната след него. */
function styleUrlOr(value: string | undefined, fallback: string): string {
  const raw = (value ?? "").trim();
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    const local = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if ((url.protocol !== "https:" && !local) || url.username || url.password) return fallback;
    return url.href;
  } catch {
    return fallback;
  }
}

export function getEnv(source: Record<string, string | undefined> = process.env): SiteEnv {
  return {
    apiOrigin: originOr(source.API_ORIGIN, DEFAULT_API_ORIGIN),
    proxyKey: (source.FRONTEND_PROXY_KEY ?? "").trim(),
    // Без SITE_URL: адресът, който Render сам дава на услугата (RENDER_EXTERNAL_URL).
    siteUrl: originOr((source.SITE_URL ?? "").trim() || source.RENDER_EXTERNAL_URL, DEFAULT_SITE_URL),
    siteIndexable: (source.SITE_INDEXABLE ?? "").trim() === "true",
    clientIpHeader: headerNameOr(source.CLIENT_IP_HEADER),
    mapStyleUrl: styleUrlOr(source.MAP_STYLE_URL, DEFAULT_MAP_STYLE_URL),
  };
}
