import { notFound, redirect } from "next/navigation";

import { t } from "@/i18n";
import { errorMessage } from "@/i18n/errors";
import { categoryLabel } from "@/lib/categories";
import { formatDateAndTime, todayIso } from "@/lib/format";
import {
  ACCEPT_STEP_PARAM,
  DECLINE_STEP_PARAM,
  DONE_PARAM,
  inquiryHref,
  inquiryOffersHref,
  OFFER_PARAM,
  parseFirmId,
  REFUSAL_PARAM,
  signInHref,
} from "@/lib/routes";
import { getAccessToken, requireUser } from "@/lib/session";
import { ButtonLink, cx, EmptyState, ErrorState, Notice, PageHeader } from "@/ui";

import { readerGate, writeBlock } from "./access";
import { BackLink } from "./BackLink";
import { DealAnchor } from "./DealAnchor";
import { loadDealLinks, type DealLinks } from "./dealLinks";
import { refusalCode } from "./decision";
import { DecisionStep } from "./DecisionStep";
import { findInquiry } from "./findInquiry";
import { loadFirmFacts } from "./firms";
import { GateNote } from "./GateNote";
import { ListGateNote } from "./ListGateNote";
import { OfferColumnCard } from "./OfferColumnCard";
import { canAccept, canDecline, offerColumns, type OfferColumn } from "./offers";
import { SentNote } from "./SentNote";
import { OFFER_ACCEPTED, OFFER_DECLINED } from "./steps";

// „Оферти“ (/moyata-svatba/zapitvania/<номер>/oferti): стигналите до двойката оферти по едно
// запитване една до друга. ?priemane=<оферта> и ?otkaz=<оферта> са отделните стъпки с
// потвърждение. Кой вижда запитването, решава сървърът — както на неговата страница.

type Query = Record<string, string | string[] | undefined>;

const idIn = (query: Query, name: string): number | null => {
  const value = query[name];
  return typeof value === "string" ? parseFirmId(value) : null;
};

/** „Готово“ след приемане и отказ — само ако офертата наистина е в това състояние. */
function DoneNote({ query, columns, deals }: { query: Query; columns: readonly OfferColumn[]; deals: DealLinks }) {
  const done = query[DONE_PARAM];
  const wanted = done === OFFER_ACCEPTED ? "accepted" : done === OFFER_DECLINED ? "declined" : null;
  const offer = idIn(query, OFFER_PARAM);
  const column = columns.find((item) => item.offer.id === offer && item.state === wanted);
  if (!column) return null;
  const { name, id: firm } = column.recipient.business;
  const deal = wanted === "accepted" ? deals.get(firm) : undefined;
  return (
    <SentNote key={`${column.offer.id}-${column.state}`}>
      <span className="flex flex-col gap-1">
        <strong className="text-18">
          {t(wanted === "accepted" ? "inquiries.compare.done.accepted" : "inquiries.compare.done.declined", { name })}
        </strong>
        <span>
          {t(
            wanted === "accepted"
              ? "inquiries.compare.done.acceptedNext"
              : column.gone
                ? "inquiries.compare.goneFirm"
                : "inquiries.compare.done.declinedNext",
          )}
        </span>
        {deal ? <DealAnchor link={deal} name={name} /> : null}
      </span>
    </SentNote>
  );
}

export async function OffersScreen({ rawInquiry, query }: { rawInquiry: string; query: Query }) {
  const session = await requireUser();
  const id = parseFirmId(rawInquiry);
  if (id === null) notFound();
  const gate = readerGate(session);
  if (gate.status !== "ok") {
    return (
      <>
        <PageHeader title={t("nav.pages.offers")} />
        {gate.status === "helper" ? <ListGateNote /> : <GateNote status={gate.status} />}
      </>
    );
  }
  const token = await getAccessToken();
  if (!token) redirect(signInHref(inquiryOffersHref(id)));

  const found = await findInquiry(token, gate.weddings, id);
  if (!found.ok) {
    return (
      <>
        <PageHeader title={t("nav.pages.offers")} />
        <ErrorState retryHref={inquiryOffersHref(id)}>{errorMessage(found.failure)}</ErrorState>
      </>
    );
  }
  const { wedding, inquiry } = found;
  const firms = await loadFirmFacts(inquiry.recipients.map((recipient) => recipient.business.id));
  const columns = offerColumns(inquiry, firms, todayIso());
  const block = writeBlock(session, wedding);

  const accepting = idIn(query, ACCEPT_STEP_PARAM);
  const declining = accepting === null ? idIn(query, DECLINE_STEP_PARAM) : null;
  const asked = accepting ?? declining;
  const target = columns.find((column) => column.offer.id === asked);
  // Стъпката се отваря само за оферта, по която това действие още е възможно.
  if (block === null && target) {
    const decision = accepting !== null ? "accept" : "decline";
    if (decision === "accept" ? canAccept(target.state) : canDecline(target.state)) {
      return DecisionStep({ decision, token, wedding: wedding.id, inquiry, column: target, columns });
    }
  }

  const deals = await loadDealLinks(token, wedding.id, inquiry);
  const refusal = refusalCode(query[REFUSAL_PARAM]);
  const sentOn = formatDateAndTime(inquiry.created_at) ?? "";
  const names = (declined: boolean) =>
    inquiry.recipients
      .filter((recipient) => recipient.offers.length === 0 && (recipient.status === "declined") === declined)
      .map((recipient) => recipient.business.name)
      .join(", ");
  const silent = names(false);
  const refused = names(true);

  return (
    <div className="flex flex-col gap-4 pb-8">
      <div className="flex flex-col pt-4">
        <BackLink href={inquiryHref(inquiry.id)}>{t("inquiries.compare.back")}</BackLink>
        <PageHeader
          title={t("inquiries.compare.title", { kind: categoryLabel(inquiry.category) })}
          lead={columns.length > 0 ? t("inquiries.compare.lead", { date: sentOn }) : undefined}
        >
          {session.weddings.length > 1 ? (
            <p className="text-14 font-semibold [overflow-wrap:anywhere]">
              {t("inquiries.list.wedding", { title: wedding.title })}
            </p>
          ) : null}
        </PageHeader>
      </div>

      <DoneNote query={query} columns={columns} deals={deals} />
      {refusal ? <Notice tone="error">{t(`inquiries.compare.refusals.${refusal}`)}</Notice> : null}
      {block === null && asked !== null ? (
        <Notice tone="warning">
          {t(
            accepting !== null && target && canDecline(target.state)
              ? "inquiries.compare.notAcceptable"
              : "inquiries.compare.closedStep",
          )}
        </Notice>
      ) : null}
      {block && columns.some((column) => canDecline(column.state)) ? (
        <Notice tone={block === "unverified" ? "warning" : "info"}>{t(`inquiries.compare.${block}`)}</Notice>
      ) : null}

      {columns.length === 0 ? (
        <EmptyState
          title={t("inquiries.compare.empty.title")}
          action={
            <ButtonLink href={inquiryHref(inquiry.id)} prefetch={false} variant="quiet">
              {t("inquiries.compare.back")}
            </ButtonLink>
          }
        >
          {t("inquiries.compare.empty.text")}
        </EmptyState>
      ) : (
        <ul
          aria-label={t("inquiries.compare.list")}
          className={cx(
            "grid grid-cols-1 gap-y-4 lg:gap-x-4 lg:gap-y-0",
            columns.length === 1 ? "lg:max-w-xl" : columns.length === 2 ? "lg:grid-cols-2" : "lg:grid-cols-3",
          )}
        >
          {columns.map((column) => (
            <OfferColumnCard
              key={column.offer.id}
              column={column}
              inquiry={inquiry.id}
              canAnswer={block === null}
              deal={column.offer.status === "accepted" ? deals.get(column.recipient.business.id) : undefined}
            />
          ))}
        </ul>
      )}
      {silent ? (
        <p className="text-14 text-muted [overflow-wrap:anywhere]">{t("inquiries.compare.silent", { firms: silent })}</p>
      ) : null}
      {refused ? (
        <p className="text-14 text-muted [overflow-wrap:anywhere]">{t("inquiries.compare.refused", { firms: refused })}</p>
      ) : null}
    </div>
  );
}
