import Link from "next/link";

import { t } from "@/i18n";
import { getCities, listWeddings } from "@/lib/api";
import { todayIso } from "@/lib/format";
import { routes } from "@/lib/routes";
import { getAccessToken, getSessionState, type Session } from "@/lib/session";
import { cx } from "@/ui";

import { readSetupDraft } from "../../mg/setup/draft";
import { pickWedding } from "../../mg/wedding/plan";
import { VENUE_KIND } from "../search/filters";
import { loadSearchLists } from "../search/lists";

import { DraftBrief } from "./DraftBrief";
import { FirmBrief } from "./FirmBrief";
import { quietLink } from "./Plate";
import { StartBlock } from "./StartBlock";
import { NoWeddingBrief, UnloadedWeddingBrief, WeddingBrief } from "./WeddingBrief";

// Какво стои горе на началната страница, под заглавието. Въпросите не са тук — те са само на
// /zapochnete. Тук е единственото решение кое състояние се вижда:
// - посетител — поканата „Започнете да планирате своята сватба“ (StartBlock); за нея сървърът
//   не се пита нищо;
// - посетител, който вече е отговарял — отговорите накратко (DraftBrief); четат се от
//   бисквитката на неговото устройство;
// - двойка — сватбата накратко; без сватба — пътят към нея;
// - фирма — името ѝ и „Моята фирма“;
// - сървърът не отговаря — същата покана с обяснение и връзка „Моята сватба“: не твърдим, че
//   човекът е излязъл.
// Кой е влязъл, казва getSessionState() — същият въпрос като горната лента (без втора заявка).
// Стои в свой <Suspense>; браузърът получава само готов HTML.

/** Най-горе в поканата, когато не знаем кой гледа. */
function UnavailableNotice() {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 rounded-control bg-tint px-4 py-1">
      <p className="py-1 text-14 text-muted-strong">{t("home.mine.unavailable")}</p>
      <Link href={routes.myWedding} prefetch={false} className={cx(quietLink, "hover:text-link-hover")}>
        {t("nav.pages.myWedding")}
      </Link>
    </div>
  );
}

async function visitorPanel() {
  const draft = await readSetupDraft();
  if (!draft) return <StartBlock />;
  const { cities, kinds } = await loadSearchLists();
  const withVenues = kinds.some((kind) => kind.key === VENUE_KIND);
  return <DraftBrief answers={draft} cities={cities} withVenues={withVenues} today={todayIso()} />;
}

async function coupleBrief({ weddings: mine, isDemo }: Session) {
  if (mine.length === 0) return <NoWeddingBrief isDemo={isDemo} />;
  const token = await getAccessToken();
  const [list, cities] = await Promise.all([token ? listWeddings(token) : null, getCities()]);
  if (!list?.ok) {
    const only = mine.length === 1 ? mine[0] : undefined;
    // Помощник във всичките си сватби — и без избрана сватба тя не е „вашата“.
    const role = mine.every((wedding) => wedding.my_role === "helper") ? "helper" : only?.my_role;
    return <UnloadedWeddingBrief title={only?.title ?? null} role={role} isDemo={isDemo} />;
  }
  // Същият избор на сватба като в „Моята сватба“ и „Задачи“.
  const picked = pickWedding(mine, list.data.results);
  if (!picked) return <NoWeddingBrief isDemo={isDemo} />;
  const { wedding, me } = picked;
  const cityName = cities.ok ? (cities.data.find((city) => city.slug === wedding.city)?.name ?? null) : null;
  return <WeddingBrief wedding={wedding} me={me} cityName={cityName} isDemo={isDemo} />;
}

export async function HomePanel() {
  const state = await getSessionState();
  if (state.status === "unavailable") return <StartBlock notice={<UnavailableNotice />} />;
  if (state.status === "signed-out") return visitorPanel();
  const { session } = state;
  if (session.kind === "business") return <FirmBrief businesses={session.businesses} isDemo={session.isDemo} />;
  return coupleBrief(session);
}
