// Ядрото на връзката със сървъра: сглобява адреса и заглавките, мери времето и
// превръща всеки отговор в ApiResult. Никога не хвърля грешка при отказ от сървъра.
// Този файл не чете бисквитки и заглавки на посетителя — те идват отвън
// (src/lib/api/index.ts за страниците, src/proxy.ts за подновяването на входа).

/** Успех: { ok: true, data } */
export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

/** Отказ. status 0 + code "unreachable" = няма връзка или изтече времето. */
export interface ApiFailure {
  ok: false;
  status: number;
  code?: string;
  fieldErrors?: Record<string, string[]>;
  detail?: string;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

/** Как да се пази отговорът: "static" — 300 s (градове, видове); "listing" — 60 s (търсене, фирма); "none" — без пазене. */
export type CacheMode = "static" | "listing" | "none";

export const REVALIDATE_SECONDS: Record<Exclude<CacheMode, "none">, number> = {
  static: 300,
  listing: 60,
};

/**
 * Етикетът на пазените четения за една фирма (страницата ѝ и условията на ресторант). След запис
 * действието на сайта ги обявява за стари с updateTag и следващото отваряне чете наново.
 */
export const firmTag = (business: number): string => `firm-${business}`;

export const READ_TIMEOUT_MS = 25_000;
export const WRITE_TIMEOUT_MS = 20_000;

/** Пътищата без наклонена черта накрая (не са под /api/). */
const RAW_PATHS = new Set(["/", "/healthz"]);

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type QueryValue = string | number | boolean | null | undefined;

export interface ApiRequest {
  method?: HttpMethod;
  /** Пътят на сървъра, например "/api/cities/". Наклонената черта накрая се добавя, ако липсва. */
  path: string;
  query?: Record<string, QueryValue>;
  /** Тялото — изпраща се като JSON. */
  body?: unknown;
  /** Ключът за достъп (access). С него отговорът никога не се пази. */
  token?: string | null;
  cache?: CacheMode;
  /** Етикети на пазения отговор, по които се обявява за стар преди срока си. */
  tags?: string[];
  /** Адресът (IP) на посетителя — изпраща се само заедно с ключа на сайта. */
  clientIp?: string | null;
  timeoutMs?: number;
}

export interface ApiConfig {
  /** Адресът на сървъра без наклонена черта накрая. */
  origin: string;
  /** FRONTEND_PROXY_KEY; празно — не се изпраща. */
  proxyKey?: string;
  /** За пробите. */
  fetchImpl?: typeof fetch;
}

/** Пътят винаги завършва с "/" (Django го иска), освен "/" и "/healthz". */
export function normalizePath(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (RAW_PATHS.has(clean)) return clean;
  return clean.endsWith("/") ? clean : `${clean}/`;
}

export function buildUrl(origin: string, path: string, query?: Record<string, QueryValue>): string {
  const url = new URL(normalizePath(path), `${origin.replace(/\/+$/, "")}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

/** Проверява дали низът прилича на IP адрес (v4 или v6) — иначе не се изпраща. */
export function isPlausibleIp(value: string): boolean {
  if (value.length > 45) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    return value.split(".").every((part) => Number(part) <= 255);
  }
  return /^[0-9a-fA-F:.]+$/.test(value) && value.includes(":");
}

let warnedMissingTrustedHeader = false;

/** Само за пробите: връща предупреждението за липсваща заглавка в начално състояние. */
export function resetTrustedHeaderWarning(): void {
  warnedMissingTrustedHeader = false;
}

/**
 * Адресът на посетителя; null, ако не се знае.
 *
 * trustedHeader (настройката CLIENT_IP_HEADER) е заглавката, в която хостингът слага адреса и
 * която посетителят не може да подмени — тя се чете първа. Нужна е там, където хостингът
 * препраща x-forwarded-for от посетителя, без да го чисти (Render): първият адрес в него
 * може да е измислен и броенето на опитите по посетител би се заобикаляло.
 * Без нея (или ако я няма в заявката): първият от x-forwarded-for, иначе x-real-ip —
 * вярно там, където хостингът сам пише x-forwarded-for (Vercel).
 */
export function visitorIpFrom(headers: Pick<Headers, "get">, trustedHeader = ""): string | null {
  if (trustedHeader) {
    const trusted = headers.get(trustedHeader)?.trim();
    if (trusted && isPlausibleIp(trusted)) return trusted;
    if (!warnedMissingTrustedHeader) {
      warnedMissingTrustedHeader = true;
      console.warn(
        `CLIENT_IP_HEADER is "${trustedHeader}", but a request came without it; falling back to x-forwarded-for.`,
      );
    }
  }
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first && isPlausibleIp(first)) return first;
  const real = headers.get("x-real-ip")?.trim();
  if (real && isPlausibleIp(real)) return real;
  return null;
}

export function buildHeaders(config: ApiConfig, request: ApiRequest): Headers {
  // Заглавките се сглобяват наново — нищо от заявката на посетителя не се препраща.
  const headers = new Headers({ Accept: "application/json", "Accept-Language": "bg" });
  if (request.body !== undefined) headers.set("Content-Type", "application/json");
  if (request.token) headers.set("Authorization", `Bearer ${request.token}`);
  const key = config.proxyKey?.trim();
  if (key) {
    headers.set("X-Frontend-Key", key);
    if (request.clientIp && isPlausibleIp(request.clientIp)) headers.set("X-Client-IP", request.clientIp);
  }
  return headers;
}

type NextFetchInit = RequestInit & { next?: { revalidate?: number | false; tags?: string[] } };

/** Пазенето според вида заявка: с ключ за достъп или запис — никога. */
export function cacheInit(request: ApiRequest): Pick<NextFetchInit, "cache" | "next"> {
  const method = request.method ?? "GET";
  const mode = request.cache ?? "none";
  if (request.token || method !== "GET" || mode === "none") return { cache: "no-store" };
  const revalidate = REVALIDATE_SECONDS[mode];
  return { next: request.tags ? { revalidate, tags: request.tags } : { revalidate } };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Превръща тялото на отказа в ApiFailure: code, detail и грешките по полета. */
export function toFailure(status: number, body: unknown): ApiFailure {
  const failure: ApiFailure = { ok: false, status };
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    if (isStringArray(body) && body.length > 0) failure.fieldErrors = { non_field_errors: body };
    return failure;
  }
  const record = body as Record<string, unknown>;
  if (typeof record.code === "string") failure.code = record.code;
  if (typeof record.detail === "string") failure.detail = record.detail;
  const fieldErrors: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "code" || key === "detail" || key === "messages") continue;
    if (isStringArray(value)) fieldErrors[key] = value;
    else if (typeof value === "string") fieldErrors[key] = [value];
  }
  if (Object.keys(fieldErrors).length > 0) failure.fieldErrors = fieldErrors;
  return failure;
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** Една заявка към сървъра. Отговор 2xx → { ok: true, data }; всичко друго → ApiFailure. */
export async function apiRequest<T>(config: ApiConfig, request: ApiRequest): Promise<ApiResult<T>> {
  const method = request.method ?? "GET";
  const timeoutMs = request.timeoutMs ?? (method === "GET" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const doFetch = config.fetchImpl ?? fetch;
  try {
    const init: NextFetchInit = {
      method,
      headers: buildHeaders(config, request),
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: controller.signal,
      redirect: "manual",
      ...cacheInit(request),
    };
    const response = await doFetch(buildUrl(config.origin, request.path, request.query), init);
    const body = await readBody(response);
    if (response.status >= 200 && response.status < 300) {
      return { ok: true, data: body as T };
    }
    return toFailure(response.status, body);
  } catch {
    return { ok: false, status: 0, code: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}
