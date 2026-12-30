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

// Сигнал за фирма (BE).

/** Последната част на адреса на сигнала; чете я и проверката за 404 (lib/firmGate.ts). */
export const FIRM_REPORT_SEGMENT = "dokladvai";

/** „Докладвайте“ за една фирма: /firmi/12/dokladvai */
export function firmReportHref(id: number): string {
  return `${firmHref(id)}/${FIRM_REPORT_SEGMENT}`;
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

// Екраните, с които фирма от всеки вид държи сама страницата си (модул BE).

/** „Впишете фирмата си“: /moyata-firma/nova */
export const newFirmPath = `${routes.myFirm}/nova`;

/** „Първи стъпки“: /moyata-firma/12/stapki */
export function firmStepsHref(firm: number): string {
  return `${routes.myFirm}/${firm}/stapki`;
}

/** „Страница на фирмата“: /moyata-firma/12/stranitsa */
export function firmPageHref(firm: number): string {
  return `${routes.myFirm}/${firm}/stranitsa`;
}

/** „Услуги и цени“: /moyata-firma/12/uslugi */
export function firmPackagesHref(firm: number): string {
  return `${routes.myFirm}/${firm}/uslugi`;
}

/** Месецът на календара в адреса: ?mesets=2027-06 */
export const BUSY_MONTH_PARAM = "mesets";

/** „Заети дни“: /moyata-firma/12/zaeti-dni, с месец — ?mesets=2027-06 */
export function firmBusyDatesHref(firm: number, month?: string | null): string {
  const base = `${routes.myFirm}/${firm}/zaeti-dni`;
  return month ? `${base}?${BUSY_MONTH_PARAM}=${month}` : base;
}

/** „Програма на деня“ на сватбата: /moyata-svatba/programa (защитена е — пътят е под myWedding). */
export const programmeHref = `${routes.myWedding}/programa`;

/** Листът за печат на програмата: за двойката, а с ?za=gosti — за гостите. */
export const programmePrintHref = `${programmeHref}/pechat`;
export const PRINT_FOR_PARAM = "za";
export const PRINT_FOR_GUESTS = "gosti";
export const programmeGuestPrintHref = `${programmePrintHref}?${PRINT_FOR_PARAM}=${PRINT_FOR_GUESTS}`;

// „Задачи“ на сватбата (модул MG). Филтрите и стъпките са в адреса — работят и без JavaScript.

export const TASKS_PATH = `${routes.myWedding}/zadachi`;
export const TASKS_SHOW_PARAM = "pokazhi";
export const TASKS_LIST_PARAM = "spisak";
export const TASKS_TURN_PARAM = "hod";
/** „Моят план“: ?plan=moy — моят списък; ?plan=bulka и ?plan=mladozhenets — началните въпроси. */
export const TASKS_PLAN_PARAM = "plan";
/** Фирмата за задача: ?izbor=<задача> („Избрахме тази“, с &ime= и &firma=) и ?vpisvane=<задача>. */
export const TASKS_CHOOSE_PARAM = "izbor";
export const TASKS_TYPE_PARAM = "vpisvane";
export const TASKS_FIRM_PARAM = "firma";
export const TASKS_NAME_PARAM = "ime";
/** Само една задача: ?zadacha=<номер> (натам води връзката от запитване). */
export const TASKS_ONLY_PARAM = "zadacha";

export interface TasksHrefOptions {
  /** Кое се показва: "sedmitsa", "prosrocheni", "gotovi"; нищо — всички. */
  show?: string | null;
  /** Чий списък: "obshti", "bulka", "mladozhenets"; нищо — всички. */
  list?: string | null;
  page?: number;
  /** Номерът на задачата за стъпката „промяна“. */
  edit?: number;
  /** Номерът на задачата за потвърждението за триене. */
  remove?: number;
  /** Кодът на бележката „готово“ след записа. */
  done?: string;
  /** Кое поред действие е: всяко дава нов адрес, за да се види и второто еднакво. */
  turn?: string;
  /** Частта „Моят план“: "moy" или списъкът, за който са началните въпроси. */
  plan?: string;
  /** Номерът на задачата за стъпката „Избрахме тази“. */
  choose?: number;
  /** Номерът на задачата за стъпката „Впиши фирма“. */
  typeIn?: number;
  /** Избраната фирма от сайта, преди да е записана. */
  firm?: number;
  /** Търсеното име в „Избрахме тази“. */
  name?: string;
  /** Номерът на задачата, когато се показва само тя. */
  only?: number;
}

/** Адрес на екрана „Задачи“: tasksHref({ show: "gotovi" }) → "/moyata-svatba/zadachi?pokazhi=gotovi" */
export function tasksHref({ show, list, page, edit, remove, done, turn, plan, choose, typeIn, firm, name, only }: TasksHrefOptions = {}): string {
  const params = new URLSearchParams();
  if (only) params.set(TASKS_ONLY_PARAM, String(only));
  if (plan) params.set(TASKS_PLAN_PARAM, plan);
  if (show) params.set(TASKS_SHOW_PARAM, show);
  if (list) params.set(TASKS_LIST_PARAM, list);
  if (page && page > 1) params.set("page", String(page));
  if (edit) params.set(EDIT_STEP_PARAM, String(edit));
  if (remove) params.set(DELETE_STEP_PARAM, String(remove));
  if (done) params.set(DONE_PARAM, done);
  if (turn) params.set(TASKS_TURN_PARAM, turn);
  if (choose) params.set(TASKS_CHOOSE_PARAM, String(choose));
  if (typeIn) params.set(TASKS_TYPE_PARAM, String(typeIn));
  if (firm) params.set(TASKS_FIRM_PARAM, String(firm));
  if (name) params.set(TASKS_NAME_PARAM, name);
  const query = params.toString();
  return query ? `${TASKS_PATH}?${query}` : TASKS_PATH;
}

// „Разходи“ на сватбата (модул MG). Стъпките са в адреса — работят и без JavaScript.

export const BUDGET_PATH = `${routes.myWedding}/razhodi`;
export const BUDGET_TURN_PARAM = "hod";
/** Мястото на формата за нов разход. */
export const BUDGET_ADD_ANCHOR = "nov-razhod";

export interface BudgetHrefOptions {
  /** Номерът на реда за стъпката „промяна“. */
  edit?: number;
  /** Номерът на реда за потвърждението за триене. */
  remove?: number;
  /** Кодът на бележката „готово“ след записа. */
  done?: string;
  /** Кое поред действие е: всяко дава нов адрес, за да се види и второто еднакво. */
  turn?: string;
}

/** Адрес на „Разходи“: budgetHref({ edit: 7 }) → "/moyata-svatba/razhodi?promyana=7" */
export function budgetHref({ edit, remove, done, turn }: BudgetHrefOptions = {}): string {
  const params = new URLSearchParams();
  if (edit) params.set(EDIT_STEP_PARAM, String(edit));
  if (remove) params.set(DELETE_STEP_PARAM, String(remove));
  if (done) params.set(DONE_PARAM, done);
  if (turn) params.set(BUDGET_TURN_PARAM, turn);
  const query = params.toString();
  return query ? `${BUDGET_PATH}?${query}` : BUDGET_PATH;
}

/** The anchor of one task: its title in the list and in „Моят план“. */
export const taskTitleId = (task: number): string => `task-${task}-title`;

/** „Задачи“ с тази единствена задача: /moyata-svatba/zadachi?zadacha=7 */
export function taskHref(task: number): string {
  return tasksHref({ only: task });
}

/** Подробностите за една фирма за балончето на картата (не е страница): /karta/firma/12 */
export function mapFirmHref(id: number): string {
  return `/karta/firma/${encodeURIComponent(String(id))}`;
}

/** „Списък / Карта“ в търсенето: изборът стои в адреса (?izgled=karta). Без него — списък. */
export const SEARCH_VIEW_PARAM = "izgled";
export const SEARCH_MAP_VIEW = "karta";


// Сделките на двойката под „Моята сватба“. Защитени са от само себе си: пътят им е под myWedding.

/** „Сделки“ на двойката: /moyata-svatba/sdelki */
export const coupleDealsPath = `${routes.myWedding}/sdelki`;

/** Картонът на една сделка на двойката: /moyata-svatba/sdelki/7 */
export function coupleDealPath(deal: number): string {
  return `${coupleDealsPath}/${deal}`;
}

// Сделките на една фирма под „Моята фирма“ — за всеки вид фирма.

/** „Сделки“ на фирмата: /moyata-firma/12/sdelki (страница 2 и нататък — ?page=2). */
export function firmDealsPath(firm: number, page = 1): string {
  const base = `${routes.myFirm}/${firm}/sdelki`;
  return page > 1 ? `${base}?page=${page}` : base;
}

/** Картонът на една сделка на фирмата: /moyata-firma/12/sdelki/7 */
export function firmDealPath(firm: number, deal: number): string {
  return `${firmDealsPath(firm)}/${deal}`;
}

// „Запитвания“ на фирмата (модул BE) — за всеки вид фирма.

/** Получените запитвания на една фирма: /moyata-firma/12/zapitvania (…?page=2 — по-старите). */
export function firmInquiriesHref(firm: number, page = 1): string {
  const base = `${routes.myFirm}/${firm}/zapitvania`;
  return page > 1 ? `${base}?page=${page}` : base;
}

/** Едно запитване с разговора по него: /moyata-firma/12/zapitvania/7 */
export function firmInquiryHref(firm: number, inquiry: number): string {
  return `${firmInquiriesHref(firm)}/${inquiry}`;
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
/** One inquiry at the part of one firm: /moyata-svatba/zapitvania/8#firma-21 */
export function inquiryPartHref(inquiry: number, recipient: number): string {
  return `${inquiryHref(inquiry)}#${inquiryPartId(recipient)}`;
}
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

// „Гости“ на сватбата (модул MG): списъкът с имена. Стъпките са в адреса; имена в него няма.

/** /moyata-svatba/gosti (защитена е — пътят е под myWedding). */
export const peoplePath = `${routes.myWedding}/gosti`;
/** Мястото на формата „Добавете хора“ в страницата. */
export const PEOPLE_ADD_ANCHOR = "dobavete-hora";

// „Любими“ на двойката (BE). Под „Моята сватба“ са, затова искат вход.

/** Списъкът „Любими“: /moyata-svatba/lyubimi */
export const favouritesPath = `${routes.myWedding}/lyubimi`;
/** Котвата на един ред в „Любими“. */
export const favouriteRowId = (favourite: number): string => `lyubima-${favourite}`;
/** „Любими“ при един ред: /moyata-svatba/lyubimi#lyubima-7. `list` носи избора и задачата от адреса. */
export function favouriteHref(favourite: number, list: string = favouritesPath): string {
  return `${list}#${favouriteRowId(favourite)}`;
}
/** Котвата на една фирма в резултатите от търсенето — за връщане след вход. */
export const searchResultId = (firm: number): string => `rezultat-${firm}`;

// Линия „setup-basics“: страницата „Основни данни“ на сватбата (защитена е — пътят е под myWedding).

/** /moyata-svatba/osnovni-danni */
export const basicsPath = `${routes.myWedding}/osnovni-danni`;
/** Линия „setup-basics“: в адреса след „Избрахме дата“ — кога е натиснато (формата започва наново). */
export const BASICS_CHOSEN_PARAM = "izbrana";
export function basicsChosenHref(stamp: number): string {
  return `${basicsPath}?${BASICS_CHOSEN_PARAM}=${stamp}`;
}

/** Отделна стъпка на тези екрани: ?promyana=… — промяна, ?iztrivane=… — потвърждение за триене. */
export const EDIT_STEP_PARAM = "promyana";
export const DELETE_STEP_PARAM = "iztrivane";
/** Бележката „готово“ след записа: ?gotovo=… */
export const DONE_PARAM = "gotovo";

// „Моята сватба“ след отговорите на въпросите за сватбата: ?gotovo= и кое поле (?pole=).
export const ANSWERS_SAVED = "zapazeni";
export const ANSWERS_HAVE_WEDDING = "ima-svatba";
export const ANSWERS_CHECK = "proverete";
/** Човекът е поискал формата да се попълни от отговорите на устройството. */
export const ANSWERS_FILL = "popalnete";
export const ANSWERS_FIELD_PARAM = "pole";

/** myWeddingHref({ done: ANSWERS_CHECK, field: "city" }) → "/moyata-svatba?gotovo=proverete&pole=city" */
export function myWeddingHref({ done, field }: { done?: string; field?: string } = {}): string {
  const params = new URLSearchParams();
  if (done) params.set(DONE_PARAM, done);
  if (field) params.set(ANSWERS_FIELD_PARAM, field);
  const query = params.toString();
  return query ? `${routes.myWedding}?${query}` : routes.myWedding;
}

/** Адрес на стъпка: stepHref("/moyata-firma/12/zali/3", "promyana", "zala"). */
export function stepHref(base: string, param: string, value: string | number): string {
  return `${base}?${new URLSearchParams({ [param]: String(value) }).toString()}`;
}

// Линия setup-home: въпросите за сватбата без регистрация (/zapochnete). Страницата е публична;
// отговорите не влизат в адреса — само стъпката.

export const setupPath = "/zapochnete";
/** Въпросите по реда им; „pregled“ е прегледът на отговорите. */
export const SETUP_STEPS = ["kade", "byudzhet", "gosti", "koga", "imena", "pregled"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const SETUP_STEP_PARAM = "stapka";
/** ?ot=pregled — въпросът е отворен от прегледа и „Запазете“ се връща там. */
export const SETUP_FROM_PARAM = "ot";
/** ?gotovo=iztrito — отговорите току-що са изтрити. */
export const SETUP_CLEARED = "iztrito";

/** setupHref({ step: "kade", fromReview: true }) → "/zapochnete?stapka=kade&ot=pregled" */
export function setupHref({ step, fromReview, done }: { step?: SetupStep; fromReview?: boolean; done?: string } = {}): string {
  const params = new URLSearchParams();
  if (step) params.set(SETUP_STEP_PARAM, step);
  if (fromReview) params.set(SETUP_FROM_PARAM, "pregled");
  if (done) params.set(DONE_PARAM, done);
  const query = params.toString();
  return query ? `${setupPath}?${query}` : setupPath;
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
  /** Изгледът на резултатите: "karta" — на картата; без него — списък. */
  view?: typeof SEARCH_MAP_VIEW | null;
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
  if (filters.view === SEARCH_MAP_VIEW) params.set(SEARCH_VIEW_PARAM, SEARCH_MAP_VIEW);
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
    view: first(SEARCH_VIEW_PARAM) === SEARCH_MAP_VIEW ? SEARCH_MAP_VIEW : undefined,
  };
}

// Назад към същото търсене: то пътува в адреса на страницата на фирмата (?ot=<заявката му>).

export const SEARCH_BACK_PARAM = "ot";
/** По-дълга стойност не се чете. */
export const SEARCH_BACK_MAX = 500;

/**
 * Адресът на търсенето за стойност на ?ot=; null — няма такава (или е твърде дълга). Стойността
 * никога не се ползва като адрес: чете се с parseSearchFilters и се сглобява наново със
 * searchHref, затова води само към /tarsene с познатите филтри.
 */
export function searchBackHref(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length > SEARCH_BACK_MAX) return null;
  return searchHref(parseSearchFilters(Object.fromEntries(new URLSearchParams(value))));
}

/** Стойността на ?ot= за търсенето с тази заявка; "" — търсене без филтри. */
export function searchBackValue(query: string): string {
  const filters = parseSearchFilters(Object.fromEntries(new URLSearchParams(query)));
  return searchHref(filters).slice(routes.search.length + 1);
}

/** Добавя ?ot= към адрес на страница на фирма; без годна стойност адресът остава. */
export function withSearchBack(href: string, value: string | null | undefined): string {
  if (searchBackHref(value) === null) return href;
  const back = searchBackValue(value as string);
  if (back.length > SEARCH_BACK_MAX) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${new URLSearchParams({ [SEARCH_BACK_PARAM]: back }).toString()}`;
}

// steps: накъде водят трите прозореца на „Как работи“ — търсенето по градове и началото на
// планирането („Разглеждате“ води направо към routes.search).

/** „Търсене по град“, после по вид фирма. Без ?city= — градовете. */
export const searchByTown = `${routes.search}/po-grad`;
/** ?city=vsichki — видовете фирми без град („Всички градове“). */
export const ALL_TOWNS = "vsichki";

/** byTownHref() — градовете; byTownHref("varna") — видовете фирми за Варна. */
export function byTownHref(city?: string | null): string {
  return city ? `${searchByTown}?${new URLSearchParams({ city }).toString()}` : searchByTown;
}

/**
 * Откъде започва планирането: въпросите за сватбата (/zapochnete). Влезлия човек страницата сама
 * праща по-нататък — двойката към „Основни данни“, фирмата към „Моята фирма“ (mg/setup/signedIn.ts).
 */
export function planStartHref(): string {
  return setupPath;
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

// Поканата към другия от двойката (модул MG).

/** Страницата на връзката от поканата: /zaedno/<връзката>. Публична; адресът е и на сървъра (partner_tokens.py). */
export const invitationBasePath = "/zaedno";

export function invitationPath(link: string): string {
  return `${invitationBasePath}/${encodeURIComponent(link)}`;
}

/** Дали пътят (може и с ?…) е на страницата на поканата. */
export function isInvitationPath(path: string): boolean {
  return /^\/zaedno\/[^/]+\/?$/.test(path.split(/[?#]/)[0] ?? "");
}

/** Частта на „Моята сватба“ за поканата: стойностите на ?iztrivane= (потвърждения) и ?gotovo=. */
export const PARTNER_STEPS = { withdraw: "pokana", remove: "partnyor", leave: "napuskane" } as const;
export type PartnerStep = (typeof PARTNER_STEPS)[keyof typeof PARTNER_STEPS];
export const PARTNER_DONE = {
  invited: "pokaneno",
  invitedNoLetter: "pokaneno-bez-pismo",
  again: "pokaneno-pak",
  withdrawn: "ottegleno",
  removed: "premahnat",
  left: "napusnato",
  joined: "zaedno",
} as const;
export type PartnerDone = (typeof PARTNER_DONE)[keyof typeof PARTNER_DONE];
