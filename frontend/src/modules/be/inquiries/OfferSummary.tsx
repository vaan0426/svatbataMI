import Link from "next/link";

import { t } from "@/i18n";
import type { InquiryOffer } from "@/lib/api/inquiries";
import { formatDate, formatDateAndTime, formatMoney, todayIso } from "@/lib/format";
import { inquiryOffersHref } from "@/lib/routes";
import { Badge, type BadgeTone } from "@/ui";

import { DealAnchor } from "./DealAnchor";
import type { DealLink } from "./dealLinks";
import { canDecline, offerState } from "./offers";

// Офертите на една фирма вътре в нейната част: главното от всяка. Подреждането една до
// друга, приемането и отказът са на екрана „Оферти“ — връзката към него е отдолу.

function offerBadge(offer: InquiryOffer, gone: boolean): { tone: BadgeTone; label: string; shape?: "box" } {
  if (offer.status === "accepted") return { tone: "success", label: t("inquiries.offer.status.accepted") };
  if (offer.status === "declined") return { tone: "outline", label: t("inquiries.offer.status.declined") };
  if (offer.status === "withdrawn") return { tone: "outline", label: t("inquiries.offer.status.withdrawn") };
  if (offer.is_expired) return { tone: "warning", label: t("inquiries.offer.status.expired") };
  // Сървърът отказва приемане от фирма, която вече не се показва (firm_not_available).
  return gone
    ? { tone: "warning", label: t("inquiries.offer.status.unavailable"), shape: "box" } // дълъг: на два реда
    : { tone: "tint", label: t("inquiries.offer.status.sent") };
}

function OfferCard({ offer, gone, name, deal }: { offer: InquiryOffer; gone: boolean; name: string; deal?: DealLink }) {
  const state = offerBadge(offer, gone);
  const sent = formatDateAndTime(offer.sent_at);
  const money = (value: string | null) => formatMoney(value, offer.currency);
  const facts: Array<[string, string | null]> = [
    [t("inquiries.offer.price"), money(offer.final_price)],
    [t("inquiries.offer.deposit"), money(offer.deposit_amount)],
    [t("inquiries.offer.performance"), formatDate(offer.performance_date)],
    [t("inquiries.offer.validUntil"), formatDate(offer.valid_until)],
  ];
  const texts: Array<[string, string]> = [
    [t("inquiries.offer.included"), offer.included.trim()],
    [t("inquiries.offer.cancellation"), offer.withdrawal_note.trim()],
    [t("inquiries.offer.note"), offer.message.trim()],
  ];
  return (
    <li className="flex flex-col gap-3 rounded-control border border-line bg-lilac p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state.tone} shape={state.shape}>
          {state.label}
        </Badge>
        {sent ? <span className="text-13 text-muted">{t("inquiries.offer.sentOn", { date: sent })}</span> : null}
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {facts.map(([name, value]) =>
          value ? (
            <div key={name} className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-13 font-bold text-muted">{name}</dt>
              <dd className="text-16 font-bold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      <dl className="flex flex-col gap-2">
        {texts.map(([name, value]) =>
          value ? (
            <div key={name} className="flex flex-col gap-0.5">
              <dt className="text-13 font-bold text-muted">{name}</dt>
              <dd className="whitespace-pre-line text-14 [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {deal && offer.status === "accepted" ? <DealAnchor link={deal} name={name} /> : null}
    </li>
  );
}

export function OfferSummary({
  offers,
  id,
  gone,
  canAnswer,
  inquiry,
  name,
  deal,
}: {
  offers: InquiryOffer[];
  id: string;
  gone: boolean;
  /** Whether this person may accept and decline offers. */
  canAnswer: boolean;
  inquiry: number;
  /** Името на фирмата — за екранните четци, когато връзките са няколко. */
  name: string;
  /** The deal with this firm, when an offer is accepted. */
  deal?: DealLink;
}) {
  if (offers.length === 0) return null;
  // "Answer" is promised only when an offer of this firm still waits for the couple.
  const today = todayIso();
  const answer = canAnswer && offers.some((offer) => canDecline(offerState(offer, gone, today)));
  const label = t(answer ? "inquiries.offer.answer" : "inquiries.offer.view");
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-18 font-bold">
        {t(offers.length > 1 ? "inquiries.offer.titleMany" : "inquiries.offer.title")}
      </h3>
      <ul className="flex flex-col gap-3">
        {offers.map((offer) => (
          <OfferCard key={offer.id} offer={offer} gone={gone} name={name} deal={deal} />
        ))}
      </ul>
      <Link
        href={inquiryOffersHref(inquiry)}
        prefetch={false}
        aria-label={`${label} — ${name}`}
        className="inline-flex min-h-11 items-center self-start text-14 font-bold underline"
      >
        {label}
      </Link>
    </section>
  );
}
