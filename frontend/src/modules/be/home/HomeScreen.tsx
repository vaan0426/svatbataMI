import { Suspense } from "react";

import { t } from "@/i18n";
import { getCouplesOfTheDay } from "@/lib/api";

import { HomeMap, HomeMapSkeleton } from "../map/HomeMap";
import { loadSearchLists } from "../search/lists";

import { CouplePlans } from "./CouplePlans";
import { fairOrder } from "./couples";
import { HomeTop } from "./HomeTop";
import { SearchPlate, SearchPlateSkeleton } from "./SearchPlate";
import { FirmsInvite, HomeSection, HowItWorks } from "./sections";

// Началната страница. Горната част и текстовете излизат веднага; търсачката и картата
// идват от сървъра и се показват, щом той отговори (безплатният сървър понякога се събужда
// до минута). Кое стои най-горе — двойките на деня или свободните снимки — решава
// getCouplesOfTheDay(). Видовете и градовете се избират в търсачката и на самата карта:
// отделни раздели за тях под картата няма (решение на собственика от 29.12.2026).

async function LoadedPlate() {
  const { cities, kinds } = await loadSearchLists();
  return <SearchPlate cities={cities} kinds={kinds} />;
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
      <HowItWorks />
      <HomeSection id="home-plans" title={t("home.plans.title")} lead={t("home.plans.lead")} align="center" ornament={false}>
        <CouplePlans />
      </HomeSection>
      <FirmsInvite />
    </>
  );
}
