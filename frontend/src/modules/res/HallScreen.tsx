import { notFound } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getVenueHall } from "@/lib/api";
import type { VenueHall, VenueLayout } from "@/lib/api/venues";
import { DELETE_STEP_PARAM, EDIT_STEP_PARAM, firmHallHref, firmHallsHref, firmLayoutHref, stepHref } from "@/lib/routes";
import { ButtonLink, Card, EmptyState, ErrorState } from "@/ui";

import { idFromPath, requireOwnVenue, venueCurrency } from "./access";
import { DeleteStep } from "./DeleteStep";
import { hallFormValues } from "./form";
import { HallForm } from "./HallForm";
import { HallPrices } from "./HallPrices";
import { LayoutForm } from "./LayoutForm";
import { ScreenHead, ScreenNotes } from "./parts";
import { quotedName } from "./quotedName";
import { HALL_STEP, readSteps, type Query } from "./steps";

// Една зала (модул RES): подробностите ѝ, подредбите на масите и формата за нова подредба.
// Промяната и триенето на залата са отделни стъпки на същия адрес.

/** Какво изчезва заедно със залата. */
function hallLosses(hall: VenueHall): string[] {
  if (hall.layouts.length === 0) return [t("res.remove.hallEmpty"), t("res.remove.hallWedding")];
  const tables = hall.layouts.reduce((sum, layout) => sum + layout.tables.length, 0);
  return [
    t("res.remove.hallWith", {
      layouts: tn("res.count.layouts", hall.layouts.length),
      tables: tn("res.count.tables", tables),
    }),
    t("res.remove.hallWedding"),
  ];
}

function LayoutCard({ firm, layout }: { firm: number; layout: VenueLayout }) {
  return (
    <Card as="li">
      <h3 className="text-18 font-bold [overflow-wrap:anywhere]">{layout.name}</h3>
      <p className="text-14 text-muted">
        {layout.tables.length === 0
          ? t("res.layouts.noTables")
          : t("res.layouts.summary", {
              tables: tn("res.count.tables", layout.tables.length),
              seats: tn("res.count.seats", layout.capacity),
            })}
      </p>
      <div className="mt-auto pt-1">
        <ButtonLink
          href={firmLayoutHref(firm, layout.hall, layout.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t("res.layouts.openName", { name: quotedName(layout.name) })}
        >
          {t("res.layouts.open")}
        </ButtonLink>
      </div>
    </Card>
  );
}

export async function HallScreen({ rawFirm, rawHall, query }: { rawFirm: string; rawHall: string; query: Query }) {
  const { session, firm, token, canWrite, unverified } = await requireOwnVenue(rawFirm);
  const hallId = idFromPath(rawHall);
  const [result, currency] = await Promise.all([getVenueHall(token, firm.id, hallId), venueCurrency(firm)]);
  const back = { back: firmHallsHref(firm.id), backLabel: t("res.back.halls") };
  const here = firmHallHref(firm.id, hallId);
  if (!result.ok) {
    if (result.status === 404) notFound();
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...back} title={t("res.pages.hall")} />
        <ErrorState retryHref={here}>{errorMessage(result)}</ErrorState>
      </div>
    );
  }
  const hall = result.data;
  const steps = readSteps(query);
  const backHere = { back: here, backLabel: t("res.back.hall", { name: quotedName(hall.name) }) };

  // Пробният профил няма стъпки за запис: адресът им показва самата зала.
  if (canWrite && steps.remove === HALL_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.remove.hallTitle", { name: quotedName(hall.name) })} />
        <ScreenNotes done={null} unverified={unverified} />
        <DeleteStep
          kind="hall"
          ids={{ firm: firm.id, hall: hall.id }}
          lines={hallLosses(hall)}
          submitLabel={t("res.remove.hallSubmit")}
          cancelHref={here}
        />
      </div>
    );
  }
  if (canWrite && steps.edit === HALL_STEP) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <ScreenHead {...backHere} title={t("res.hall.editTitle")} />
        <ScreenNotes done={null} unverified={unverified} />
        <Card>
          <HallForm
            mode="edit"
            firm={firm.id}
            hall={hall.id}
            currency={currency}
            initial={hallFormValues(hall)}
            cancelHref={here}
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 pb-8">
      <ScreenHead
        {...back}
        eyebrow={t("res.pages.hall")}
        title={hall.name}
        demo={session.isDemo}
        lead={
          <>
            {hall.description ? <p className="mb-2 whitespace-pre-line">{hall.description}</p> : null}
            <HallPrices hall={hall} currency={currency} />
          </>
        }
        actions={
          canWrite ? (
            <>
              <ButtonLink href={stepHref(here, EDIT_STEP_PARAM, HALL_STEP)} prefetch={false} variant="quiet">
                {t("res.hall.edit")}
              </ButtonLink>
              <ButtonLink href={stepHref(here, DELETE_STEP_PARAM, HALL_STEP)} prefetch={false} variant="danger">
                {t("res.hall.delete")}
              </ButtonLink>
            </>
          ) : null
        }
      />
      <ScreenNotes done={steps.done} unverified={unverified} />

      <section aria-labelledby="layouts-title" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="layouts-title" className="text-26">
            {t("res.layouts.title")}
          </h2>
          <p className="max-w-lead text-14 text-muted">{t("res.layouts.explain")}</p>
        </div>
        {hall.layouts.length === 0 ? (
          <EmptyState title={t("res.layouts.emptyTitle")}>{canWrite ? t("res.layouts.emptyText") : null}</EmptyState>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {hall.layouts.map((layout) => (
              <LayoutCard key={layout.id} firm={firm.id} layout={layout} />
            ))}
          </ul>
        )}
      </section>

      {canWrite ? (
        <section aria-labelledby="add-layout-title" className="flex flex-col gap-4">
          <h2 id="add-layout-title" className="text-26">
            {t("res.layouts.addTitle")}
          </h2>
          <Card>
            <LayoutForm mode="create" firm={firm.id} hall={hall.id} />
          </Card>
        </section>
      ) : null}
    </div>
  );
}
