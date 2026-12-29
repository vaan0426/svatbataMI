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

// Екраните на ресторанта под „Моята фирма“. Защитени са от само себе си: пътят им е под myFirm.

/** „Зали и подредби“ на един ресторант: /moyata-firma/12/zali */
export function firmHallsHref(firm: number): string {
  return `${routes.myFirm}/${firm}/zali`;
}

/** Една зала с подредбите ѝ: /moyata-firma/12/zali/3 */
export function firmHallHref(firm: number, hall: number): string {
  return `${firmHallsHref(firm)}/${hall}`;
}

/** Една подредба с масите ѝ: /moyata-firma/12/zali/3/8 */
export function firmLayoutHref(firm: number, hall: number, layout: number): string {
  return `${firmHallHref(firm, hall)}/${layout}`;
}

/** „Менюта“ на един ресторант: /moyata-firma/12/menyuta */
export function firmMenusHref(firm: number): string {
  return `${routes.myFirm}/${firm}/menyuta`;
}

/** Едно меню с ястията му: /moyata-firma/12/menyuta/4 */
export function firmMenuHref(firm: number, menu: number): string {
  return `${firmMenusHref(firm)}/${menu}`;
}

/** „Условия“ на един ресторант: /moyata-firma/12/uslovia */
export function firmTermsHref(firm: number): string {
  return `${routes.myFirm}/${firm}/uslovia`;
}

// Запитванията на двойката (BE). Под „Моята сватба“ са, затова искат вход.

/** Запитванията на сватбата: /moyata-svatba/zapitvania */
export const inquiriesPath = `${routes.myWedding}/zapitvania`;
/** Новото запитване: /moyata-svatba/zapitvania/novo */
export const newInquiryPath = `${inquiriesPath}/novo`;
/** Избраните фирми в адреса на новото запитване: ?firmi=12.15 */
export const INQUIRY_FIRMS_PARAM = "firmi";
/** Задачата, от която тръгва запитването: ?zadacha=7 */
export const INQUIRY_TASK_PARAM = "zadacha";
/** Изборът на няколко фирми в търсенето — видът и номерата: ?izbrani=venue.12.15 */
export const CHOICE_PARAM = "izbrani";

/** Новото запитване с избрани фирми: newInquiryHref([12, 15]) → /moyata-svatba/zapitvania/novo?firmi=12.15 */
export function newInquiryHref(firms: readonly number[], task?: number | null): string {
  const params = new URLSearchParams();
  if (firms.length > 0) params.set(INQUIRY_FIRMS_PARAM, firms.join("."));
  if (task) params.set(INQUIRY_TASK_PARAM, String(task));
  const query = params.toString();
  return query ? `${newInquiryPath}?${query}` : newInquiryPath;
}

/** Едно запитване с разговорите му: /moyata-svatba/zapitvania/8 */
export function inquiryHref(inquiry: number): string {
  return `${inquiriesPath}/${inquiry}`;
}

/** Котвата на частта за една фирма (номерът е на получателя) в страницата на запитването. */
export const inquiryPartId = (recipient: number): string => `firma-${recipient}`;
/** Котвата на най-новата реплика в разговора с една фирма. */
export const inquiryLastMessageId = (recipient: number): string => `posledno-${recipient}`;
/** Към коя фирма е току-що изпратената реплика: ?firma=12 */
export const INQUIRY_RECIPIENT_PARAM = "firma";
/**
 * След изпратена реплика: същото запитване с бележка „готово“, при най-новата реплика към тази
 * фирма. `done` е стойността на ?gotovo=.
 */
export function inquiryReplyHref(inquiry: number, recipient: number, done: string): string {
  const params = new URLSearchParams({ [DONE_PARAM]: done, [INQUIRY_RECIPIENT_PARAM]: String(recipient) });
  return `${inquiryHref(inquiry)}?${params.toString()}#${inquiryLastMessageId(recipient)}`;
}
/** ?opresni=1 — само за да се различава адресът на „Опреснете“ от отворения. */
export const INQUIRY_REFRESH_PARAM = "opresni";
/**
 * „Опреснете“ при една фирма. Обикновена връзка към адрес само с друга котва не презарежда
 * страницата, затова заявката в адреса се редува.
 */
export function inquiryRefreshHref(inquiry: number, anchor: string, refreshed: boolean): string {
  const query = refreshed ? "" : `?${INQUIRY_REFRESH_PARAM}=1`;
  return `${inquiryHref(inquiry)}${query}#${anchor}`;
}
/** Следващата страница на списъка със запитвания: ?page=2 */
export function inquiriesPageHref(page: number): string {
  return page > 1 ? `${inquiriesPath}?page=${page}` : inquiriesPath;
}
/** Офертите по едно запитване една до друга: /moyata-svatba/zapitvania/8/oferti */
export function inquiryOffersHref(inquiry: number): string {
  return `${inquiryHref(inquiry)}/oferti`;
}
/** Отделните стъпки там: ?priemane=<оферта> и ?otkaz=<оферта>. */
export const ACCEPT_STEP_PARAM = "priemane";
export const DECLINE_STEP_PARAM = "otkaz";
/** Коя оферта е приета или отказана току-що (до ?gotovo=): ?oferta=9 */
export const OFFER_PARAM = "oferta";
/** Кодът, с който сървърът е отказал приемането или отказа: ?greshka=offer_expired */
export const REFUSAL_PARAM = "greshka";

/** Отделна стъпка на тези екрани: ?promyana=… — промяна, ?iztrivane=… — потвърждение за триене. */
export const EDIT_STEP_PARAM = "promyana";
export const DELETE_STEP_PARAM = "iztrivane";
/** Бележката „готово“ след записа: ?gotovo=… */
export const DONE_PARAM = "gotovo";

/** Адрес на стъпка: stepHref("/moyata-firma/12/zali/3", "promyana", "zala"). */
export function stepHref(base: string, param: string, value: string | number): string {
  return `${base}?${new URLSearchParams({ [param]: String(value) }).toString()}`;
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
