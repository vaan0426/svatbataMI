import Form from "next/form";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { routes } from "@/lib/routes";
import { Button, cx, Field, Icon, Select, Skeleton } from "@/ui";

// Търсачката-плоча на началната страница: вид, град и златният бутон „Търсете“.
// Обикновена форма с GET към /tarsene — работи и без JavaScript. Градовете и видовете
// са от сървъра; без градове формата пак търси (по всички градове). Подрежда се по
// собствената си широчина (@container): в тясна колона полетата са едно под друго.

const row = "grid items-end gap-4 @min-[400px]:grid-cols-2 @min-[600px]:grid-cols-[1fr_1fr_auto]";
/** Бутонът: отделен ред под двете полета, докато трите не се поберат един до друг. */
const action = "@min-[400px]:col-span-2 @min-[600px]:col-span-1";

function Plate({ children }: { children: ReactNode }) {
  return <div className="@container rounded-tile bg-surface p-5 shadow-float sm:px-6">{children}</div>;
}

function PlateTitle() {
  return (
    <p id="home-search" className="pb-3 font-display text-21 font-semibold text-main">
      {t("home.plate.label")}
    </p>
  );
}

export function SearchPlate({ cities, kinds }: { cities: readonly City[] | null; kinds: readonly Category[] }) {
  return (
    <Plate>
      <PlateTitle />
      <Form action={routes.search} role="search" aria-labelledby="home-search" className={row}>
        <Field label={t("home.plate.kind")}>
          <Select
            name="category"
            placeholder={t("kinds.all")}
            options={kinds.map((kind) => ({ value: kind.key, label: kind.label }))}
            defaultValue=""
            className="min-h-13"
          />
        </Field>
        <Field label={t("home.plate.city")} hint={cities === null ? t("home.plate.citiesMissing") : undefined}>
          <Select
            name="city"
            placeholder={t("home.plate.allCities")}
            options={(cities ?? []).map((city) => ({ value: city.slug, label: city.name }))}
            defaultValue=""
            className="min-h-13"
          />
        </Field>
        <Button type="submit" size="lg" fullWidth className={action}>
          <span className="flex items-center justify-center gap-2.5">
            <Icon name="search" />
            {t("home.plate.submit")}
          </span>
        </Button>
      </Form>
    </Plate>
  );
}

/** Докато градовете и видовете идват от сървъра. */
export function SearchPlateSkeleton() {
  return (
    <Plate>
      <PlateTitle />
      <div className={row}>
        <Skeleton className="h-[78px]" />
        <Skeleton className="h-[78px]" />
        <Skeleton className={cx("h-13 @min-[600px]:w-[150px]", action)} />
      </div>
    </Plate>
  );
}
