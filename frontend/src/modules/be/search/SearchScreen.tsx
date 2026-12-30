import type { ReactNode } from "react";

import { tn, t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getMapPoints, loadInquiryLimits } from "@/lib/api";
import { searchHref, searchResultId, type SearchFilters } from "@/lib/routes";
import { Container, DemoNotice, EmptyState, PageHeader, pageCount } from "@/ui";

import { FavouritesLink } from "../favourites/FavouritesLink";
import { Heart } from "../favourites/Heart";
import { loadHearts } from "../favourites/hearts";
import { HeartsProvider } from "../favourites/HeartsProvider";
import {
  ChoiceBar,
  ChoiceKeepingError,
  ChoiceKeepingLink,
  ChoicePagination,
  TaskSearchNote,
} from "../inquiries/SearchChoice";

import { placeAll } from "../map/points";
import { SearchMap } from "../map/SearchMap";

import { cityName, cleanFilters, hasAnyFilter, hasVenueFilter, searchTitle, VENUE_KIND } from "./filters";
import { FirmCard } from "./FirmCard";
import { loadSearchLists, loadSearchPage } from "./lists";
import { IgnoredFiltersNotice, SearchFiltersForm } from "./SearchFiltersForm";
import { VisitingCount, VisitingHead } from "./visiting";
import { ViewSwitch } from "./ViewSwitch";

// Търсенето на фирми (/tarsene): филтри, бройка, карти и страници — всичко на сървъра.
// Сървърът спи или не отговаря → спокоен текст и „Опитайте пак“.

/** Заглавието за раздела на браузъра и за h1 — същото. */
export async function searchPageTitle(raw: SearchFilters): Promise<string> {
  const { cities, kinds } = await loadSearchLists();
  const { filters } = cleanFilters(
    raw,
    cities ? cities.map((c) => c.slug) : null,
    kinds.map((kind) => kind.key),
  );
  return searchTitle(filters.category, cityName(cities, filters.city));
}

export async function SearchScreen({ raw }: { raw: SearchFilters }) {
  // Не се чака: резултатите излизат веднага, а сърцата ги настигат (само за влязъл човек).
  const hearts = loadHearts();
  const {
    lists: { cities, kinds },
    filters,
    ignored,
    invalid,
    result,
  } = await loadSearchPage(raw);
  const title = searchTitle(filters.category, cityName(cities, filters.city));
  // Границата за едно запитване е обща за всички — нищо лично не влиза в тази страница.
  const { firms_per_inquiry: choiceMax } = await loadInquiryLimits();

  let body: ReactNode;
  // The kinds a person can see right now: the cards of the list or the firms on the map.
  let kindsShown: string[] = result.ok ? result.data.results.map((firm) => firm.category) : [];
  if (!result.ok && result.status === 404 && filters.page > 1) {
    // Страница извън обхвата — сървърът отговаря с 404.
    body = (
      <EmptyState
        title={t("search.pageMissing.title")}
        action={
          <ChoiceKeepingLink href={searchHref({ ...filters, page: 1 })}>{t("search.pageMissing.action")}</ChoiceKeepingLink>
        }
      >
        {t("search.pageMissing.text")}
      </EmptyState>
    );
  } else if (!result.ok) {
    body = <ChoiceKeepingError retryHref={searchHref(filters)}>{errorMessage(result, "search")}</ChoiceKeepingError>;
  } else if (result.data.results.length === 0) {
    const filtered = hasAnyFilter(filters);
    const restaurants = filters.category === VENUE_KIND;
    let emptyTitle = filtered ? t("search.empty.filteredTitle") : t("search.empty.title");
    let emptyText = filtered ? t("search.empty.filteredText") : t("search.empty.text");
    if (restaurants) {
      emptyTitle = t("search.empty.venueTitle");
      emptyText = hasVenueFilter(filters) ? t("search.empty.venueFactsText") : t("search.empty.venueText");
    }
    body = (
      <EmptyState
        title={emptyTitle}
        action={
          filtered ? (
            <ChoiceKeepingLink href={searchHref({ view: filters.view })} variant="quiet">
              {t("search.filters.clear")}
            </ChoiceKeepingLink>
          ) : undefined
        }
      >
        {emptyText}
      </EmptyState>
    );
  } else if (filters.view) {
    const points = await getMapPoints({ ...filters, visiting: filters.city ? "1" : undefined });
    kindsShown = points.ok ? placeAll(points.data).firms.map((firm) => firm.category) : [];
    body = (
      <SearchMap
        filters={filters}
        total={result.data.count}
        visiting={result.data.visiting_count}
        points={points}
        choiceMax={choiceMax}
      />
    );
  } else {
    const { count, results, visiting_count: visiting = 0 } = result.data;
    // Местните и гостуващите идват вече подредени от сървъра: местните са първи.
    const away = visiting > 0 ? results.filter((firm) => firm.city.slug !== filters.city) : [];
    const local = results.filter((firm) => !away.includes(firm));
    const town = cityName(cities, filters.city);
    const cards = (firms: typeof results) => (
      <ul className="flex flex-col gap-4">
        {firms.map((firm) => (
          <li key={firm.id} id={searchResultId(firm.id)} className="scroll-mt-4">
            <FirmCard
              firm={firm}
              freeOn={filters.free_on}
              choiceMax={choiceMax}
              visitingFrom={away.includes(firm) ? firm.city.name : undefined}
              footer={<Heart firm={firm.id} name={firm.name} />}
            />
          </li>
        ))}
      </ul>
    );
    body = (
      <>
        {results.some((firm) => firm.is_demo) ? <DemoNotice /> : null}
        <p className="text-16 font-bold" aria-live="polite">
          {tn("search.total", count)}
        </p>
        {visiting > 0 && town ? <VisitingCount town={town} total={count} visiting={visiting} /> : null}
        {local.length > 0 ? cards(local) : null}
        {away.length > 0 ? (
          <section aria-labelledby="search-visiting" className="flex flex-col gap-3">
            <VisitingHead id="search-visiting" />
            {cards(away)}
          </section>
        ) : null}
        <ChoicePagination filters={filters} page={filters.page} totalPages={pageCount(count)} className="pt-2" />
      </>
    );
  }

  return (
    <Container className="pb-12">
      <PageHeader title={title} lead={t("search.lead")} />
      <div className="flex flex-col gap-6">
        {ignored ? <IgnoredFiltersNotice /> : null}
        <SearchFiltersForm filters={filters} cities={cities} kinds={kinds} invalid={invalid} />
        <section aria-labelledby="search-results" className="flex flex-col gap-4">
          <h2 id="search-results" className="sr-only">
            {t("search.results")}
          </h2>
          <TaskSearchNote />
          <HeartsProvider hearts={hearts}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <ViewSwitch filters={filters} />
              <FavouritesLink />
            </div>
            {body}
          </HeartsProvider>
          <ChoiceBar max={choiceMax} kindsShown={kindsShown} />
        </section>
      </div>
    </Container>
  );
}
