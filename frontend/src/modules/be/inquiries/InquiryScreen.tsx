import { notFound, redirect } from "next/navigation";

import { t, tn } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { categoryLabel } from "@/lib/categories";
import { formatDate, formatDateAndTime, formatNumber } from "@/lib/format";
import {
  DONE_PARAM,
  INQUIRY_RECIPIENT_PARAM,
  INQUIRY_REFRESH_PARAM,
  inquiriesPath,
  inquiryHref,
  inquiryOffersHref,
  parseFirmId,
  signInHref,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ButtonLink, Card, ErrorState, KindIcon, Notice, PageHeader } from "@/ui";

import { opensInTasks, readerGate, writeBlock } from "./access";
import { BackLink } from "./BackLink";
import { loadDealLinks } from "./dealLinks";
import { findInquiry } from "./findInquiry";
import { FirmPart } from "./FirmPart";
import { loadFirmFacts } from "./firms";
import { GateNote } from "./GateNote";
import { ListGateNote } from "./ListGateNote";
import { ScrollToAnchor } from "./ScrollToAnchor";
import { MESSAGE_SENT } from "./steps";
import { TaskLine } from "./TaskLine";

// „Запитване“ (/moyata-svatba/zapitvania/<номер>): какво е попитала двойката и по една
// отделна част за всяка фирма. Запитване, което го няма за този човек (чуждо, измислено или
// по скрита задача на другия), е „Няма такава страница“: целият HTML с 404 идва от proxy
// (src/lib/firmGate.ts), а тук е втората преграда.

export async function InquiryScreen({
  rawInquiry,
  query,
}: {
  rawInquiry: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const session = await requireUser();
  const id = parseFirmId(rawInquiry);
  if (id === null) notFound();
  const gate = readerGate(session);
  if (gate.status !== "ok") {
    return (
      <>
        <PageHeader title={t("nav.pages.inquiry")} />
        {gate.status === "helper" ? <ListGateNote /> : <GateNote status={gate.status} />}
      </>
    );
  }
  const token = await getAccessToken();
  if (!token) redirect(signInHref(inquiryHref(id)));

  const found = await findInquiry(token, gate.weddings, id);
  if (!found.ok) {
    return (
      <>
        <PageHeader title={t("nav.pages.inquiry")} />
        <ErrorState retryHref={inquiryHref(id)}>{errorMessage(found.failure)}</ErrorState>
      </>
    );
  }

  const { wedding, inquiry } = found;
  const firms = await loadFirmFacts(inquiry.recipients.map((recipient) => recipient.business.id));
  const deals = await loadDealLinks(token, wedding.id, inquiry);
  const block = writeBlock(session, wedding);
  const sentTo = query[DONE_PARAM] === MESSAGE_SENT ? String(query[INQUIRY_RECIPIENT_PARAM]) : null;
  const sentOn = formatDateAndTime(inquiry.created_at);
  // Фирми, не оферти: оттеглените и заменените не са отделни неща за сравнение.
  const offering = inquiry.recipients.filter((recipient) => recipient.offers.length > 0).length;
  const facts: Array<[string, string]> = [
    [t("inquiries.detail.date"), formatDate(inquiry.event_date) ?? t("inquiries.detail.noDate")],
    [
      t("inquiries.detail.guests"),
      inquiry.guests_count === null ? t("inquiries.detail.noGuests") : formatNumber(inquiry.guests_count),
    ],
  ];

  return (
    <div className="flex flex-col gap-5 pb-8">
      <div className="flex flex-col pt-4">
        <BackLink href={inquiriesPath}>{t("inquiries.detail.back")}</BackLink>
        <PageHeader
          title={t("inquiries.detail.title", { kind: categoryLabel(inquiry.category) })}
          lead={sentOn ? t("inquiries.detail.sentOn", { date: sentOn }) : undefined}
        >
          {session.weddings.length > 1 ? (
            <p className="text-14 font-semibold [overflow-wrap:anywhere]">
              {t("inquiries.list.wedding", { title: wedding.title })}
            </p>
          ) : null}
        </PageHeader>
      </div>

      <Card>
        <div className="flex items-center gap-3">
          <KindIcon kind={inquiry.category} size="md" />
          <h2 className="text-21">{t("inquiries.detail.asked")}</h2>
        </div>
        <p className="whitespace-pre-line text-16 [overflow-wrap:anywhere]">{inquiry.message}</p>
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {facts.map(([name, value]) => (
            <div key={name} className="flex flex-col gap-0.5">
              <dt className="text-13 font-bold text-muted">{name}</dt>
              <dd className="text-16 font-bold">{value}</dd>
            </div>
          ))}
        </dl>
        <TaskLine inquiry={inquiry} linked={opensInTasks(session.weddings, wedding.id)} />
      </Card>

      {offering > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-16 font-bold">{tn("inquiries.compare.received", offering)}</p>
          <ButtonLink href={inquiryOffersHref(inquiry.id)} prefetch={false} variant="quiet">
            {t("inquiries.compare.open")}
          </ButtonLink>
        </div>
      ) : null}
      <p className="rounded-control bg-lilac p-4 text-14 font-semibold">{t("inquiries.detail.separate")}</p>
      {block ? (
        <Notice tone={block === "unverified" ? "warning" : "info"}>
          {t(block === "rights" ? "inquiries.talk.errors.rights" : `inquiries.talk.${block}`)}
        </Notice>
      ) : null}

      {inquiry.recipients.map((recipient) => (
        <FirmPart
          key={recipient.id}
          wedding={wedding.id}
          inquiry={inquiry.id}
          recipient={recipient}
          facts={firms.get(recipient.business.id)}
          canWrite={block === null}
          justSent={sentTo === String(recipient.id)}
          refreshed={query[INQUIRY_REFRESH_PARAM] !== undefined}
          deal={deals.get(recipient.business.id)}
        />
      ))}
      <ScrollToAnchor />
    </div>
  );
}
