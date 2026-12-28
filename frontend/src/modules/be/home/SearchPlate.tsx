import Form from "next/form";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { routes } from "@/lib/routes";
import { Button, Container, Field, Select, Skeleton } from "@/ui";

// Търсачката-плоча на началната страница: град, вид и златният бутон „Търсете“.
// Обикновена форма с GET към /tarsene — работи и без JavaScript. Градовете и видовете
// са от сървъра; без градове формата пак търси (по всички градове).

function Plate({ children }: { children: ReactNode }) {
  return (
    <Container className="relative -mt-16">
      <div className="rounded-tile border border-line bg-surface p-5 shadow-float sm:p-6">{children}</div>
    </Container>
  );
}

export function SearchPlate({ cities, kinds }: { cities: readonly City[] | null; kinds: readonly Category[] }) {
  return (
    <Plate>
      <Form
        action={routes.search}
        role="search"
        aria-label={t("home.plate.label")}
        className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_180px]"
      >
        <Field label={t("home.plate.city")} hint={cities === null ? t("home.plate.citiesMissing") : undefined}>
          <Select
            name="city"
            placeholder={t("home.plate.allCities")}
            options={(cities ?? []).map((city) => ({ value: city.slug, label: city.name }))}
            defaultValue=""
            className="min-h-13"
          />
        </Field>
        <Field label={t("home.plate.kind")}>
          <Select
            name="category"
            placeholder={t("kinds.all")}
            options={kinds.map((kind) => ({ value: kind.key, label: kind.label }))}
            defaultValue=""
            className="min-h-13"
          />
        </Field>
        <Button type="submit" size="lg" fullWidth className="sm:col-span-2 lg:col-span-1">
          {t("home.plate.submit")}
        </Button>
      </Form>
    </Plate>
  );
}

/** Докато градовете и видовете идват от сървъра. */
export function SearchPlateSkeleton() {
  return (
    <Plate>
      <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_180px]">
        <Skeleton className="h-[78px]" />
        <Skeleton className="h-[78px]" />
        <Skeleton className="h-13 sm:col-span-2 lg:col-span-1" />
      </div>
    </Plate>
  );
}
