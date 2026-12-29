import { t } from "@/i18n";
import type { DealCancellation } from "@/lib/api/deals";
import { Notice } from "@/ui";

import { dayOf } from "./wording";

/** Кой е отменил сделката, кога и защо. */
export function CancelledNote({ cancellation }: { cancellation: DealCancellation }) {
  const who = cancellation.side === "firm" ? "deals.cancelled.byFirm" : "deals.cancelled.byCouple";
  return (
    <Notice tone="warning" title={t("deals.cancelled.title")}>
      <p>{t(who, { date: dayOf(cancellation.at) })}</p>
      <p className="pt-1 font-bold">{t("deals.cancelled.reason")}</p>
      <p className="whitespace-pre-line text-ink [overflow-wrap:anywhere]">{cancellation.reason}</p>
      <p className="pt-1">{t("deals.cancelled.note")}</p>
    </Notice>
  );
}
