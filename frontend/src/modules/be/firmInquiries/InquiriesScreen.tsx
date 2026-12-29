import { notFound, redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { listFirmInquiries } from "@/lib/api";
import type { FirmInquiryRow } from "@/lib/api/firmInquiries";
import { formatDateTime } from "@/lib/format";
import { firmInquiriesHref, firmInquiryHref, routes } from "@/lib/routes";
import { ButtonLink, Card, cx, EmptyState, ErrorState, Notice, pageCount, Pagination } from "@/ui";

import { requireOwnFirm } from "./access";
import { InquiryFacts, NotVisibleNote, ScreenHead, StatusBadges } from "./parts";
import { inquiryTitle, isWaiting, needsAnswer } from "./state";

// „Запитвания“ (модул BE): получените от фирмата, в реда на сървъра (най-новите първи).
// Чакащите отговор се виждат отдалеч — значка и златен кант.

type Query = Record<string, string | string[] | undefined>;

/** Номерът на страницата от адреса; боклук → първата. */
export function pageFrom(query: Query): number {
  const raw = Array.isArray(query.page) ? query.page[0] : query.page;
  return raw && /^\d{1,4}$/.test(raw) ? Math.max(1, Number(raw)) : 1;
}

function InquiryCard({ firm, row }: { firm: number; row: FirmInquiryRow }) {
  const title = inquiryTitle(row.inquiry.event_date);
  const received = formatDateTime(row.created_at) ?? "";
  const waits = needsAnswer(row);
  return (
    <Card as="li" className={cx(waits && "border-l-4 border-l-gold")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 text-18 font-bold [overflow-wrap:anywhere]">{title}</h2>
        <StatusBadges
          status={row.status}
          coupleWrote={waits && !isWaiting(row.status)}
          dealCancelled={row.deal_cancelled}
          dealReplaced={row.deal_replaced}
        />
      </div>
      <InquiryFacts inquiry={row.inquiry} received={row.created_at} withDate={false} />
      <p className="line-clamp-2 text-14 text-muted [overflow-wrap:anywhere]">{row.inquiry.message}</p>
      <div>
        <ButtonLink
          href={firmInquiryHref(firm, row.id)}
          prefetch={false}
          variant="quiet"
          aria-label={t("firmInquiries.list.openName", { title, received })}
        >
          {t("firmInquiries.list.open")}
        </ButtonLink>
      </div>
    </Card>
  );
}

export async function InquiriesScreen({ rawFirm, query }: { rawFirm: string; query: Query }) {
  const own = await requireOwnFirm(rawFirm);
  const { firm, token, session } = own;
  const page = pageFrom(query);
  const result = await listFirmInquiries(token, firm.id, page);
  const head = (
    <ScreenHead
      back={routes.myFirm}
      backLabel={t("firmInquiries.back.myFirm")}
      title={t("firmInquiries.pages.list")}
      lead={t("firmInquiries.lead", { name: firm.name })}
      demo={session.isDemo}
    />
  );
  if (!result.ok) {
    if (result.status === 404) {
      // Страница след последната (например стар адрес) — към първата; иначе фирмата я няма.
      if (page > 1) redirect(firmInquiriesHref(firm.id));
      notFound();
    }
    return (
      <div className="flex flex-col gap-6 pb-8">
        {head}
        <ErrorState retryHref={firmInquiriesHref(firm.id, page)}>{errorMessage(result)}</ErrorState>
      </div>
    );
  }
  const { count, results } = result.data;

  return (
    <div className="flex flex-col gap-6 pb-8">
      {head}
      {session.isDemo ? <Notice>{t("firmInquiries.demo")}</Notice> : null}
      <NotVisibleNote own={own} />
      {results.length === 0 ? (
        // В пробния профил запитване на истинска двойка няма да се появи — не се обещава.
        <EmptyState title={t(session.isDemo ? "firmInquiries.list.demoEmptyTitle" : "firmInquiries.list.emptyTitle")}>
          {t(
            session.isDemo
              ? "firmInquiries.list.demoEmptyText"
              : own.visible
                ? "firmInquiries.list.emptyText"
                : "firmInquiries.list.emptyNotVisible",
          )}
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-4">
          {results.map((row) => (
            <InquiryCard key={row.id} firm={firm.id} row={row} />
          ))}
        </ul>
      )}
      <Pagination page={page} totalPages={pageCount(count)} hrefFor={(next) => firmInquiriesHref(firm.id, next)} />
    </div>
  );
}
