import { t } from "@/i18n";
import type { FirmDealRow } from "@/lib/api/deals";

import { day } from "../shared/wording";

// Фирмата не получава имена: сделката се назовава с деня на сватбата и града от запитването.

export function weddingTitle(deal: Pick<FirmDealRow, "event_date">): string {
  return deal.event_date ? t("deals.firm.weddingOn", { date: day(deal.event_date) }) : t("deals.firm.weddingNoDate");
}

export function cityName(deal: Pick<FirmDealRow, "city">): string {
  return deal.city?.name || t("deals.firm.noCity");
}
