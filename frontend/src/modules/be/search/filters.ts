import { t } from "@/i18n";
import type { CategoryOption, City } from "@/lib/api/types";
import { categoryOf, isCategoryKey, openCategories, type Category } from "@/lib/categories";
import { parseIsoDate } from "@/lib/format";
import { isModuleCode } from "@/lib/modules";
import { SEARCH_MAP_VIEW, type SearchFilters } from "@/lib/routes";

// Помощници на търсенето — без връзка със сървъра, за да се проверяват с проби.

/** Най-дългото име, което сървърът приема (q, max 80 знака). */
export const MAX_QUERY_LENGTH = 80;

/** Видът „Ресторанти“: само за него са филтрите по гости, куверт, градина и паркинг. */
export const VENUE_KIND = "venue";

/** Горните граници, които сървърът приема: seats до 100 000; price_to — до 10 цифри преди запетаята. */
export const MAX_SEATS = 100_000;
export const MAX_PRICE_TO = 9_999_999_999;

// „във“ пред град, който започва с „в“ или „ф“ (Варна, Велико Търново); иначе „в“.
// Буквите са записани с кодовете си, защото в кода не се пише на кирилица.
const VUV_LETTERS = /^[\u0412\u0432\u0424\u0444]/;

// Стари ключове от запазени връзки: минават тихо към днешния вид. Сървърът не ги приема.
const OLD_KINDS: ReadonlyMap<string, string> = new Map([["music", "dj"]]);

/** „Ресторанти във Варна“, „Фирми в София“. */
export function inCity(what: string, city: string): string {
  return t(VUV_LETTERS.test(city.trim()) ? "search.inCityV" : "search.inCity", { what, city });
}

/** Филтрите след проверката: всяко поле е стойност или null, страницата е от 1. */
export interface SearchQuery {
  city: string | null;
  category: string | null;
  q: string | null;
  free_on: string | null;
  page: number;
  /** Долните четири ги има само при вид „Ресторанти“ и само когато са попълнени. */
  seats?: string;
  price_to?: string;
  garden?: "1";
  parking?: "1";
  /** „Карта“ вместо списъка; не е филтър и не отсява нищо. */
  view?: typeof SEARCH_MAP_VIEW;
}

/** Числата, които човекът е написал, но сървърът не би приел — за да се покажат под полетата. */
export interface InvalidNumbers {
  seats?: string;
  price_to?: string;
}

export interface CleanFilters {
  /** Филтрите, които сървърът ще приеме. */
  filters: SearchQuery;
  /** Дали нещо от адреса е махнато, защото не е разпознато, и няма поле, под което да се обясни. */
  ignored: boolean;
  /** Сгрешените числа от филтрите за ресторанти (празно, когато всичко е наред). */
  invalid: InvalidNumbers;
}

/** Цяло положително число до горната граница, без водещи нули; иначе null. „1 000“ е 1000. */
function wholeNumber(raw: string, max: number): string | null {
  const digits = raw.replace(/\s/g, "");
  if (!/^\d+$/.test(digits)) return null;
  const value = Number(digits);
  return value >= 1 && value <= max ? String(value) : null;
}

/**
 * Чисти филтрите от адреса, за да не стигне до сървъра нещо, което той отказва:
 * непознат вид (сървърът дава 400), невалидна дата, твърде дълго име, непознат град
 * (когато списъкът с градовете е зареден). Затворен вид (когато отворените са
 * известни) се маха като непознат — сайтът не го показва и в заглавието. Старият
 * ключ от запазена връзка (OLD_KINDS) се сменя с новия, без да се брои за махнат.
 * Филтрите за ресторанти (seats, price_to, garden, parking) важат само при вид „Ресторанти“;
 * при друг вид или без вид отпадат тихо. Сгрешено число се връща само в invalid (не в ignored):
 * обяснява се под полето си.
 */
export function cleanFilters(
  raw: SearchFilters,
  knownCitySlugs: readonly string[] | null,
  openKinds: readonly string[] | null = null,
): CleanFilters {
  let ignored = false;
  let category = raw.category ?? null;
  if (category !== null) category = OLD_KINDS.get(category) ?? category;
  if (category !== null && (!isCategoryKey(category) || (openKinds !== null && !openKinds.includes(category)))) {
    category = null;
    ignored = true;
  }
  let freeOn = raw.free_on ?? null;
  if (freeOn !== null && parseIsoDate(freeOn) === null) {
    freeOn = null;
    ignored = true;
  }
  let city = raw.city ?? null;
  if (city !== null && knownCitySlugs !== null && !knownCitySlugs.includes(city)) {
    city = null;
    ignored = true;
  }
  const q = raw.q ? raw.q.slice(0, MAX_QUERY_LENGTH) : null;
  const page = typeof raw.page === "number" && Number.isInteger(raw.page) && raw.page > 1 ? raw.page : 1;
  const filters: SearchQuery = { city, category, q, free_on: freeOn, page };
  if (raw.view === SEARCH_MAP_VIEW) filters.view = SEARCH_MAP_VIEW;
  const invalid: InvalidNumbers = {};
  if (category === VENUE_KIND) {
    const limits = { seats: MAX_SEATS, price_to: MAX_PRICE_TO } as const;
    for (const key of ["seats", "price_to"] as const) {
      const typed = raw[key];
      if (!typed) continue;
      const value = wholeNumber(typed, limits[key]);
      if (value === null) {
        invalid[key] = typed;
      } else {
        filters[key] = value;
      }
    }
    for (const key of ["garden", "parking"] as const) {
      const typed = raw[key];
      if (typed === "1") filters[key] = "1";
      // „0“ и за сървъра значи „без значение“.
      else if (typed && typed !== "0") ignored = true;
    }
  }
  return { filters, ignored, invalid };
}

/** Дали има поне един филтър (без страницата). */
export function hasAnyFilter(filters: SearchFilters): boolean {
  return Boolean(filters.city || filters.category || filters.q || filters.free_on) || hasVenueFilter(filters);
}

/** Дали се търси по гости, куверт, градина или паркинг. */
export function hasVenueFilter(filters: SearchFilters): boolean {
  return Boolean(filters.seats || filters.price_to || filters.garden || filters.parking);
}

/** Името на града по slug; непознат → null. */
export function cityName(cities: readonly City[] | null, slug: string | null | undefined): string | null {
  if (!slug || !cities) return null;
  return cities.find((city) => city.slug === slug)?.name ?? null;
}

/** Заглавието на търсенето: „Ресторанти във Варна“, „Ресторанти“, „Фирми в София“ или „Търсене на фирми“. */
export function searchTitle(category: string | null | undefined, city: string | null): string {
  const kind = category && isCategoryKey(category) ? categoryOf(category).label : null;
  if (kind && city) return inCity(kind, city);
  if (kind) return kind;
  if (city) return inCity(t("search.firms"), city);
  return t("search.title");
}

/**
 * Отворените видове фирми от сървъра (GET /api/categories/) по неговия ред, с нашите
 * етикети и неговия модул. Затворените (is_open: false) ги няма. Непознатите ключове
 * стават „Други“ и не се повтарят. Без списък от сървъра — нашите отворени по начало.
 */
export function kindsFrom(options: readonly CategoryOption[] | null): Category[] {
  if (!options || options.length === 0) return openCategories();
  const seen = new Set<string>();
  const out: Category[] = [];
  for (const option of options) {
    if (option.is_open === false) continue;
    const category = categoryOf(option.value);
    if (seen.has(category.key)) continue;
    seen.add(category.key);
    const known = category.key === option.value && isModuleCode(option.module);
    out.push(known ? { ...category, module: option.module as Category["module"] } : category);
  }
  return out;
}

/** Разстоянието от сървъра (км, една десетична) на български: 2.3 → "2,3". */
export function formatKm(km: number | null | undefined): string | null {
  if (typeof km !== "number" || !Number.isFinite(km) || km < 0) return null;
  return km.toFixed(1).replace(".", ",");
}
