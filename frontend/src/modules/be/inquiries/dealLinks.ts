import { listCoupleDeals } from "@/lib/api";
import type { InquiryDetail } from "@/lib/api/inquiries";
import { coupleDealPath, coupleDealsPath } from "@/lib/routes";

// Where each accepted offer of one inquiry leads: the card of its deal, or the list of deals
// when the card is not known (the deals could not be read, or a newer version of the deal came
// from another inquiry). Only deals the server shows to this person are ever linked.

export interface DealLink {
  href: string;
  /** false: the number of the deal is not known and the link leads to the list. */
  card: boolean;
}

/** By the number of the firm; only firms with an accepted offer in this inquiry. */
export type DealLinks = ReadonlyMap<number, DealLink>;

export async function loadDealLinks(
  token: string,
  wedding: number,
  inquiry: Pick<InquiryDetail, "id" | "recipients">,
): Promise<DealLinks> {
  const firms = inquiry.recipients
    .filter((recipient) => recipient.offers.some((offer) => offer.status === "accepted"))
    .map((recipient) => recipient.business.id);
  if (firms.length === 0) return new Map();
  const result = await listCoupleDeals(token, wedding);
  const deals = result.ok ? result.data : [];
  return new Map(
    firms.map((firm) => {
      const own = deals.filter((deal) => deal.inquiry === inquiry.id && deal.business.id === firm);
      const [only] = own;
      const link: DealLink =
        own.length === 1 && only ? { href: coupleDealPath(only.id), card: true } : { href: coupleDealsPath, card: false };
      return [firm, link];
    }),
  );
}
