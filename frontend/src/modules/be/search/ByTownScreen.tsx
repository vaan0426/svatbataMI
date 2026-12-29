import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { getSiteStatus } from "@/lib/api";
import type { City } from "@/lib/api/types";
import type { Category } from "@/lib/categories";
import { ALL_TOWNS, byTownHref, routes, searchHref } from "@/lib/routes";
import { Container, DemoNotice, EmptyState, Icon, KindTile, PageHeader } from "@/ui";

import { CarryingLink } from "../inquiries/CarriedLinks";
import { ChoiceKeepingLink, TaskSearchNote } from "../inquiries/SearchChoice";

import { byTownStep, byTownTitle } from "./byTown";
import { loadSearchLists } from "./lists";

// Търсенето по град (/tarsene/po-grad): първо градът, после видът фирма, накрая резултатите
// в /tarsene. Всяка връзка носи избраните фирми и задачата от адреса (CarryingLink).

const TOWN_BOX = "flex min-h-13 items-center justify-between gap-3 rounded-card px-4 py-3";

// Бройките до градовете идват от сървъра и включват примерните фирми: докато има такива
// (demo), лентата над градовете го казва, както в резултатите и на картата.
function Towns({ cities, demo }: { cities: readonly City[]; demo: boolean }) {
  return (
    <>
      {demo ? <DemoNotice /> : null}
      <div>
        <ChoiceKeepingLink href={byTownHref(ALL_TOWNS)} variant="quiet">
          {t("search.byTown.allTowns")}
        </ChoiceKeepingLink>
      </div>
      <ul aria-label={t("search.byTown.towns")} className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {cities.map((city) => (
          <li key={city.slug}>
            <CarryingLink
              href={byTownHref(city.slug)}
              className={`motion-nudge ${TOWN_BOX} h-full bg-surface text-ink no-underline shadow-card hover:text-main`}
            >
              <span className="flex min-w-0 items-center gap-2.5 font-bold">
                <Icon name="place" className="size-6 text-icon" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{city.name}</span>
              </span>
              <span className="shrink-0 text-14 text-muted">
                {city.business_count > 0 ? tn("common.count.firms", city.business_count) : t("search.byTown.none")}
              </span>
            </CarryingLink>
          </li>
        ))}
      </ul>
    </>
  );
}

function Kinds({ city, kinds }: { city: City | null; kinds: readonly Category[] }) {
  return (
    <>
      <div>
        <CarryingLink href={byTownHref()} className="inline-flex min-h-11 items-center gap-1.5 font-bold underline">
          <Icon name="back" className="size-[18px]" />
          {t("search.byTown.otherTown")}
        </CarryingLink>
      </div>
      <ul
        aria-label={t("search.byTown.kinds")}
        className="grid grid-cols-2 gap-3 min-[380px]:grid-cols-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-7"
      >
        {kinds.map((kind, index) => (
          <li key={kind.key}>
            <CarryingLink
              href={searchHref({ city: city?.slug, category: kind.key })}
              className="motion-lift group block h-full rounded-panel no-underline"
            >
              <KindTile kind={kind.key} order={index} className="group-hover:text-main" />
            </CarryingLink>
          </li>
        ))}
      </ul>
      <div>
        <ChoiceKeepingLink href={searchHref({ city: city?.slug })} variant="quiet">
          {t("search.byTown.allKinds")}
        </ChoiceKeepingLink>
      </div>
    </>
  );
}

export async function ByTownScreen({ town }: { town: string | null }) {
  const { cities, kinds } = await loadSearchLists();
  const step = byTownStep(town, cities);

  let lead: string | undefined;
  let body: ReactNode;
  if (step.step === "towns") {
    lead = t("search.byTown.lead");
    const { demo } = await getSiteStatus();
    body = <Towns cities={step.cities} demo={demo} />;
  } else if (step.step === "kinds") {
    lead = t("search.byTown.kindsLead");
    body = <Kinds city={step.city} kinds={kinds} />;
  } else {
    body = (
      <EmptyState
        title={t("search.byTown.failedTitle")}
        action={
          <ChoiceKeepingLink href={routes.search} variant="quiet">
            {t("search.byTown.toSearch")}
          </ChoiceKeepingLink>
        }
      >
        {t("search.byTown.failedText")}
      </EmptyState>
    );
  }

  return (
    <Container className="pb-12">
      <PageHeader title={byTownTitle(step)} lead={lead} />
      <div className="flex flex-col gap-5">
        <TaskSearchNote />
        {body}
      </div>
    </Container>
  );
}
