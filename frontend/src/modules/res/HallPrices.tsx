import { t } from "@/i18n";
import type { VenueHall } from "@/lib/api/venues";
import { formatAmount, formatMoney } from "@/lib/format";

/** Наемът и минималната консумация на залата. Нулев наем е „Без наем“. */
export function HallPrices({ hall, currency }: { hall: VenueHall; currency: string }) {
  const free = formatAmount(hall.rental_price) === "0";
  const minSpend = formatMoney(hall.min_spend, currency);
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-14">
      <span>{free ? t("res.hall.noRent") : t("res.hall.rent", { amount: formatMoney(hall.rental_price, currency) ?? "" })}</span>
      {minSpend ? <span>{t("res.hall.minSpendLine", { amount: minSpend })}</span> : null}
    </p>
  );
}
