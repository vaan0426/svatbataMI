import Form from "next/form";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { todayIso } from "@/lib/format";
import { routes, SEARCH_VIEW_PARAM, searchHref } from "@/lib/routes";
import { Button, Checkbox, Field, Input, Notice, Select } from "@/ui";

import { ChoiceField, ChoiceKeepingLink } from "../inquiries/SearchChoice";

import { hasAnyFilter, MAX_QUERY_LENGTH, VENUE_KIND, type InvalidNumbers, type SearchQuery } from "./filters";
import { KindAwareFields } from "./KindAwareFields";

// Филтрите на търсенето: обикновена форма с GET към /tarsene — работи и без JavaScript.
// Имената на полетата са същите като на сървъра (city, category, q, free_on; за ресторантите
// и seats, price_to, garden, parking — те се виждат само при вид „Ресторанти“).
// Страницата не се праща: новото търсене започва от първата страница.

export function SearchFiltersForm({
  filters,
  cities,
  kinds,
  invalid = {},
}: {
  filters: SearchQuery;
  /** null — списъкът с градовете не се зареди. */
  cities: readonly City[] | null;
  kinds: readonly Category[];
  /** Сгрешени числа от адреса: остават в полето, с обяснение под него. */
  invalid?: InvalidNumbers;
}) {
  const cityOptions = (cities ?? []).map((city) => ({ value: city.slug, label: city.name }));
  const kindOptions = kinds.map((kind) => ({ value: kind.key, label: kind.label }));
  // Най-ранната дата е днес — освен ако в адреса вече има минала дата (иначе браузърът
  // не би пуснал формата, докато човек не я смени).
  const today = todayIso();
  const minDate = filters.free_on && filters.free_on < today ? undefined : today;
  // Изборът „Карта“ (скритото поле долу) остава и след ново търсене.
  return (
    // key: при ново търсене формата се прави наново със стойностите от адреса.
    <Form
      key={`${searchHref(filters)} ${invalid.seats ?? ""} ${invalid.price_to ?? ""}`}
      action={routes.search}
      role="search"
      aria-label={t("search.filters.label")}
      className="flex flex-col gap-4 rounded-tile border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <KindAwareFields
        kind={filters.category ?? ""}
        venueKind={VENUE_KIND}
        venueFields={<VenueFields filters={filters} invalid={invalid} />}
        invalid={invalid}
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
      </KindAwareFields>
      {filters.view ? <input type="hidden" name={SEARCH_VIEW_PARAM} value={filters.view} /> : null}
      <ChoiceField />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" className="min-w-[160px]">
          {t("search.filters.submit")}
        </Button>
        {hasAnyFilter(filters) ? (
          <ChoiceKeepingLink href={searchHref({ view: filters.view })} variant="quiet" size="lg">
            {t("search.filters.clear")}
          </ChoiceKeepingLink>
        ) : null}
      </div>
    </Form>
  );
}

// Текстови полета с цифрова клавиатура (не type="number"): сгрешеното стига до сайта и той
// го обяснява на български, вместо браузърът да го спре със свой надпис.
// Надписът на групата е с float, за да не го сложи браузърът върху горната черта.
function VenueFields({ filters, invalid }: { filters: SearchQuery; invalid: InvalidNumbers }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
      <legend className="float-left w-full text-16 font-bold">{t("search.filters.venue.title")}</legend>
      <p className="text-13 text-muted">{t("search.filters.venue.note")}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field
          label={t("search.filters.venue.seats")}
          hint={t("search.filters.venue.seatsHint")}
          error={invalid.seats !== undefined ? t("search.filters.venue.seatsWrong") : null}
        >
          <Input name="seats" inputMode="numeric" autoComplete="off" defaultValue={invalid.seats ?? filters.seats ?? ""} />
        </Field>
        <Field
          label={t("search.filters.venue.priceTo")}
          hint={t("search.filters.venue.priceToHint")}
          error={invalid.price_to !== undefined ? t("search.filters.venue.priceToWrong") : null}
        >
          <Input
            name="price_to"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={invalid.price_to ?? filters.price_to ?? ""}
          />
        </Field>
        <div className="flex flex-wrap content-end items-end gap-x-6 sm:col-span-2">
          <Checkbox name="garden" value="1" label={t("search.filters.venue.garden")} defaultChecked={filters.garden === "1"} />
          <Checkbox
            name="parking"
            value="1"
            label={t("search.filters.venue.parking")}
            defaultChecked={filters.parking === "1"}
          />
        </div>
      </div>
    </fieldset>
  );
}

/** Бележка, когато нещо от адреса е махнато, защото не е разпознато. */
export function IgnoredFiltersNotice() {
  return <Notice tone="info">{t("search.filters.ignored")}</Notice>;
}
