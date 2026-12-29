import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { listFirmDeals } from "@/lib/api";
import type { FirmDealRow } from "@/lib/api/deals";
import { firmDealPath, firmDealsPath, firmInquiriesHref, routes } from "@/lib/routes";
import { ButtonLink, Card, DemoMark, EmptyState, ErrorState, Icon, KindChip, Notice, pageCount, Pagination } from "@/ui";

import { DealHead, Facts, StageBadge } from "../shared/parts";
import type { Query } from "../shared/steps";
import { day, money } from "../shared/wording";
import { requireOwnFirm } from "./access";
import { FirmNotes } from "./notes";
import { cityName, weddingTitle } from "./wedding";

// „Сделки“ на фирмата: уговорките ѝ в реда на сървъра. Показва се само каквото дава отговорът —
// денят и градът на сватбата, без имена на двойката. С една сватба може да има повече от една
// сделка: те са отделни, обикновени редове и екранът не казва и не гадае защо.

/** Номерът на страницата от адреса; всичко друго е първата. */
function pageOf(query: Query): number {
  const raw = query.page;
  return typeof raw === "string" && /^[1-9]\d{0,3}$/.test(raw) ? Number(raw) : 1;
}

/** Колко отметки на двойката чакат фирмата. В отменена сделка сайтът не предлага нищо. */
function waitingCount(deal: FirmDealRow): number {
  return deal.stage === "agreed" ? (deal.waiting_marks ?? 0) : 0;
}

function DealRowCard({ firm, deal }: { firm: number; deal: FirmDealRow }) {
  const title = weddingTitle(deal);
  const price = money(deal.final_price, deal.currency);
  const waiting = waitingCount(deal);
  return (
    <Card as="li">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="min-w-0 text-21 font-bold [overflow-wrap:anywhere]">{title}</h3>
        <StageBadge stage={deal.stage} />
      </div>
      <div>
        <KindChip kind={deal.category} />
      </div>
      {waiting > 0 ? (
        <p className="flex items-start gap-2 rounded-control bg-warning-bg px-3 py-2 text-14 font-bold text-warning">
          <Icon name="warning" className="mt-0.5 size-[18px]" />
          <span>{tn("deals.firm.waiting", waiting)}</span>
        </p>
      ) : null}
      <Facts
        className="grid-cols-2"
        rows={[
          [t("deals.firm.city"), cityName(deal)],
          [t("deals.list.price"), price],
          [t("deals.list.date"), day(deal.performance_date)],
        ]}
      />
      {deal.inquiry === null ? <p className="text-13 text-muted">{t("deals.firm.goneData")}</p> : null}
      {deal.version_number > 1 ? (
        <p className="text-13 text-muted">
          {t(deal.stage === "cancelled" ? "deals.list.versionCancelled" : "deals.list.version", { number: deal.version_number })}
        </p>
      ) : null}
      <div className="mt-auto pt-1">
        <ButtonLink
          href={firmDealPath(firm, deal.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t("deals.firm.openName", { title, price })}
        >
          {t("deals.firm.open")}
        </ButtonLink>
      </div>
    </Card>
  );
}

export async function FirmDealsScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const { session, firm, token, unverified } = await requireOwnFirm(rawFirm);
  const page = pageOf(query);
  const list = await listFirmDeals(token, firm.id, page);
  // Страница след последната: към началото на списъка.
  if (!list.ok && list.status === 404 && page > 1) redirect(firmDealsPath(firm.id));

  let body: ReactNode;
  if (!list.ok) {
    body = (
      <ErrorState title={t("deals.list.failed")} retryHref={firmDealsPath(firm.id, page)}>
        {errorMessage(list)}
      </ErrorState>
    );
  } else if (list.data.results.length === 0) {
    body = (
      <EmptyState
        title={t("deals.firm.emptyTitle")}
        action={
          <ButtonLink href={firmInquiriesHref(firm.id)} prefetch={false} variant="quiet">
            {t("deals.firm.received")}
          </ButtonLink>
        }
      >
        {t("deals.firm.emptyText")}
      </EmptyState>
    );
  } else {
    body = (
      <section aria-labelledby="deals-title" className="flex flex-col gap-4">
        <h2 id="deals-title" className="text-26">
          {t("deals.list.title")}
        </h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {list.data.results.map((deal) => (
            <DealRowCard key={deal.id} firm={firm.id} deal={deal} />
          ))}
        </ul>
        <Pagination
          page={page}
          totalPages={pageCount(list.data.count)}
          hrefFor={(number) => firmDealsPath(firm.id, number)}
          className="pt-2"
        />
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6 pb-8">
      <DealHead back={routes.myFirm} backLabel={t("deals.firm.back")} eyebrow={firm.name} title={t("nav.pages.deals")}>
        {session.isDemo ? (
          <div>
            <DemoMark />
          </div>
        ) : null}
        <p className="max-w-lead text-16 text-muted">{t("deals.firm.lead")}</p>
      </DealHead>
      {session.isDemo ? <Notice>{t("deals.firm.demo")}</Notice> : null}
      <FirmNotes firm={firm} unverified={unverified} />
      {body}
    </div>
  );
}
