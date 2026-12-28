import { cache } from "react";

import { getCategories, getCities, searchBusinesses, type ApiResult } from "@/lib/api";
import type { BusinessListItem, City, Paginated } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import type { SearchFilters } from "@/lib/routes";

import { cleanFilters, kindsFrom, type CleanFilters, type SearchQuery } from "./filters";

// Градовете и видовете фирми от сървъра — за формите за търсене, заглавията и началната
// страница. Една заявка на отваряне (cache); сървърът ги пази 300 секунди.

export interface SearchLists {
  /** null — списъкът с градовете не се зареди (формата пак работи, без град). */
  cities: City[] | null;
  /** Видовете от сървъра; без отговор — нашият списък (ключовете са едни и същи). */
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

function searchFor(filters: SearchQuery): Promise<ApiResult<Paginated<BusinessListItem>>> {
  return searchBusinesses({
    city: filters.city,
    category: filters.category,
    q: filters.q,
    free_on: filters.free_on,
    page: filters.page,
  });
}

export interface SearchPageData extends CleanFilters {
  lists: SearchLists;
  result: ApiResult<Paginated<BusinessListItem>>;
}

/**
 * Данните на търсенето. Търсенето тръгва заедно със списъците (не след тях), за да не
 * чака заспалият сървър два пъти поред. Градът от адреса се проверява срещу списъка
 * после; само ако се окаже непознат, търсенето се прави още веднъж без него.
 */
export async function loadSearchPage(raw: SearchFilters): Promise<SearchPageData> {
  const early = cleanFilters(raw, null).filters;
  const [lists, earlyResult] = await Promise.all([loadSearchLists(), searchFor(early)]);
  const { filters, ignored } = cleanFilters(raw, lists.cities ? lists.cities.map((city) => city.slug) : null);
  const result = filters.city === early.city ? earlyResult : await searchFor(filters);
  return { lists, filters, ignored, result };
}
