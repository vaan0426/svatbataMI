import Link from "next/link";

import { t } from "@/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import { ACCEPT_STEP_PARAM, DECLINE_STEP_PARAM, firmHref, inquiryOffersHref, stepHref } from "@/lib/routes";
import { Badge, ButtonLink, Card, DemoMark, type BadgeTone } from "@/ui";

import { DealAnchor } from "./DealAnchor";
import type { DealLink } from "./dealLinks";
import { OfferFacts } from "./OfferFacts";
import { canAccept, canDecline, type OfferColumn, type OfferState } from "./offers";

// Една оферта в сравнението. На компютър картите са колони и еднаквите редове стоят един до
// друг (subgrid: 11 реда — фирмата, състоянието, осемте факта и бутоните); на телефон са една под
// друга със същия ред на нещата.

const BADGES: Record<OfferState, { tone: BadgeTone; label: () => string }> = {
  accepted: { tone: "success", label: () => t("inquiries.offer.status.accepted") },
  cancelled: { tone: "error", label: () => t("inquiries.offer.status.cancelled") },
  replaced: { tone: "outline", label: () => t("inquiries.compare.state.replaced") },
  dealOver: { tone: "warning", label: () => t("inquiries.compare.state.dealOver") },
  open: { tone: "tint", label: () => t("inquiries.offer.status.sent") },
  unavailable: { tone: "warning", label: () => t("inquiries.state.gone") },
  passed: { tone: "warning", label: () => t("inquiries.compare.state.passed") },
  incomplete: { tone: "warning", label: () => t("inquiries.compare.state.incomplete") },
  expired: { tone: "warning", label: () => t("inquiries.offer.status.expired") },
  declined: { tone: "outline", label: () => t("inquiries.offer.status.declined") },
  withdrawn: { tone: "outline", label: () => t("inquiries.offer.status.withdrawn") },
};

/** Затворена: по нея вече нищо не се прави. */
const isClosed = (state: OfferState): boolean =>
  ["cancelled", "replaced", "expired", "declined", "withdrawn"].includes(state);

/** Защо офертата е затворена или не може да се приеме; null — чака отговора ви. */
function reason({ state, offer, recipient }: OfferColumn): string | null {
  switch (state) {
    case "open":
      return null;
    case "accepted":
    case "cancelled":
    case "replaced":
    case "declined":
      return t(`inquiries.compare.reason.${state}`, { date: formatDateTime(offer.decided_at) ?? "" });
    case "expired":
      return t("inquiries.compare.reason.expired", { date: formatDate(offer.valid_until) ?? "" });
    case "withdrawn":
      return t(
        recipient.status === "declined"
          ? "inquiries.compare.reason.firmDeclined"
          : "inquiries.compare.reason.withdrawn",
      );
    default:
      return t(`inquiries.compare.reason.${state}`);
  }
}

export function OfferColumnCard({
  column,
  inquiry,
  canAnswer,
  deal,
}: {
  column: OfferColumn;
  inquiry: number;
  /** Човекът може да приема и отказва (не пробен профил, с потвърден имейл и с право). */
  canAnswer: boolean;
  /** Accepted offers only: the link to the deal. */
  deal?: DealLink;
}) {
  const { recipient, offer, state, gone, sample, city, hasOlder } = column;
  const { name, id: firm } = recipient.business;
  const badge = BADGES[state];
  const why = reason(column);
  const title = `offer-${offer.id}`;
  const step = (param: string) => stepHref(inquiryOffersHref(inquiry), param, offer.id);
  const label = (action: string) => t("inquiries.compare.actionName", { action, name });

  return (
    <Card
      as="li"
      padding="sm"
      tone={isClosed(state) ? "tint" : "default"}
      className="min-w-0 lg:row-span-11 lg:mb-4 lg:grid lg:grid-rows-subgrid"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={title} className="text-21 [overflow-wrap:anywhere]">
          {gone ? (
            name
          ) : (
            <Link href={firmHref(firm)} prefetch={false} className="inline-flex min-h-11 items-center underline">
              {name}
            </Link>
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {city ? <span className="text-14 text-muted">{city}</span> : null}
          {sample ? <DemoMark /> : null}
        </div>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-1.5">
        <Badge tone={badge.tone}>{badge.label()}</Badge>
        {why ? <p className="text-14 font-semibold">{why}</p> : null}
        {hasOlder ? <p className="text-13 text-muted">{t("inquiries.compare.older")}</p> : null}
      </div>
      <OfferFacts offer={offer} waiting={canDecline(state)} className="min-w-0 lg:row-span-8 lg:grid lg:grid-rows-subgrid" />
      <div className="flex flex-wrap items-center gap-2">
        {deal ? <DealAnchor link={deal} name={name} /> : null}
        {canAnswer && canAccept(state) ? (
          <ButtonLink href={step(ACCEPT_STEP_PARAM)} prefetch={false} aria-label={label(t("inquiries.compare.accept"))}>
            {t("inquiries.compare.accept")}
          </ButtonLink>
        ) : null}
        {canAnswer && canDecline(state) ? (
          <ButtonLink
            href={step(DECLINE_STEP_PARAM)}
            prefetch={false}
            variant="quiet"
            aria-label={label(t("inquiries.compare.decline"))}
          >
            {t("inquiries.compare.decline")}
          </ButtonLink>
        ) : null}
      </div>
    </Card>
  );
}
