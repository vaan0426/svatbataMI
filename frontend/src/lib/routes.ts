// Всички адреси (пътища) на сайта — единственото място, където са записани.
// В кода не се пише "/tarsene" на ръка: ползва се routes.search или помощник отдолу.

export const routes = {
  home: "/",
  search: "/tarsene",
  forFirms: "/za-firmi",
  register: "/registracia",
  checkEmail: "/proveri-poshtata",
  signIn: "/vhod",
  forgotPassword: "/zabravena-parola",
  /** Точният път от писмото на сървъра: /verify-email?token=… */
  verifyEmail: "/verify-email",
  /** Точният път от писмото на сървъра: /reset-password?token=… */
  resetPassword: "/reset-password",
  myWedding: "/moyata-svatba",
  myFirm: "/moyata-firma",
  profile: "/profil",
  terms: "/uslovia",
  privacy: "/poveritelnost",
  look: "/vizia",
} as const;

export type StaticRoute = (typeof routes)[keyof typeof routes];

/** Страницата на една фирма: /firmi/12 */
export function firmHref(id: number | string): string {
  return `/firmi/${encodeURIComponent(String(id))}`;
}

/** Номерът на фирма от адреса: само цели положителни числа (до 9 цифри); иначе null. */
export function parseFirmId(value: string): number | null {
  if (!/^\d{1,9}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 ? id : null;
}

/** Пътищата, за които трябва вход. Без вход — към /vhod?next=… */
export const PROTECTED_PATHS: readonly string[] = [routes.myWedding, routes.myFirm, routes.profile];

/** Пътищата, от които влязъл човек се връща към своята първа страница. */
export const GUEST_ONLY_PATHS: readonly string[] = [routes.signIn, routes.register];

/** Дали пътят (без ?…) е на защитена страница или под нея. */
export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Дали пътят е само за хора без вход (вход, регистрация). */
export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Филтрите на търсенето — имената са същите като на сървъра (GET /api/businesses/). */
export interface SearchFilters {
  /** Градът по slug, например "sofia". */
  city?: string | null;
  /** Видът фирма, например "venue". */
  category?: string | null;
  /** Част от името. */
  q?: string | null;
  /** Свободна на тази дата: ГГГГ-ММ-ДД. */
  free_on?: string | null;
  /** Страница (от 1). Страница 1 не се пише в адреса. */
  page?: number | null;
  /** Само за ресторантите: има място за толкова гости. */
  seats?: string | null;
  /** Само за ресторантите: куверт до толкова евро. */
  price_to?: string | null;
  /** Само за ресторантите: "1" — с градина. */
  garden?: string | null;
  /** Само за ресторантите: "1" — с паркинг. */
  parking?: string | null;
}

const SEARCH_KEYS = ["city", "category", "q", "free_on"] as const;
/** Филтрите само за ресторантите — идват в адреса след общите. */
const VENUE_SEARCH_KEYS = ["seats", "price_to", "garden", "parking"] as const;

/** Адрес на търсенето с филтри: searchHref({ city: "sofia", category: "venue" }) → "/tarsene?city=sofia&category=venue" */
export function searchHref(filters: SearchFilters = {}): string {
  const params = new URLSearchParams();
  for (const key of [...SEARCH_KEYS, ...VENUE_SEARCH_KEYS]) {
    const value = filters[key];
    if (typeof value === "string" && value.trim() !== "") params.set(key, value.trim());
  }
  if (typeof filters.page === "number" && Number.isInteger(filters.page) && filters.page > 1) {
    params.set("page", String(filters.page));
  }
  const query = params.toString();
  return query ? `${routes.search}?${query}` : routes.search;
}

/** Чете филтрите от searchParams на страницата (стойност или масив от стойности). */
export function parseSearchFilters(
  searchParams: Record<string, string | string[] | undefined>,
): SearchFilters {
  const first = (key: string): string | null => {
    const value = searchParams[key];
    const raw = Array.isArray(value) ? value[0] : value;
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
  };
  const pageRaw = first("page");
  const page = pageRaw && /^\d{1,4}$/.test(pageRaw) ? Math.max(1, Number(pageRaw)) : 1;
  return {
    city: first("city"),
    category: first("category"),
    q: first("q"),
    free_on: first("free_on"),
    page,
    seats: first("seats") ?? undefined,
    price_to: first("price_to") ?? undefined,
    garden: first("garden") ?? undefined,
    parking: first("parking") ?? undefined,
  };
}

/** Адрес на входа с връщане след него: signInHref("/profil") → "/vhod?next=%2Fprofil" */
export function signInHref(next?: string | null): string {
  if (!next) return routes.signIn;
  return `${routes.signIn}?${new URLSearchParams({ next }).toString()}`;
}

/** Името в адреса на регистрацията, с което видът профил е избран предварително. */
export const REGISTER_KIND_PARAM = "kind";

/** Адрес на регистрацията; с kind: "business" е избран профил за фирма: /registracia?kind=business */
export function registerHref(options: { kind?: "personal" | "business" } = {}): string {
  if (options.kind !== "business") return routes.register;
  return `${routes.register}?${new URLSearchParams({ [REGISTER_KIND_PARAM]: "business" }).toString()}`;
}
