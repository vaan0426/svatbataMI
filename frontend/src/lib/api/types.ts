// Типовете на отговорите и заявките на сървъра — точно както ги дава Django API
// (картата е в api_map.json на стъпката). Пари: винаги низ като "1500.00", никога число.
// Дати: "ГГГГ-ММ-ДД"; час и дата: ISO в UTC. Фирмите са с цели числа (id), градовете — със slug.

/** Сума пари като низ от сървъра: "1500.00". */
export type Money = string;
/** Дата "ГГГГ-ММ-ДД". */
export type IsoDate = string;
/** Дата и час в ISO, UTC. */
export type IsoDateTime = string;

// ——— Общото ———

/** Отговорът с номерирани страници (по 20 на страница). */
export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** GET /api/status/ — винаги 200. */
export interface SiteStatus {
  /** Дали входът с пробния профил ще успее (POST /api/auth/demo-token/ ще даде ключове). */
  demo: boolean;
  /** Същото за пробния профил на ресторант ({ profile: "venue" }). По-стар сървър не го праща — тогава false. */
  demo_venue: boolean;
  /** Дали сървърът наистина праща писма (регистрация, нова парола). */
  mail: boolean;
}

/** GET / */
export interface ApiInfo {
  name: string;
  api: string;
  health: string;
}

// ——— Профил и вход ———

export type AccountKind = "personal" | "business";
export type AccountRole = "couple" | "venue" | "vendor" | "agency" | "admin" | "";

/** POST /api/auth/token/ и /api/auth/token/refresh/ и /api/auth/demo-token/ */
export interface TokenPair {
  access: string;
  refresh: string;
}

/** Тялото на POST /api/auth/register/ */
export interface RegisterInput {
  email: string;
  password: string;
  account_kind: AccountKind;
  /** Трябва да е true. */
  accept_terms: boolean;
  /** Подсказка за първия екран: "couple" за личен; "venue" | "vendor" | "agency" за фирма. */
  role?: Exclude<AccountRole, "admin" | "">;
  /** Точният вид фирма (ключ на вид), само за фирма. Когато е даден, сървърът сам прави от него role. */
  firm_kind?: string;
  first_name?: string;
  last_name?: string;
  phone?: string;
  /** Две главни латински букви, например "BG"; може и "". */
  country?: string;
  language?: string;
  /** Отговорите на въпросите за сватбата — само за личен профил. */
  wedding?: WeddingInput;
}

/** 201 от POST /api/auth/register/ (едно и също, дори имейлът да е зает). */
export interface RegisterResponse {
  detail: string;
  email: string;
}

/** Отговорите само с "detail" (на английски — не се показва на хората). */
export interface DetailResponse {
  detail: string;
}

/** 200 от POST /api/auth/verify-email/; wedding — само когато са чакали отговори. */
export interface VerifyEmailResponse extends DetailResponse {
  wedding?: "saved" | "kept" | "expired";
}

/** 200 от POST /api/auth/password-reset/confirm/; wedding — само когато е изхвърлила чакащи отговори. */
export interface PasswordResetConfirmResponse extends DetailResponse {
  wedding?: "expired";
}

/** Правата в една сватба, например "guests:write". */
export type WeddingRight =
  | "profile:read"
  | "profile:write"
  | "budget:read"
  | "budget:write"
  | "guests:read"
  | "guests:write"
  | "seating:read"
  | "seating:write"
  | "invitations:read"
  | "invitations:write"
  | "tasks:read"
  | "tasks:write"
  | "inquiries:read"
  | "inquiries:write";

export type FeatureMode = "off" | "read" | "full";

/** Една платена възможност: режим, граница (null = без граница) и колко е ползвано. */
export interface FeatureAccess {
  mode: FeatureMode;
  limit: number | null;
  used: number | null;
}

export type WeddingFeatureKey =
  | "budget_detailed"
  | "guest_details"
  | "invitations"
  | "seating"
  | "ai_hall_decor"
  | "ai_tryon"
  | "helpers";

export type BusinessFeatureKey = "ads_site" | "ads_external" | "client_manager" | "shop_products" | "industry_module";

export type PlanState = "none" | "provisional" | "active" | "read_only";

export interface WeddingPlan {
  /** "wedding_free" | "wedding_package" | null */
  code: string | null;
  state: PlanState;
  valid_until: IsoDateTime | null;
}

export type WeddingRole = "owner" | "partner" | "helper";

/** Една сватба в GET /api/auth/me/ */
export interface MeWedding {
  id: number;
  title: string;
  date: IsoDate | null;
  my_role: WeddingRole;
  rights: WeddingRight[];
  plan: WeddingPlan;
  features: Partial<Record<WeddingFeatureKey, FeatureAccess>> & Record<string, FeatureAccess>;
}

export interface BusinessEntitlement {
  code: string;
  state: string;
  valid_until: IsoDateTime | null;
}

/** Една фирма на профила в GET /api/auth/me/ */
export interface MeBusiness {
  id: number;
  name: string;
  /** Ключ на вида: "venue", "photo" … */
  category: string;
  /** Докъде е страницата: двойките виждат само одобрените (виж is_listed). */
  status: "draft" | "pending" | "approved" | "returned" | "hidden";
  my_role: "owner";
  /** Виждат ли я двойките сега: одобрена, във включен град и от показван вид. */
  is_listed: boolean;
  /** Нови име, град или адрес на одобрена фирма; сървър отпреди това не праща полето. */
  change_state?: "" | "waiting" | "returned";
  entitlements: BusinessEntitlement[];
  features: Partial<Record<BusinessFeatureKey, FeatureAccess>> & Record<string, FeatureAccess>;
  /** Засега винаги празно. */
  modules: string[];
}

/** Човекът в GET /api/auth/me/ */
export interface MeUser {
  id: number;
  email: string;
  names: { first_name: string; last_name: string };
  is_staff: boolean;
  email_verified: boolean;
  // Сървърът ги праща винаги (backend/apps/accounts/me.py, _user).
  account_kind: AccountKind;
  role: AccountRole;
  /** Видът фирма, казан при регистрацията; "" — не е казан. Само подсказка. */
  firm_kind: string;
  phone: string;
  country: string;
  language: string;
  /** Общият пробен профил — само за разглеждане (сървърът отказва всеки запис с код demo_read_only). */
  is_demo: boolean;
  /** Отговорите за сватбата в профила: чакат или вече са сватба (по-стар сървър не го праща). */
  wedding_answers?: "" | "waiting" | "saved";
}

/** GET /api/auth/me/ */
export interface MeResponse {
  user: MeUser;
  weddings: MeWedding[];
  businesses: MeBusiness[];
}

/** Полетата за PATCH/PUT /api/auth/me/ — всички по желание. */
export interface ProfileInput {
  first_name?: string;
  last_name?: string;
  phone?: string;
  /** Две главни латински букви или "". */
  country?: string;
  language?: string;
}

/** Отговорът на PATCH/PUT /api/auth/me/ */
export interface ProfileResponse {
  id: number;
  email: string;
  account_kind: AccountKind;
  role: AccountRole;
  firm_kind: string;
  first_name: string;
  last_name: string;
  phone: string;
  country: string;
  language: string;
}

// ——— Търсачката ———

/** GET /api/categories/ — етикетът е на английски; на сайта се ползва src/lib/categories.ts. */
export interface CategoryOption {
  value: string;
  /** Същото като value. */
  key: string;
  label: string;
  /** Съкращението на модула на вида: "MAG", "KET" …; посетителите не го виждат. */
  module: string;
  /** false — видът е затворен и не се показва никъде на сайта. */
  is_open: boolean;
}

/** Градът вътре във фирма. */
export interface CityRef {
  slug: string;
  name: string;
  name_en: string;
  country: string;
  latitude: number;
  longitude: number;
}

/** GET /api/cities/ */
export interface City extends CityRef {
  /** Одобрените фирми в града. */
  business_count: number;
}

export type PackageUnit = "event" | "hour" | "person" | "item";

/** Един ред от търсенето (GET /api/businesses/). */
export interface BusinessListItem {
  id: number;
  name: string;
  /** Ключ на вида: "venue", "photo" … */
  category: string;
  description: string;
  city: CityRef;
  address: string;
  latitude: number | null;
  longitude: number | null;
  /** "EUR" по подразбиране. */
  currency: string;
  price_from: Money | null;
  price_to: Money | null;
  phone: string;
  /** Адрес или "". */
  website: string;
  cover_photo: string | null;
  /** Само при търсене с lat/lon; иначе null. */
  distance_km: number | null;
  /** Примерна фирма (пробни данни): показва се надписът „Примерна фирма“. */
  is_demo: boolean;
  /** Фактите за един ресторант; null, когато няма нищо въведено. По-стар сървър не го праща. */
  venue_facts?: PublicVenueFacts | null;
  /** Има ли видима услуга с цена. По-стар сървър не го праща. */
  has_service_price?: boolean;
}

/** Каквото търсачката знае за залите и менютата на един ресторант (venue_facts). */
export interface PublicVenueFacts {
  /** Местата в най-малката и в най-голямата подредба на масите. */
  seats_min: number | null;
  seats_max: number | null;
  /** Най-ниският куверт (меню за един възрастен гост), във валутата на фирмата. */
  price_per_person_from: Money | null;
  has_garden: boolean;
  has_parking: boolean;
}

export interface BusinessPhoto {
  id: number;
  image_url: string;
  caption: string;
}

export interface BusinessPackage {
  id: number;
  name: string;
  description: string;
  /** null — „при запитване“: без цена и без мярка. Такава услуга не участва в суми и сравнения. */
  price: Money | null;
  unit: PackageUnit | "";
}

/** Докъде работи фирмата: само в своя град, в избрани градове или в цяла България. */
export type CoverageScope = "town" | "towns" | "country";

export interface CoverageTown {
  slug: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface FirmCoverage {
  scope: CoverageScope;
  /** Градовете от обхвата; своят град на фирмата е първи. */
  towns: CoverageTown[];
}

/** GET /api/businesses/<id>/ */
export interface BusinessDetail extends BusinessListItem {
  photos: BusinessPhoto[];
  packages: BusinessPackage[];
  /** null — видът не пътува (ресторант, зала); по-стар сървър не го праща. */
  coverage?: FirmCoverage | null;
}

/** Отговорът на търсенето; visiting_count — колко от намерените идват от друг град. */
export type SearchResults = Paginated<BusinessListItem> & { visiting_count?: number };

/** Филтрите на GET /api/businesses/ */
export interface BusinessSearchParams {
  q?: string | null;
  city?: string | null;
  category?: string | null;
  free_on?: IsoDate | null;
  lat?: number | null;
  lon?: number | null;
  radius_km?: number | null;
  page?: number | null;
  /** Само ресторанти с място за толкова гости. */
  seats?: string | number | null;
  /** Само ресторанти с куверт до толкова. */
  price_to?: string | number | null;
  /** "1" — с city: и фирмите, които идват в града отдругаде. Не е в адреса на страницата. */
  visiting?: "1" | null;
  /** "1" — само с градина. */
  garden?: string | null;
  /** "1" — само с паркинг. */
  parking?: string | null;
}

// ——— Сватбата (MG) ———

/** Сватба от GET/POST/PATCH /api/weddings/. Полетата за бюджета липсват за хора без право. */
export interface Wedding {
  id: number;
  title: string;
  date: IsoDate | null;
  country: string;
  /** slug на града или null */
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  expected_guests: number;
  currency: string;
  budget_total?: Money | null;
  reserve_percent?: Money;
  venue: number | null;
  layout: number | null;
  menu: number | null;
  venue_paid?: Money;
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
  // Линия „setup-basics“: „кога“ и „от – до“ (по-стар сървър не ги праща).
  /** Известен е само месецът: date е последният му ден, а не избран ден. */
  date_month_only?: boolean;
  /** Още няма една дата: какви са вариантите; "" — датата е ясна или нищо не е казано. */
  date_form?: "" | "dates" | "period" | "seasons";
  /** Дните ("2027-06-12") или сезоните ("2027-summer"). */
  date_choices?: string[];
  date_from?: IsoDate | null;
  date_to?: IsoDate | null;
  /** Долното число на гостите; горното е expected_guests. */
  guests_from?: number | null;
  /** Долният край на бюджета; горният е budget_total. Липсва за хора без право. */
  budget_from?: Money | null;
  /** Колко възможни дни приема сървърът. */
  date_choices_max?: number;
}

/** Полетата за създаване (POST); title е задължително. */
export interface WeddingInput {
  title: string;
  date?: IsoDate | null;
  country?: string;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  expected_guests?: number;
  currency?: string;
  budget_total?: Money | number | null;
  reserve_percent?: Money | number;
  venue?: number | null;
  layout?: number | null;
  menu?: number | null;
  venue_paid?: Money | number;
  // Линия „setup-basics“.
  date_month_only?: boolean;
  date_form?: "" | "dates" | "period" | "seasons";
  date_choices?: string[];
  date_from?: IsoDate | null;
  date_to?: IsoDate | null;
  guests_from?: number | null;
  budget_from?: Money | number | null;
}

/** GET /api/weddings/<id>/budget/ — сметнато от сървъра, само за четене. */
export interface WeddingBudget {
  currency: string;
  guest_count: number;
  food: Money;
  hall: Money;
  services: Money;
  reserve: Money;
  total: Money;
  paid: Money;
  remaining: Money;
  budget_total: Money | null;
  over_budget: boolean;
  /** Залата не е сметната: ресторантът казва сумите ѝ при запитване. */
  hall_on_request: boolean;
  /** Бюджетът без общото; под нула — над него; null — без бюджет. По-стар сървър не праща тези четири. */
  budget_left?: Money | null;
  /** „Услуги“, разделени на договорени суми и само планувани. */
  services_agreed?: Money;
  services_planned?: Money;
  /** „Услуги“ по видове фирми, по реда на сървъра; само видове с ред. */
  groups?: BudgetGroup[];
  // Линия „setup-basics“: долният край на бюджета, само за показване.
  budget_from?: Money | null;
}

export interface BudgetGroup {
  category: string;
  amount: Money;
}

// ——— Двойката на деня (началната страница) ———

/** Двойка, която се жени днес и е съгласна да я покажем. Сървърът още не дава такива. */
export interface CoupleOfTheDay {
  id: number;
  first_name: string;
  second_name: string;
  date: IsoDate;
  city: string;
  /** Мястото, например ресторантът — ако двойката го е посочила. */
  place?: string | null;
  /** Адресите на една до три снимки; първата е голямата. */
  photos: string[];
  /** Сайтът на сватбата; без него няма бутон към сайт. */
  site_url?: string | null;
}

// ——— Кодовете на отказите (поле "code" в отговора) ———

export type ApiErrorCode =
  | "unreachable"
  | "token_not_valid"
  | "no_active_account"
  | "email_not_verified"
  | "personal_account_required"
  | "active_wedding_exists"
  | "needs_staff"
  | "feature_locked"
  | "limit_reached";
