import type { InquiryDetail, InquiryOffer, InquiryRecipient } from "@/lib/api/inquiries";
import type { IsoDate } from "@/lib/api/types";

import type { FirmFacts } from "./firms";

// Офертите на едно запитване една до друга: кои излизат, в какъв ред, какви са и какво може да
// се направи с тях. Правилата повтарят тези на сървъра (inquiries/services.py), за да няма бутон,
// който ще откаже; последната дума пак е негова.

/**
 * open — може да се приеме и откаже; unavailable, passed, incomplete — чака отговор, но не може
 * да се приеме (само да се откаже); останалите са затворени. Of the accepted ones: accepted — in
 * force, cancelled — its deal is cancelled, replaced — a newer accepted offer is in force instead.
 * dealOver: waits for an answer, but the deal was cancelled after it, so only a decline is left.
 */
export type OfferState =
  | "accepted"
  | "cancelled"
  | "replaced"
  | "dealOver"
  | "open"
  | "unavailable"
  | "passed"
  | "incomplete"
  | "expired"
  | "declined"
  | "withdrawn";

export interface OfferColumn {
  recipient: InquiryRecipient;
  offer: InquiryOffer;
  state: OfferState;
  /** Фирмата вече не се показва на сайта. */
  gone: boolean;
  sample: boolean;
  city: string | null;
  /** Фирмата има и по-ранни оферти, които тук не са показани. */
  hasOlder: boolean;
}

export const canAccept = (state: OfferState): boolean => state === "open";

/** Отказ сървърът приема за всяка изпратена и неизтекла оферта — и на скрита вече фирма. */
export const canDecline = (state: OfferState): boolean =>
  state === "open" ||
  state === "dealOver" ||
  state === "unavailable" ||
  state === "passed" ||
  state === "incomplete";

/** A missing field or a deposit above the price: the server refuses to accept (offer_incomplete). */
function isIncomplete(offer: InquiryOffer): boolean {
  return (
    !offer.included.trim() ||
    !offer.withdrawal_note.trim() ||
    offer.final_price === null ||
    offer.deposit_amount === null ||
    Number(offer.deposit_amount) > Number(offer.final_price) ||
    offer.performance_date === null ||
    offer.valid_until === null
  );
}

/** What the state of an offer depends on besides the offer itself. */
type Conversation = Pick<InquiryRecipient, "offers" | "deal_cancelled" | "deal_replaced">;

function acceptedState(offer: InquiryOffer, conversation: Conversation): OfferState {
  const [latest] = conversation.offers.filter((item) => item.status === "accepted").sort(newestFirst);
  if (latest && latest.id !== offer.id) return "replaced";
  if (conversation.deal_cancelled) return "cancelled";
  return conversation.deal_replaced ? "replaced" : "accepted";
}

export function offerState(offer: InquiryOffer, conversation: Conversation, gone: boolean, today: IsoDate): OfferState {
  if (offer.status === "accepted") return acceptedState(offer, conversation);
  if (offer.status !== "sent") return offer.status;
  if (offer.is_expired) return "expired";
  // The server says it for each offer: it stays so after the deal is agreed again elsewhere.
  if (offer.deal_over ?? conversation.deal_cancelled) return "dealOver";
  if (gone) return "unavailable";
  // Датите са "ГГГГ-ММ-ДД" — сравняват се като низове.
  if (offer.performance_date !== null && offer.performance_date < today) return "passed";
  return isIncomplete(offer) ? "incomplete" : "open";
}

const newestFirst = (a: InquiryOffer, b: InquiryOffer): number =>
  (b.sent_at ?? "").localeCompare(a.sent_at ?? "") || b.id - a.id;

const RANK: Record<OfferState, number> = {
  accepted: 0,
  open: 1,
  dealOver: 2,
  unavailable: 2,
  passed: 2,
  incomplete: 2,
  cancelled: 3,
  replaced: 3,
  expired: 3,
  declined: 3,
  withdrawn: 3,
};

/**
 * От всяка фирма — най-новата стигнала до двойката оферта и, ако е друга, последната приета.
 * Приетите в сила са първи, после чакащите, затворените са накрая; при равенство — по реда на фирмите.
 */
export function offerColumns(
  inquiry: Pick<InquiryDetail, "recipients">,
  firms: ReadonlyMap<number, FirmFacts>,
  today: IsoDate,
): OfferColumn[] {
  const columns = inquiry.recipients.flatMap((recipient) => {
    const facts = firms.get(recipient.business.id);
    const gone = facts?.shown === false;
    const offers = [...recipient.offers].sort(newestFirst);
    const shown = [...new Set([offers[0], offers.find((offer) => offer.status === "accepted")])].filter(
      (offer) => offer !== undefined,
    );
    return shown.map((offer) => ({
      recipient,
      offer,
      state: offerState(offer, recipient, gone, today),
      gone,
      sample: facts?.shown === true && facts.isDemo,
      city: facts?.shown ? facts.city : null,
      hasOlder: offer === offers[0] && offers.length > shown.length,
    }));
  });
  return columns.sort((a, b) => RANK[a.state] - RANK[b.state] || a.recipient.id - b.recipient.id);
}
