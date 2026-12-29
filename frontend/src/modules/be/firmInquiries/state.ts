import { t, type MessageKey } from "@/i18n";
import type { FirmInquiry, FirmInquiryRow, FirmInquiryStatus, FirmOfferState } from "@/lib/api/firmInquiries";
import { formatDate, formatDateTime, SITE_TIME_ZONE } from "@/lib/format";
import { DONE_PARAM, firmInquiryHref, stepHref } from "@/lib/routes";
import type { BadgeTone } from "@/ui";

// Какво значат състоянията на едно запитване и какво още може да се прави с него —
// по правилата на сървъра (backend/apps/inquiries/services.py).

/** Отделните стъпки на екрана на запитването и бележката след отказ. */
export const STEP_PARAM = "stapka";
export const DECLINE_STEP = "otkaz";
export const DECLINED_DONE = "otkazano";

export function declineStepHref(firm: number, inquiry: number): string {
  return stepHref(firmInquiryHref(firm, inquiry), STEP_PARAM, DECLINE_STEP);
}

export function declinedHref(firm: number, inquiry: number): string {
  return stepHref(firmInquiryHref(firm, inquiry), DONE_PARAM, DECLINED_DONE);
}

/** Чака ли запитването първия отговор на фирмата: ново или само отворено. */
export function isWaiting(status: FirmInquiryStatus): boolean {
  return status === "new" || status === "seen";
}

const BADGES: Record<Exclude<FirmInquiryStatus, "new" | "seen">, { tone: BadgeTone; text: MessageKey }> = {
  answered: { tone: "tint", text: "firmInquiries.state.answered" },
  offer: { tone: "outline", text: "firmInquiries.state.offer" },
  accepted: { tone: "success", text: "firmInquiries.state.accepted" },
  declined: { tone: "error", text: "firmInquiries.state.declined" },
  closed: { tone: "tint", text: "firmInquiries.state.closed" },
};

/**
 * Значките на едно състояние; непознато състояние не показва нищо (а не английска дума).
 * `coupleWrote` — двойката е писала последна след отговор на фирмата. `dealCancelled` — the deal
 * from this conversation is cancelled: that is said instead of „Приета оферта“. `dealReplaced` — a
 * newer offer from another conversation is in force, so the one accepted here no longer is.
 */
export function statusBadges(
  status: FirmInquiryStatus,
  coupleWrote = false,
  dealCancelled = false,
  dealReplaced = false,
): Array<{ tone: BadgeTone; text: string }> {
  const waiting = { tone: "warning" as const, text: t("firmInquiries.state.waiting") };
  if (status === "new") return [{ tone: "gold", text: t("firmInquiries.state.new") }, waiting];
  if (status === "seen") return [waiting];
  const badge = Object.prototype.hasOwnProperty.call(BADGES, status) ? BADGES[status] : undefined;
  if (!badge) return [];
  const own =
    status === "accepted" && dealReplaced
      ? { tone: "outline" as const, text: t("firmInquiries.state.replaced") }
      : { tone: badge.tone, text: t(badge.text) };
  if (status === "declined" || status === "closed") return [own];
  if (dealCancelled) {
    const cancelled = { tone: "error" as const, text: t("firmInquiries.offer.state.cancelled") };
    return coupleWrote ? [cancelled, waiting] : [cancelled];
  }
  if (!coupleWrote) return [own];
  // „Отговорихте“ вече не е вярно; офертата си остава казана и до чакането.
  return [status === "answered" ? { tone: "gold", text: t("firmInquiries.state.newMessage") } : own, waiting];
}

/** В списъка: чака ли редът отговор — още без отговор или с ново съобщение от двойката. */
export function needsAnswer(row: Pick<FirmInquiryRow, "status" | "awaits_reply">): boolean {
  if (row.status === "declined" || row.status === "closed") return false;
  return isWaiting(row.status) || row.awaits_reply === true;
}

/** Двойката е писала последна след отговор на фирмата — по самия разговор. */
export function coupleWaits(inquiry: Pick<FirmInquiry, "status" | "messages">): boolean {
  if (inquiry.status === "declined" || inquiry.status === "closed" || isWaiting(inquiry.status)) return false;
  return inquiry.messages.at(-1)?.side === "couple";
}

/** Има ли приета оферта — тогава сървърът не дава да се откаже. */
export function hasAcceptedOffer(inquiry: { status: FirmInquiryStatus; offers: FirmOfferState[] }): boolean {
  return inquiry.status === "accepted" || inquiry.offers.some((offer) => offer.status === "accepted");
}

export function canDecline(inquiry: { status: FirmInquiryStatus; offers: FirmOfferState[] }): boolean {
  return inquiry.status !== "declined" && !hasAcceptedOffer(inquiry);
}

/** „Сватба на 14 юни 2027 г.“ — по датата, която двойката е посочила. */
export function inquiryTitle(eventDate: string | null): string {
  const date = formatDate(eventDate);
  return date ? t("firmInquiries.title", { date }) : t("firmInquiries.titleNoDate");
}

/** Денят и часът в България на едно съобщение: „14 юни 2027 г., 15:30 ч.“ */
export function momentText(value: string): string {
  const date = formatDateTime(value);
  if (!date) return "";
  const time = new Intl.DateTimeFormat("bg-BG", { timeZone: SITE_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(new Date(value))
    .slice(0, 5);
  return t("firmInquiries.talk.moment", { date, time });
}
