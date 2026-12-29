import { t } from "@/i18n";
import type { InquiryOffer } from "@/lib/api/inquiries";
import { formatDate, formatDateAndTime, formatDaysLeft, formatMoney } from "@/lib/format";
import { cx } from "@/ui";

// Фактите на една оферта, винаги едни и същи и в един ред. Каквото фирмата не е дала, пише
// „не е посочено“ — никога празно място.

export type OfferFact =
  | "price"
  | "deposit"
  | "performance"
  | "validUntil"
  | "included"
  | "cancellation"
  | "note"
  | "sentOn";

/** Всички редове в сравнението, по този ред. */
export const ALL_FACTS: readonly OfferFact[] = [
  "price",
  "deposit",
  "performance",
  "validUntil",
  "included",
  "cancellation",
  "note",
  "sentOn",
];

const LABELS = {
  price: "inquiries.offer.price",
  deposit: "inquiries.offer.deposit",
  performance: "inquiries.offer.performance",
  validUntil: "inquiries.offer.validUntil",
  included: "inquiries.offer.included",
  cancellation: "inquiries.offer.cancellation",
  note: "inquiries.offer.note",
  sentOn: "inquiries.compare.sentOnLabel",
} as const;

const LONG: ReadonlySet<OfferFact> = new Set(["included", "cancellation", "note"]);

function valueOf(offer: InquiryOffer, fact: OfferFact, waiting: boolean): string | null {
  switch (fact) {
    case "price":
      return formatMoney(offer.final_price, offer.currency);
    case "deposit":
      return formatMoney(offer.deposit_amount, offer.currency);
    case "performance":
      return formatDate(offer.performance_date);
    case "validUntil": {
      const date = formatDate(offer.valid_until);
      // Колко остава се казва само за оферта, която още чака отговор.
      const left = waiting ? formatDaysLeft(offer.valid_until) : null;
      return date && left ? t("inquiries.compare.valid", { date, left }) : date;
    }
    case "included":
      return offer.included.trim() || null;
    case "cancellation":
      return offer.withdrawal_note.trim() || null;
    case "note":
      return offer.message.trim() || null;
    case "sentOn":
      return formatDateAndTime(offer.sent_at);
  }
}

export function OfferFacts({
  offer,
  facts = ALL_FACTS,
  waiting = false,
  className,
}: {
  offer: InquiryOffer;
  facts?: readonly OfferFact[];
  /** Офертата още чака отговор. */
  waiting?: boolean;
  className?: string;
}) {
  return (
    <dl className={cx("flex flex-col gap-3", className)}>
      {facts.map((fact) => {
        const value = valueOf(offer, fact, waiting);
        return (
          <div key={fact} className="flex min-w-0 flex-col gap-0.5 border-t border-line pt-2">
            <dt className="text-13 font-bold text-muted">{t(LABELS[fact])}</dt>
            <dd
              className={cx(
                "whitespace-pre-line [overflow-wrap:anywhere]",
                value === null
                  ? "text-14 text-muted"
                  : fact === "price"
                    ? "text-21 font-bold"
                    : LONG.has(fact)
                      ? "text-14"
                      : "text-16 font-bold",
              )}
            >
              {value ?? t("inquiries.compare.missing")}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
