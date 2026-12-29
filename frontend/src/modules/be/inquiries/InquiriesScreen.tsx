import Link from "next/link";
import { redirect } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { listInquiries } from "@/lib/api";
import type { InquirySummary } from "@/lib/api/inquiries";
import { categoryLabel } from "@/lib/categories";
import { formatDateAndTime } from "@/lib/format";
import { inquiriesPageHref, inquiryHref, routes, signInHref } from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import {
  ButtonLink,
  buttonClasses,
  Card,
  DemoMark,
  EmptyState,
  ErrorState,
  KindIcon,
  Notice,
  PageHeader,
  pageCount,
  Pagination,
} from "@/ui";

import { opensInTasks, readerGate } from "./access";
import { BackLink } from "./BackLink";
import { loadFirmFacts, type FirmFacts } from "./firms";
import { GateNote } from "./GateNote";
import { ListGateNote } from "./ListGateNote";
import { RecipientState } from "./RecipientState";
import { TaskLine } from "./TaskLine";

// „Запитвания“ (/moyata-svatba/zapitvania): изпратените запитвания, както ги подрежда сървърът
// (новите отгоре), с фирмите и докъде сме с всяка. Нищо тук не се пази.

function InquiryRow({
  inquiry,
  firms,
  taskLinked,
}: {
  inquiry: InquirySummary;
  firms: Map<number, FirmFacts>;
  taskLinked: boolean;
}) {
  const kind = categoryLabel(inquiry.category);
  const sent = formatDateAndTime(inquiry.created_at) ?? "";
  return (
    <Card as="li">
      <div className="flex items-center gap-3">
        <KindIcon kind={inquiry.category} size="md" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="text-21">{kind}</h2>
          <p className="text-14 text-muted">
            {t("inquiries.list.sentTo", { date: sent, firms: tn("common.count.firms", inquiry.recipients.length) })}
          </p>
        </div>
      </div>
      <p className="line-clamp-2 text-14 [overflow-wrap:anywhere]">{inquiry.message}</p>
      <TaskLine inquiry={inquiry} linked={taskLinked} />
      <ul aria-label={t("inquiries.list.firms")} className="flex flex-col divide-y divide-line border-y border-line">
        {inquiry.recipients.map((recipient) => {
          const facts = firms.get(recipient.business.id);
          return (
            <li key={recipient.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-16 font-bold [overflow-wrap:anywhere]">{recipient.business.name}</span>
                {facts?.shown && facts.isDemo ? <DemoMark /> : null}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <RecipientState recipient={recipient} gone={facts?.shown === false} />
              </span>
            </li>
          );
        })}
      </ul>
      <div>
        <Link
          href={inquiryHref(inquiry.id)}
          prefetch={false}
          aria-label={t("inquiries.list.openName", { kind, date: sent })}
          className={buttonClasses("quiet")}
        >
          {t("inquiries.list.open")}
        </Link>
      </div>
    </Card>
  );
}

export async function InquiriesScreen({ sent, page = 1 }: { sent: boolean; page?: number }) {
  const session = await requireUser();
  const gate = readerGate(session);
  const head = <PageHeader title={t("nav.pages.inquiries")} lead={t("inquiries.list.lead")} />;
  if (gate.status !== "ok") {
    return (
      <>
        {head}
        {gate.status === "helper" ? <ListGateNote /> : <GateNote status={gate.status} />}
      </>
    );
  }
  const token = await getAccessToken();
  if (!token) redirect(signInHref(routes.myWedding));

  const [wedding] = gate.weddings;
  const result = await listInquiries(token, wedding.id, page);
  if (!result.ok) {
    // Страница след последната: обратно на първата.
    if (page > 1 && result.status === 404) redirect(inquiriesPageHref(1));
    return (
      <>
        {head}
        <ErrorState retryHref={inquiriesPageHref(page)}>{errorMessage(result)}</ErrorState>
      </>
    );
  }
  const { count, results } = result.data;
  const taskLinked = opensInTasks(session.weddings, wedding.id);
  const firms = await loadFirmFacts(results.flatMap((inquiry) => inquiry.recipients.map((item) => item.business.id)));
  const search = (
    <ButtonLink href={routes.search} prefetch={false} variant={results.length > 0 ? "quiet" : "primary"}>
      {t("inquiries.list.search")}
    </ButtonLink>
  );

  return (
    <div className="flex flex-col gap-4 pb-8">
      <div className="flex flex-col pt-4">
        <BackLink href={routes.myWedding}>{t("nav.pages.myWedding")}</BackLink>
        {head}
      </div>
      {sent ? <Notice tone="success">{t("inquiries.list.sent")}</Notice> : null}
      {session.weddings.length > 1 ? (
        <p className="text-14 font-semibold [overflow-wrap:anywhere]">
          {t("inquiries.list.wedding", { title: wedding.title })}
        </p>
      ) : null}
      {results.length === 0 ? (
        <EmptyState title={t("inquiries.list.empty.title")} action={search}>
          {t("inquiries.list.empty.text")}
        </EmptyState>
      ) : (
        <>
          <ul className="flex flex-col gap-4">
            {results.map((inquiry) => (
              <InquiryRow key={inquiry.id} inquiry={inquiry} firms={firms} taskLinked={taskLinked} />
            ))}
          </ul>
          <Pagination page={page} totalPages={pageCount(count)} hrefFor={inquiriesPageHref} />
          <div>{search}</div>
        </>
      )}
    </div>
  );
}
