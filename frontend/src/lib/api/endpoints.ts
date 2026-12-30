import "server-only";

import { api } from "./client";
import { firmTag, type ApiResult } from "./core";
import type {
  SearchResults,
  ApiInfo,
  BusinessDetail,
  BusinessSearchParams,
  CategoryOption,
  City,
  CoupleOfTheDay,
  DetailResponse,
  MeResponse,
  Paginated,
  PasswordResetConfirmResponse,
  ProfileInput,
  ProfileResponse,
  RegisterInput,
  RegisterResponse,
  SiteStatus,
  TokenPair,
  VerifyEmailResponse,
  Wedding,
  WeddingBudget,
  WeddingInput,
} from "./types";

// По една функция за всеки адрес на сървъра. Всички връщат ApiResult и не хвърлят.
// Функциите с token искат ключа за достъп (access) — вземете го с getAccessToken()
// от "@/lib/session". Пътищата завършват с "/" (освен /healthz).

// ——— Общото ———

/** GET / — името на услугата. */
export function getApiInfo(): Promise<ApiResult<ApiInfo>> {
  return api<ApiInfo>({ path: "/" });
}

/** GET /healthz — евтино „събуждане“ на безплатния сървър. Отговорът е текстът "ok". */
export function pingServer(): Promise<ApiResult<string>> {
  return api<string>({ path: "/healthz", timeoutMs: 60_000 });
}

// ——— Вход и профил (BE) ———

/** POST /api/auth/register/ — регистрация; не влиза в профила. Отговорът е един и същ и за зает имейл. */
export function register(input: RegisterInput): Promise<ApiResult<RegisterResponse>> {
  return api<RegisterResponse>({ method: "POST", path: "/api/auth/register/", body: input });
}

/** POST /api/auth/token/ — вход с имейл и парола. Връща само ключовете. */
export function obtainTokens(credentials: { email: string; password: string }): Promise<ApiResult<TokenPair>> {
  return api<TokenPair>({ method: "POST", path: "/api/auth/token/", body: credentials });
}

/** POST /api/auth/token/refresh/ — нови ключове; старият refresh спира да важи. */
export function refreshTokens(refresh: string): Promise<ApiResult<TokenPair>> {
  return api<TokenPair>({ method: "POST", path: "/api/auth/token/refresh/", body: { refresh } });
}

/** POST /api/auth/logout-all/ — изход от всички устройства (204, празно тяло). */
export function logoutEverywhere(token: string): Promise<ApiResult<null>> {
  return api<null>({ method: "POST", path: "/api/auth/logout-all/", token });
}

/** POST /api/auth/verify-email/ — потвърждава имейла: token от адреса + паролата. Не влиза в профила. */
export function verifyEmail(input: { token: string; password: string }): Promise<ApiResult<VerifyEmailResponse>> {
  return api<VerifyEmailResponse>({ method: "POST", path: "/api/auth/verify-email/", body: input });
}

/** POST /api/auth/verify-email/resend/ — праща писмото пак (винаги 200 за истински имейл). */
export function resendVerification(email: string): Promise<ApiResult<DetailResponse>> {
  return api<DetailResponse>({ method: "POST", path: "/api/auth/verify-email/resend/", body: { email } });
}

/** POST /api/auth/password-reset/ — писмо за нова парола (винаги 200). */
export function requestPasswordReset(email: string): Promise<ApiResult<DetailResponse>> {
  return api<DetailResponse>({ method: "POST", path: "/api/auth/password-reset/", body: { email } });
}

/** POST /api/auth/password-reset/confirm/ — новата парола; излиза от всички устройства. */
export function confirmPasswordReset(input: { token: string; password: string }): Promise<ApiResult<PasswordResetConfirmResponse>> {
  return api<PasswordResetConfirmResponse>({ method: "POST", path: "/api/auth/password-reset/confirm/", body: input });
}

/** GET /api/auth/me/ — кой съм аз: човекът, сватбите и фирмите му. */
export function getMe(token: string): Promise<ApiResult<MeResponse>> {
  return api<MeResponse>({ path: "/api/auth/me/", token });
}

/** PATCH /api/auth/me/ — сменя само изпратените полета. */
export function updateProfile(token: string, input: ProfileInput): Promise<ApiResult<ProfileResponse>> {
  return api<ProfileResponse>({ method: "PATCH", path: "/api/auth/me/", token, body: input });
}

/** PUT /api/auth/me/ — същото като PATCH (всички полета може да са празни). */
export function replaceProfile(token: string, input: Required<ProfileInput>): Promise<ApiResult<ProfileResponse>> {
  return api<ProfileResponse>({ method: "PUT", path: "/api/auth/me/", token, body: input });
}

/** POST /api/auth/demo-token/ — ключовете на пробния профил (404, когато не е включен). */
export function obtainDemoTokens(): Promise<ApiResult<TokenPair>> {
  return api<TokenPair>({ method: "POST", path: "/api/auth/demo-token/" });
}

/** POST /api/auth/demo-token/ с { profile: "venue" } — ключовете на пробния профил на ресторант. */
export function obtainDemoVenueTokens(): Promise<ApiResult<TokenPair>> {
  return api<TokenPair>({ method: "POST", path: "/api/auth/demo-token/", body: { profile: "venue" } });
}

/** Какво приемаме, когато сървърът не отговори: без пробен профил, писмата — включени. */
export const SITE_STATUS_FALLBACK: Readonly<SiteStatus> = { demo: false, demo_venue: false, mail: true };

/**
 * GET /api/status/ — какво предлага сървърът: пробните профили (demo — на двойка,
 * demo_venue — на ресторант) и писмата (mail).
 * Отговорът се пази 60 s и е общ за всички посетители (затова без адреса на посетителя).
 * При грешка или непознат отговор — SITE_STATUS_FALLBACK: бутоните за пробните профили
 * не се показват, а бележката „писмата не са включени“ — също не.
 */
export async function getSiteStatus(): Promise<SiteStatus> {
  const result = await api<unknown>({ path: "/api/status/", cache: "listing" });
  if (!result.ok || typeof result.data !== "object" || result.data === null) return { ...SITE_STATUS_FALLBACK };
  const data = result.data as Record<string, unknown>;
  if (typeof data.demo !== "boolean" || typeof data.mail !== "boolean") return { ...SITE_STATUS_FALLBACK };
  // demo_venue липсва при по-стар сървър: това значи само „няма такъв бутон“.
  return { demo: data.demo, demo_venue: data.demo_venue === true, mail: data.mail };
}

// ——— Двойката на деня (BE) ———

/**
 * Двойките, които се женят днес, за горната част на началната страница.
 * Днес връща празен списък, БЕЗ да пита сървъра: никоя двойка още не може да се включи.
 * Адресът на сървъра идва с възможността „сайт на сватбата“ — тогава тук влиза заявка с
 * cache: "listing" (обща за всички посетители), а при грешка пак се връща празен списък.
 */
export async function getCouplesOfTheDay(): Promise<CoupleOfTheDay[]> {
  return [];
}

// ——— Търсачката (BE) ———

/** GET /api/categories/ — ключовете на видовете фирми (етикетите на сайта са в src/lib/categories.ts). */
export function getCategories(options: { timeoutMs?: number } = {}): Promise<ApiResult<CategoryOption[]>> {
  return api<CategoryOption[]>({ path: "/api/categories/", cache: "static", timeoutMs: options.timeoutMs });
}

/** GET /api/cities/ — включените градове с броя одобрени фирми. */
export function getCities(): Promise<ApiResult<City[]>> {
  return api<City[]>({ path: "/api/cities/", cache: "static" });
}

/** GET /api/businesses/ — търсене на фирми, по 20 на страница. */
export function searchBusinesses(params: BusinessSearchParams = {}): Promise<ApiResult<SearchResults>> {
  return api<SearchResults>({
    path: "/api/businesses/",
    query: {
      q: params.q,
      city: params.city,
      category: params.category,
      free_on: params.free_on,
      lat: params.lat,
      lon: params.lon,
      radius_km: params.radius_km,
      page: params.page && params.page > 1 ? params.page : undefined,
      seats: params.seats,
      price_to: params.price_to,
      garden: params.garden,
      parking: params.parking,
      visiting: params.visiting,
    },
    cache: "listing",
  });
}

/** GET /api/businesses/<id>/ — страницата на фирма (404 за непозната или неодобрена). */
export function getBusiness(id: number): Promise<ApiResult<BusinessDetail>> {
  return api<BusinessDetail>({
    path: `/api/businesses/${encodeURIComponent(String(id))}/`,
    cache: "listing",
    tags: [firmTag(id)],
  });
}

// ——— Сватбата (MG) ———

/** GET /api/weddings/ — сватбите, в които човекът е собственик или поканен. */
export function listWeddings(token: string, page?: number): Promise<ApiResult<Paginated<Wedding>>> {
  return api<Paginated<Wedding>>({ path: "/api/weddings/", token, query: { page: page && page > 1 ? page : undefined } });
}

/** POST /api/weddings/ — нова сватба (само личен профил с потвърден имейл). */
export function createWedding(token: string, input: WeddingInput): Promise<ApiResult<Wedding>> {
  return api<Wedding>({ method: "POST", path: "/api/weddings/", token, body: input });
}

/** GET /api/weddings/<id>/ */
export function getWedding(token: string, id: number): Promise<ApiResult<Wedding>> {
  return api<Wedding>({ path: `/api/weddings/${encodeURIComponent(String(id))}/`, token });
}

/** PATCH /api/weddings/<id>/ — сменя само изпратените полета. */
export function updateWedding(token: string, id: number, input: Partial<WeddingInput>): Promise<ApiResult<Wedding>> {
  return api<Wedding>({ method: "PATCH", path: `/api/weddings/${encodeURIComponent(String(id))}/`, token, body: input });
}

/** PUT /api/weddings/<id>/ — като PATCH, но title е задължително. */
export function replaceWedding(token: string, id: number, input: WeddingInput): Promise<ApiResult<Wedding>> {
  return api<Wedding>({ method: "PUT", path: `/api/weddings/${encodeURIComponent(String(id))}/`, token, body: input });
}

/** DELETE /api/weddings/<id>/ — само собственикът (204). */
export function deleteWedding(token: string, id: number): Promise<ApiResult<null>> {
  return api<null>({ method: "DELETE", path: `/api/weddings/${encodeURIComponent(String(id))}/`, token });
}

/** GET /api/weddings/<id>/budget/ — сметката, сметната от сървъра (само собственик и партньор). */
export function getWeddingBudget(token: string, id: number): Promise<ApiResult<WeddingBudget>> {
  return api<WeddingBudget>({ path: `/api/weddings/${encodeURIComponent(String(id))}/budget/`, token });
}
