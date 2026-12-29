import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { getDealTotals, listCoupleDeals, listWeddings } from "@/lib/api";
import type { CoupleDealRow, DealTotals } from "@/lib/api/deals";
import { coupleDealPath, coupleDealsPath, firmHref, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { hasRight, pickWedding } from "@/modules/mg/wedding/plan";
import { ButtonLink, Card, DemoMark, EmptyState, ErrorState, KindChip, Notice } from "@/ui";

import { DealHead, Facts, HiddenMark, StageBadge } from "../shared/parts";
import { day, money } from "../shared/wording";
import { visibleFirmPages, type FirmPage } from "./firmPages";

// „Сделки“ на двойката: уговорките с фирмите в реда на сървъра и трите сбора от сметката.
// Тук нищо не се пише и нищо не се смята — числата са на сървъра. Редове с една и съща фирма
// (обща и скрита сделка) са отделни и не се събират.

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <DealHead back={routes.myWedding} backLabel={t("deals.list.back")} title={t("nav.pages.deals")}>
        <p className="max-w-lead text-16 text-muted">{t("deals.list.lead")}</p>
      </DealHead>
      {children}
    </div>
  );
}

function Summary({ totals, currency, otherCurrency }: { totals: DealTotals; currency: string; otherCurrency: boolean }) {
  const next = totals.next_due;
  return (
    <section aria-labelledby="summary-title">
      <Card tone="tint">
        <h2 id="summary-title" className="text-21 font-bold">
          {t("deals.summary.title")}
        </h2>
        <Facts
          className="sm:grid-cols-3"
          rows={[
            [t("deals.summary.agreed"), money(totals.agreed, currency)],
            [t("deals.summary.both"), money(totals.marked_by_both, currency)],
            [
              t("deals.summary.next"),
              next ? (
                <>
                  {day(next.date)}
                  <span className="block text-14 font-semibold text-muted">
                    {t("deals.summary.nextLeft", { amount: money(next.amount, currency) })}
                  </span>
                </>
              ) : (
                t("deals.summary.noNext")
              ),
            ],
          ]}
        />
        <p className="text-13 text-muted">
          {t("deals.summary.note")}
          {otherCurrency ? ` ${t("deals.summary.otherCurrency")}` : ""}
        </p>
      </Card>
    </section>
  );
}

function DealRowCard({ deal, page }: { deal: CoupleDealRow; page: FirmPage | undefined }) {
  const name = deal.business.name;
  const price = money(deal.final_price, deal.currency);
  return (
    <Card as="li">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-21 font-bold [overflow-wrap:anywhere]">{name}</h3>
        <StageBadge stage={deal.stage} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <KindChip kind={deal.category} />
        {page?.demo ? <DemoMark /> : null}
      </div>
      {deal.hidden_from_partner ? <HiddenMark /> : null}
      <Facts
        className="grid-cols-2"
        rows={[
          [t("deals.list.price"), price],
          [t("deals.list.date"), day(deal.performance_date)],
        ]}
      />
      {deal.version_number > 1 ? (
        <p className="text-13 text-muted">
          {t(deal.stage === "cancelled" ? "deals.list.versionCancelled" : "deals.list.version", { number: deal.version_number })}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
        <ButtonLink
          href={coupleDealPath(deal.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t(deal.hidden_from_partner ? "deals.list.openHiddenName" : "deals.list.openName", { name, price })}
        >
          {t("deals.list.open")}
        </ButtonLink>
        {page ? (
          <Link href={firmHref(deal.business.id)} prefetch={false} className="inline-flex min-h-11 items-center font-bold underline">
            {t("deals.list.firmPage")}
          </Link>
        ) : null}
      </div>
    </Card>
  );
}

export async function CoupleDealsScreen() {
  const session = await requireUser(coupleDealsPath);
  // Профил за фирма получава обяснението на „Моята сватба“.
  if (session.kind === "business") redirect(routes.myWedding);
  const token = await getAccessToken();
  if (!token) redirect(signInHref(coupleDealsPath));

  const failed = (message: string) => (
    <Frame>
      <ErrorState title={t("deals.list.failed")} retryHref={coupleDealsPath}>
        {message}
      </ErrorState>
    </Frame>
  );

  const list = await listWeddings(token);
  if (!list.ok) return failed(errorMessage(list));
  // Същата сватба, която показва „Моята сватба“.
  const picked = pickWedding(session.weddings, list.data.results);
  if (!picked) {
    return (
      <Frame>
        <Notice>{t("deals.list.noWedding")}</Notice>
      </Frame>
    );
  }
  if (!hasRight(picked.me, "inquiries:read")) {
    return (
      <Frame>
        <Notice>{t("deals.list.onlyCouple")}</Notice>
      </Frame>
    );
  }

  const [deals, budget] = await Promise.all([
    listCoupleDeals(token, picked.wedding.id),
    getDealTotals(token, picked.wedding.id),
  ]);
  if (!deals.ok) return failed(errorMessage(deals));
  if (deals.data.length === 0) {
    return (
      <Frame>
        <EmptyState title={t("deals.list.emptyTitle")}>{t("deals.list.emptyText")}</EmptyState>
      </Frame>
    );
  }

  const pages = await visibleFirmPages(deals.data.map((deal) => deal.business.id));
  return (
    <Frame>
      {budget.ok && budget.data.deals ? (
        <Summary
          totals={budget.data.deals}
          currency={budget.data.currency}
          otherCurrency={deals.data.some((deal) => deal.stage === "agreed" && deal.currency !== budget.data.currency)}
        />
      ) : (
        <Notice tone="warning">{t("deals.summary.failed")}</Notice>
      )}
      <section aria-labelledby="deals-title" className="flex flex-col gap-4">
        <h2 id="deals-title" className="text-26">
          {t("deals.list.title")}
        </h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {deals.data.map((deal) => (
            <DealRowCard key={deal.id} deal={deal} page={pages.get(deal.business.id)} />
          ))}
        </ul>
      </section>
    </Frame>
  );
}
