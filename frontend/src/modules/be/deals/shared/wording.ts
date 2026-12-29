import { t } from "@/i18n";
import type { DealInstalment, DealMark, DealSide, InstalmentKind } from "@/lib/api/deals";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";

// Как се казват състоянията на вноските и отметките — общо за екраните на двойката и на фирмата.
// `viewer` е страната, която гледа: от нея зависи чие потвърждение „чакаме“.

export function money(value: string, currency: string): string {
  return formatMoney(value, currency) ?? "";
}

export function day(value: string | null): string {
  return formatDate(value) ?? "";
}

/** Денят (по българския календар), в който е станало нещо в сайта. */
export function dayOf(instant: string): string {
  return formatDateTime(instant) ?? "";
}

export function kindLabel(kind: InstalmentKind): string {
  return t(`deals.instalments.kinds.${kind}`);
}

/** Остава ли нещо неотбелязано по вноската (сумата идва от сървъра). */
export function hasLeft(instalment: DealInstalment): boolean {
  return Number(instalment.left) > 0;
}

/** Страната, която тепърва трябва да потвърди; null — отметката е от двете страни. */
export function waitingFor(mark: DealMark): DealSide | null {
  if (mark.state === "both_sides") return null;
  return mark.couple_marked_at ? "firm" : "couple";
}

export interface MarkWords {
  /** Състоянието с прости думи. */
  state: string;
  /** Кой и кога: първо отбелязалият, после потвърдилият. */
  history: string[];
}

/**
 * `closed` — сделката е отменена: не се казва „чака“, защото нищо не се предлага.
 * `otherGone` — не се знае дали другата страна още е тук: не се казва, че чакаме нея.
 */
export function markWords(mark: DealMark, viewer: DealSide, closed = false, otherGone = false): MarkWords {
  const sides = (
    [
      { side: "couple", at: mark.couple_marked_at },
      { side: "firm", at: mark.firm_marked_at },
    ] as const
  )
    .flatMap((row) => (row.at ? [{ side: row.side, at: row.at }] : []))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const history = sides.map(({ side, at }, index) => {
    const words =
      index === 0
        ? side === "couple"
          ? "deals.mark.markedByCouple"
          : "deals.mark.markedByFirm"
        : side === "couple"
          ? "deals.mark.confirmedByCouple"
          : "deals.mark.confirmedByFirm";
    return t(words, { date: dayOf(at) });
  });

  const waiting = waitingFor(mark);
  const state =
    waiting === null
      ? t("deals.mark.bothSides")
      : closed || (otherGone && waiting !== viewer)
        ? t(waiting === "firm" ? "deals.mark.onlyCouple" : "deals.mark.onlyFirm")
        : waiting === viewer
          ? t("deals.mark.waitsYou")
          : t(waiting === "firm" ? "deals.mark.waitsFirm" : "deals.mark.waitsCouple");
  return { state, history };
}
