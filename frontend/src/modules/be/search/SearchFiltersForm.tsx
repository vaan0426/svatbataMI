import Form from "next/form";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { todayIso } from "@/lib/format";
import { routes, searchHref } from "@/lib/routes";
import { Button, ButtonLink, Field, Input, Notice, Select } from "@/ui";

import { hasAnyFilter, MAX_QUERY_LENGTH, type SearchQuery } from "./filters";

// Филтрите на търсенето: обикновена форма с GET към /tarsene — работи и без JavaScript.
// Имената на полетата са същите като на сървъра (city, category, q, free_on).
// Страницата не се праща: новото търсене започва от първата страница.

export function SearchFiltersForm({
  filters,
  cities,
  kinds,
}: {
  filters: SearchQuery;
  /** null — списъкът с градовете не се зареди. */
  cities: readonly City[] | null;
  kinds: readonly Category[];
}) {
  const cityOptions = (cities ?? []).map((city) => ({ value: city.slug, label: city.name }));
  const kindOptions = kinds.map((kind) => ({ value: kind.key, label: kind.label }));
  // Най-ранната дата е днес — освен ако в адреса вече има минала дата (иначе браузърът
  // не би пуснал формата, докато човек не я смени).
  const today = todayIso();
  const minDate = filters.free_on && filters.free_on < today ? undefined : today;
  return (
    // key: при ново търсене формата се прави наново със стойностите от адреса.
    <Form
      key={searchHref(filters)}
      action={routes.search}
      role="search"
      aria-label={t("search.filters.label")}
      className="flex flex-col gap-4 rounded-tile border border-line bg-surface p-4 sm:p-5"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t("search.filters.city")} hint={cities === null ? t("search.filters.citiesMissing") : undefined}>
          <Select
            name="city"
            options={cityOptions}
            placeholder={t("search.filters.allCities")}
            defaultValue={filters.city ?? ""}
          />
        </Field>
        <Field label={t("search.filters.kind")}>
          <Select
            name="category"
            options={kindOptions}
            placeholder={t("search.filters.allKinds")}
            defaultValue={filters.category ?? ""}
          />
        </Field>
        <Field label={t("search.filters.name")}>
          <Input name="q" type="search" maxLength={MAX_QUERY_LENGTH} defaultValue={filters.q ?? ""} autoComplete="off" />
        </Field>
        <Field label={t("search.filters.freeOn")} hint={t("search.filters.freeOnHint")}>
          <Input name="free_on" type="date" min={minDate} defaultValue={filters.free_on ?? ""} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" className="min-w-[160px]">
          {t("search.filters.submit")}
        </Button>
        {hasAnyFilter(filters) ? (
          <ButtonLink href={routes.search} variant="quiet" size="lg">
            {t("search.filters.clear")}
          </ButtonLink>
        ) : null}
      </div>
    </Form>
  );
}

/** Бележка, когато нещо от адреса е махнато, защото не е разпознато. */
export function IgnoredFiltersNotice() {
  return <Notice tone="info">{t("search.filters.ignored")}</Notice>;
}
