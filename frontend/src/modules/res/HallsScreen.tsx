import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getVenueFacts, listVenueHalls } from "@/lib/api";
import type { VenueFacts, VenueHall } from "@/lib/api/venues";
import { formatMoney } from "@/lib/format";
import { firmHallHref, firmHallsHref, routes } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState } from "@/ui";

import { requireOwnVenue, venueCurrency } from "./access";
import { AmenitiesForm } from "./AmenitiesForm";
import { HallForm } from "./HallForm";
import { HallPrices } from "./HallPrices";
import { ScreenHead, ScreenNotes } from "./parts";
import { quotedName } from "./quotedName";
import { readSteps, type Query } from "./steps";

// „Зали и подредби“ (модул RES): залите на ресторанта, формата за нова зала и данните,
// по които двойките търсят — местата и куверта смята сървърът, градината и паркинга се отбелязват тук.

function HallCard({ firm, hall, currency }: { firm: number; hall: VenueHall; currency: string }) {
  return (
    <Card as="li">
      <h3 className="text-18 font-bold [overflow-wrap:anywhere]">{hall.name}</h3>
      {hall.description ? (
        <p className="whitespace-pre-line text-14 text-muted [overflow-wrap:anywhere]">{hall.description}</p>
      ) : null}
      <HallPrices hall={hall} currency={currency} />
      {hall.layouts.length === 0 ? (
        <p className="text-14 text-muted">{t("res.halls.noLayouts")}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {hall.layouts.map((layout) => (
            <li key={layout.id} className="rounded-control bg-tint px-3 py-2 text-14 font-semibold [overflow-wrap:anywhere]">
              {layout.tables.length === 0
                ? t("res.halls.layoutNoTables", { name: layout.name })
                : t("res.halls.layoutSeats", { name: layout.name, seats: tn("res.count.seats", layout.capacity) })}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto pt-1">
        <ButtonLink href={firmHallHref(firm, hall.id)} prefetch={false} variant="quiet" aria-label={t("res.halls.openName", { name: quotedName(hall.name) })}>
          {t("res.halls.open")}
        </ButtonLink>
      </div>
    </Card>
  );
}

function seatsText(facts: VenueFacts): string {
  const { seats_min: from, seats_max: to } = facts;
  if (from === null || to === null) return t("res.search.seatsNone");
  const most = tn("res.count.seats", to);
  return from === to ? t("res.search.seatsOne", { seats: most }) : t("res.search.seatsRange", { from, seats: most });
}

function SearchFacts({
  firm,
  facts,
  currency,
  canWrite,
}: {
  firm: number;
  facts: VenueFacts;
  currency: string;
  canWrite: boolean;
}) {
  const price = formatMoney(facts.price_per_person_from, currency);
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-control bg-tint px-4 py-3">
          <dt className="text-13 font-bold text-muted">{t("res.search.seats")}</dt>
          <dd className="text-18 font-bold">{seatsText(facts)}</dd>
        </div>
        <div className="rounded-control bg-tint px-4 py-3">
          <dt className="text-13 font-bold text-muted">{t("res.search.price")}</dt>
          <dd className="text-18 font-bold">{price ? t("res.search.priceFrom", { amount: price }) : t("res.search.priceNone")}</dd>
        </div>
      </dl>
      <p className="text-13 text-muted">{t("res.search.computed")}</p>
      {canWrite ? (
        <AmenitiesForm firm={firm} hasGarden={facts.has_garden} hasParking={facts.has_parking} />
      ) : (
        <ul className="flex flex-col gap-1 text-16">
          <li>{t("res.search.hasGarden", { answer: t(facts.has_garden ? "common.yes" : "res.search.gardenUnmarked") })}</li>
          <li>{t("res.search.hasParking", { answer: t(facts.has_parking ? "common.yes" : "res.search.parkingUnmarked") })}</li>
        </ul>
      )}
    </>
  );
}

export async function HallsScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const [halls, facts, currency] = await Promise.all([
    listVenueHalls(token, firm.id),
    getVenueFacts(token, firm.id),
    venueCurrency(firm),
  ]);
  const head = (
    <ScreenHead
      back={routes.myFirm}
      backLabel={t("res.back.myFirm")}
      title={t("res.pages.halls")}
      lead={t("res.halls.lead", { name: quotedName(firm.name) })}
      demo={session.isDemo}
    />
  );
  if (!halls.ok) {
    if (halls.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head}
        <ErrorState retryHref={firmHallsHref(firm.id)}>{errorMessage(halls)}</ErrorState>
      </div>
    );
  }

  // Двойките не търсят фирма, която не виждат: неодобрена или одобрена, но непоказвана.
  const caveat =
    firm.status !== "approved"
      ? t("res.search.notApproved")
      : firm.is_listed === false
        ? t("res.search.notListed")
        : null;

  return (
    <div className="flex flex-col gap-8 pb-8">
      {head}
      <ScreenNotes done={readSteps(query).done} unverified={unverified} />

      <section aria-labelledby="halls-title" className="flex flex-col gap-4">
        <h2 id="halls-title" className="text-26">
          {t("res.halls.listTitle")}
        </h2>
        {halls.data.length === 0 ? (
          <EmptyState title={t("res.halls.emptyTitle")}>{canWrite ? t("res.halls.emptyText") : null}</EmptyState>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {halls.data.map((hall) => (
              <HallCard key={hall.id} firm={firm.id} hall={hall} currency={currency} />
            ))}
          </ul>
        )}
      </section>

      {canWrite ? (
        <section aria-labelledby="add-hall-title" className="flex flex-col gap-4">
          <h2 id="add-hall-title" className="text-26">
            {t("res.hall.addTitle")}
          </h2>
          <Card>
            <HallForm mode="create" firm={firm.id} currency={currency} />
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="search-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="search-title" className="text-26">
            {t("res.search.title")}
          </h2>
          <p className="text-14 text-muted">{t("res.search.lead")}</p>
          {caveat ? <p className="text-14 text-muted">{caveat}</p> : null}
        </div>
        {facts.ok ? (
          <Card>
            <SearchFacts firm={firm.id} facts={facts.data} currency={currency} canWrite={canWrite} />
          </Card>
        ) : (
          <ErrorState retryHref={firmHallsHref(firm.id)}>{errorMessage(facts)}</ErrorState>
        )}
      </section>
    </div>
  );
}
