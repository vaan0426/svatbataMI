import { cache } from "react";

import { getCategories, getCities, searchBusinesses, type ApiResult } from "@/lib/api";
import type { City, SearchResults } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import type { SearchFilters } from "@/lib/routes";

import { cleanFilters, kindsFrom, type CleanFilters, type SearchQuery } from "./filters";

// Градовете и видовете фирми от сървъра — за формите за търсене, заглавията и началната
// страница. Една заявка на отваряне (cache); сървърът ги пази 300 секунди.

export interface SearchLists {
  /** null — списъкът с градовете не се зареди (формата пак работи, без град). */
  cities: City[] | null;
  /** Отворените видове от сървъра; без отговор — нашите отворени по начало. */
  kinds: Category[];
  /** Дали видовете дойдоха от сървъра. */
  kindsFromServer: boolean;
}

export const loadSearchLists = cache(async (): Promise<SearchLists> => {
  const [cities, categories] = await Promise.all([getCities(), getCategories()]);
  return {
    cities: cities.ok ? cities.data : null,
    kinds: kindsFrom(categories.ok ? categories.data : null),
    kindsFromServer: categories.ok,
  };
});

function searchFor(filters: SearchQuery): Promise<ApiResult<SearchResults>> {
  return searchBusinesses({
    city: filters.city,
    category: filters.category,
    q: filters.q,
    free_on: filters.free_on,
    // „Карта“ показва всички намерени наведнъж: от списъка трябва само колко са.
    page: filters.view ? 1 : filters.page,
    seats: filters.seats,
    price_to: filters.price_to,
    garden: filters.garden,
    parking: filters.parking,
    // С град: и фирмите, които идват в него отдругаде.
    visiting: filters.city ? "1" : undefined,
  });
}

export interface SearchPageData extends CleanFilters {
  lists: SearchLists;
  result: ApiResult<SearchResults>;
}

/**
 * Данните на търсенето. Търсенето тръгва заедно със списъците (не след тях), за да не
 * чака заспалият сървър два пъти поред. Градът и видът от адреса се проверяват срещу
 * списъците после; само ако градът е непознат или видът е затворен, търсенето се
 * прави още веднъж без тях.
 */
export async function loadSearchPage(raw: SearchFilters): Promise<SearchPageData> {
  const early = cleanFilters(raw, null).filters;
  const [lists, earlyResult] = await Promise.all([loadSearchLists(), searchFor(early)]);
  const { filters, ignored, invalid } = cleanFilters(
    raw,
    lists.cities ? lists.cities.map((city) => city.slug) : null,
    lists.kinds.map((kind) => kind.key),
  );
  const unchanged = filters.city === early.city && filters.category === early.category;
  const result = unchanged ? earlyResult : await searchFor(filters);
  return { lists, filters, ignored, invalid, result };
}
