import { t, tAny } from "@/i18n";
import type { InquiryRecipientSummary, RecipientStatus } from "@/lib/api/inquiries";
import { Badge, type BadgeTone } from "@/ui";

// Докъде е стигнало запитването при една фирма — с думите за двойката.

const TONES: Record<RecipientStatus, BadgeTone> = {
  new: "outline",
  seen: "outline",
  answered: "success",
  offer: "success",
  accepted: "success",
  declined: "warning",
  closed: "outline",
};

type Recipient = Pick<InquiryRecipientSummary, "status" | "deal_cancelled" | "deal_replaced" | "offer_declined">;

function stateBadge({ status, deal_cancelled, deal_replaced, offer_declined }: Recipient): { tone: BadgeTone; text: string } {
  // The accepted offer stays accepted on the server; what became of its deal is said instead.
  if (deal_cancelled && status !== "declined" && status !== "closed") {
    return { tone: "error", text: t("inquiries.state.cancelled") };
  }
  if (deal_replaced && status === "accepted") return { tone: "outline", text: t("inquiries.state.replaced") };
  // „Отказала“ значи, че фирмата е отказала запитването — отказаната оферта се казва другояче.
  if (offer_declined && status === "answered") return { tone: "outline", text: t("inquiries.state.offerDeclined") };
  return { tone: TONES[status] ?? "outline", text: tAny(`inquiries.state.${status}`, "inquiries.state.new") };
}

export function RecipientState({ recipient, gone = false }: { recipient: Recipient; gone?: boolean }) {
  const { status } = recipient;
  const badge = stateBadge(recipient);
  // Фирма, която вече не се показва, не може да отговори — „чака отговор“ не се казва.
  const waiting = status === "new" || status === "seen";
  return (
    <>
      {gone && waiting ? null : <Badge tone={badge.tone}>{badge.text}</Badge>}
      {gone ? <Badge tone="warning">{t("inquiries.state.gone")}</Badge> : null}
    </>
  );
}
