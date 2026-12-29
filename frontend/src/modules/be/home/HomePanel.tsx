import Link from "next/link";

import { t } from "@/i18n";
import { getCities, listWeddings } from "@/lib/api";
import { routes } from "@/lib/routes";
import { getAccessToken, getSessionState, type Session } from "@/lib/session";
import { cx } from "@/ui";

import { pickWedding } from "../../mg/wedding/plan";
import { VENUE_KIND } from "../search/filters";
import { loadSearchLists } from "../search/lists";

import { FirmBrief } from "./FirmBrief";
import { directClasses, SetupPanel } from "./SetupPanel";
import { NoWeddingBrief, UnloadedWeddingBrief, WeddingBrief } from "./WeddingBrief";

// Какво стои горе на началната страница на мястото на картата „Започнете със своята сватба“.
// Тук е единственото решение кое състояние се вижда:
// - посетител — формата (SetupPanel); за него не се прави нито една заявка с ключ;
// - двойка — сватбата накратко; без сватба — пътят към нея;
// - фирма — името ѝ и „Моята фирма“;
// - сървърът не отговаря — формата и връзка „Моята сватба“: не твърдим, че човекът е излязъл.
// Кой е влязъл, казва getSessionState() — същият въпрос като горната лента (без втора заявка).
// Стои в свой <Suspense>; браузърът получава само готов HTML.

/** Най-горе в картата с формата, когато не знаем кой гледа. */
function UnavailableNotice() {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 border-b border-line pb-1">
      <p className="text-13 text-muted">{t("home.mine.unavailable")}</p>
      <Link href={routes.myWedding} prefetch={false} className={cx(directClasses, "hover:text-link-hover")}>
        {t("nav.pages.myWedding")}
      </Link>
    </div>
  );
}

async function visitorForm(unavailable: boolean) {
  const { cities, kinds } = await loadSearchLists();
  return (
    <SetupPanel
      cities={cities}
      withVenues={kinds.some((kind) => kind.key === VENUE_KIND)}
      notice={unavailable ? <UnavailableNotice /> : undefined}
    />
  );
}

async function coupleBrief({ weddings: mine, isDemo }: Session) {
  if (mine.length === 0) return <NoWeddingBrief isDemo={isDemo} />;
  const token = await getAccessToken();
  const [list, cities] = await Promise.all([token ? listWeddings(token) : null, getCities()]);
  if (!list?.ok) {
    const only = mine.length === 1 ? mine[0] : undefined;
    return <UnloadedWeddingBrief title={only?.title ?? null} role={only?.my_role} isDemo={isDemo} />;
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
  if (state.status !== "signed-in") return visitorForm(state.status === "unavailable");
  const { session } = state;
  if (session.kind === "business") return <FirmBrief businesses={session.businesses} isDemo={session.isDemo} />;
  return coupleBrief(session);
}
