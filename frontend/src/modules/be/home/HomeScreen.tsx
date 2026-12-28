import { Suspense } from "react";

import { t } from "@/i18n";
import { getSiteStatus, searchBusinesses } from "@/lib/api";
import { DemoNotice, Skeleton } from "@/ui";

import { loadSearchLists } from "../search/lists";

import { HomeHero } from "./HomeHero";
import { SearchPlate, SearchPlateSkeleton } from "./SearchPlate";
import { CityList, FirmsInvite, HomePlans, HomeSection, HowItWorks, KindCards } from "./sections";

// Началната страница. Горният блок и текстовете излизат веднага; търсачката,
// видовете и градовете идват от сървъра и се показват, щом той отговори
// (безплатният сървър понякога се събужда до минута). Страницата е бяла; разделът със
// стъпките е светла лента, за да има ритъм.

async function LoadedPlate() {
  const { cities, kinds } = await loadSearchLists();
  return <SearchPlate cities={cities} kinds={kinds} />;
}

async function LoadedKinds() {
  const { kinds } = await loadSearchLists();
  return <KindCards kinds={kinds} />;
}

/**
 * Дали на сайта има примерни фирми: сървърът предлага пробния профил (тогава са заредени
 * и примерните фирми) или поне една от първите намерени фирми е примерна. Бройките по
 * градове ги включват, затова тогава под тях стои бележката за пробната версия.
 */
async function hasDemoFirms(): Promise<boolean> {
  const [status, firstPage] = await Promise.all([getSiteStatus(), searchBusinesses({})]);
  return status.demo || (firstPage.ok && firstPage.data.results.some((firm) => firm.is_demo));
}

async function LoadedCities() {
  const [{ cities }, demo] = await Promise.all([loadSearchLists(), hasDemoFirms()]);
  return (
    <div className="flex flex-col gap-4">
      {demo && cities !== null ? <DemoNotice /> : null}
      <CityList cities={cities} />
    </div>
  );
}

function GridSkeleton({ count }: { count: number }) {
  return (
    <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3" role="status" aria-live="polite">
      <span className="sr-only">{t("states.loading")}</span>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-16" />
      ))}
    </div>
  );
}

export function HomeScreen() {
  return (
    <>
      <HomeHero />
      <Suspense fallback={<SearchPlateSkeleton />}>
        <LoadedPlate />
      </Suspense>
      <HomeSection id="home-kinds" title={t("home.kinds.title")} lead={t("home.kinds.lead")} className="pt-4">
        <Suspense fallback={<GridSkeleton count={8} />}>
          <LoadedKinds />
        </Suspense>
      </HomeSection>
      <HomeSection id="home-cities" title={t("home.cities.title")} lead={t("home.cities.lead")}>
        <Suspense fallback={<GridSkeleton count={6} />}>
          <LoadedCities />
        </Suspense>
      </HomeSection>
      <HomeSection id="home-steps" title={t("home.steps.title")} className="border-y border-line bg-tint">
        <HowItWorks />
      </HomeSection>
      <HomeSection id="home-plans" title={t("home.plans.title")} lead={t("home.plans.lead")}>
        <HomePlans />
      </HomeSection>
      <FirmsInvite />
    </>
  );
}
