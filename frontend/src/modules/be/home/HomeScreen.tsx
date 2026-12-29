import { Suspense } from "react";

import { t } from "@/i18n";
import { getCouplesOfTheDay } from "@/lib/api";

import { HomeMap, HomeMapSkeleton } from "../map/HomeMap";

import { CouplePlans } from "./CouplePlans";
import { fairOrder } from "./couples";
import { HomePanel } from "./HomePanel";
import { HomeTop } from "./HomeTop";
import { FirmsInvite, HomeSection, HowItWorks } from "./sections";
import { StartBlockSkeleton } from "./StartBlock";

// Началната страница. Горната част и текстовете излизат веднага — и поканата „Започнете да
// планирате своята сватба“, защото за посетителя сървърът не се пита. Картите накратко (за
// влязъл човек и за вече отговарял) и картата на България се показват, щом той отговори
// (безплатният сървър понякога се събужда до минута). Въпросите са само на /zapochnete. Кое стои
// най-горе — двойките на деня или свободните снимки — решава getCouplesOfTheDay(). Градовете
// се избират на картата и в търсенето, видовете фирми — на картата и в търсенето: отделни раздели за
// тях под картата няма (решение на собственика от 29.12.2026).

export async function HomeScreen() {
  const couples = fairOrder(await getCouplesOfTheDay());
  return (
    <>
      <HomeTop
        couples={couples}
        search={
          <Suspense fallback={<StartBlockSkeleton />}>
            <HomePanel />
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
