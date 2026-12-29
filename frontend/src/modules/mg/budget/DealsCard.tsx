import { t } from "@/i18n";
import type { DealTotals } from "@/lib/api/deals";
import { formatMoney } from "@/lib/format";
import { coupleDealsPath } from "@/lib/routes";
import { ButtonLink, Card } from "@/ui";

import { loadedPrice } from "../tasks/money";

// Уговореното по сделките стои отделно: цената по задача вече е в нейния разход, а залата и
// храната се смятат от ресторанта и менюто. Сума в общото два пъти не влиза. Приета без задача
// оферта няма разход, а отбелязаното по вноските не е в „Платено досега“ — картата казва и двете.

export function DealsCard({ deals, currency }: { deals: DealTotals | undefined; currency: string }) {
  if (!deals || (!loadedPrice(deals.agreed) && !loadedPrice(deals.marked_by_both))) return null;
  const money = (value: string) => formatMoney(value, currency) ?? "—";

  return (
    <Card as="section">
      <h2 className="text-21">{t("budget.deals.title")}</h2>
      <dl className="grid gap-2 sm:grid-cols-2">
        {(
          [
            [t("deals.summary.agreed"), deals.agreed],
            [t("deals.summary.both"), deals.marked_by_both],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-control bg-tint px-3 py-2.5">
            <dt className="text-12 font-bold text-muted">{label}</dt>
            <dd className="text-16 font-bold">{money(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-14 text-muted">{t("budget.deals.text")}</p>
      <p className="text-14 text-muted">{t("budget.deals.paidText")}</p>
      <ButtonLink href={coupleDealsPath} prefetch={false} variant="quiet" className="self-start">
        {t("budget.deals.link")}
      </ButtonLink>
    </Card>
  );
}
