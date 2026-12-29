import { Suspense } from "react";

import { t } from "@/i18n";
import { getCouplesOfTheDay, getSiteStatus, searchBusinesses } from "@/lib/api";
import { DemoNotice, Skeleton } from "@/ui";

import { HomeMap, HomeMapSkeleton } from "../map/HomeMap";
import { loadSearchLists } from "../search/lists";

import { CouplePlans } from "./CouplePlans";
import { fairOrder } from "./couples";
import { HomeTop } from "./HomeTop";
import { SearchPlate, SearchPlateSkeleton } from "./SearchPlate";
import { CityList, FirmsInvite, HomeSection, HowItWorks, KIND_GRID, KindCards } from "./sections";

// Началната страница. Горната част и текстовете излизат веднага; търсачката,
// видовете и градовете идват от сървъра и се показват, щом той отговори
// (безплатният сървър понякога се събужда до минута). Кое стои най-горе — двойките на деня
// или свободните снимки — решава getCouplesOfTheDay().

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

function GridSkeleton({ count, grid, item }: { count: number; grid: string; item: string }) {
  return (
    <div className={grid} role="status" aria-live="polite">
      <span className="sr-only">{t("states.loading")}</span>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className={item} />
      ))}
    </div>
  );
}

export async function HomeScreen() {
  const couples = fairOrder(await getCouplesOfTheDay());
  return (
    <>
      <HomeTop
        couples={couples}
        search={
          <Suspense fallback={<SearchPlateSkeleton />}>
            <LoadedPlate />
          </Suspense>
        }
      />
      <HomeSection id="home-map" title={t("map.title")} lead={t("map.lead")} ornament={false}>
        <Suspense fallback={<HomeMapSkeleton />}>
          <HomeMap />
        </Suspense>
      </HomeSection>
      <HomeSection id="home-kinds" title={t("home.kinds.title")} lead={t("home.kinds.lead")}>
        <Suspense fallback={<GridSkeleton count={21} grid={KIND_GRID} item="h-[152px]" />}>
          <LoadedKinds />
        </Suspense>
      </HomeSection>
      <HomeSection id="home-cities" title={t("home.cities.title")} lead={t("home.cities.lead")} ornament={false}>
        <Suspense
          fallback={<GridSkeleton count={6} grid="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3" item="h-13" />}
        >
          <LoadedCities />
        </Suspense>
      </HomeSection>
      <HowItWorks />
      <HomeSection id="home-plans" title={t("home.plans.title")} lead={t("home.plans.lead")} align="center" ornament={false}>
        <CouplePlans />
      </HomeSection>
      <FirmsInvite />
    </>
  );
}
