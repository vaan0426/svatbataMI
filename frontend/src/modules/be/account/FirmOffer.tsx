import { t, type MessageKey } from "@/i18n";
import { Card, ComingHint, LockIcon, PlanMark } from "@/ui";

// The free and paid parts for firms. No prices: the paid ones are not sold yet. What is not
// there yet carries the "coming" mark.

const FREE: { key: MessageKey; coming: boolean }[] = [
  // The firm keeps its own page: description, address, prices and services.
  { key: "firmHome.offer.free.showcase", coming: false },
  { key: "firmHome.offer.free.photos", coming: true },
  // The firm's inquiries screen exists.
  { key: "firmHome.offer.free.chat", coming: false },
];
const PAID: MessageKey[] = ["firmHome.offer.paid.ads", "firmHome.offer.paid.clients", "firmHome.offer.paid.shop"];

export function FirmOffer() {
  return (
    <section aria-labelledby="offer-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="offer-title" className="text-26">
          {t("firmHome.offer.title")}
        </h2>
        <p className="text-14 text-muted">{t("firmHome.offer.lead")}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-18 font-bold">{t("firmHome.offer.freeTitle")}</h3>
            <PlanMark kind="free" />
          </div>
          <ul className="flex flex-col gap-2">
            {FREE.map(({ key, coming }) => (
              <li key={key} className="rounded-control bg-tint px-3 py-2.5 text-14 font-semibold">
                {t(key)} {coming ? <ComingHint className="font-normal text-muted" /> : null}
              </li>
            ))}
          </ul>
        </Card>
        <Card tone="paid">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-18 font-bold">{t("firmHome.offer.paidTitle")}</h3>
            <PlanMark kind="paid" />
          </div>
          <ul className="flex flex-col gap-2">
            {PAID.map((key) => (
              <li key={key} className="flex items-center gap-2 rounded-control bg-tint px-3 py-2.5 text-14 font-semibold">
                <LockIcon className="size-[18px] shrink-0 text-paid-text" />
                <span>
                  {t(key)} <ComingHint className="font-normal text-muted" />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-14 font-bold text-muted">{t("firmHome.offer.notForSale")}</p>
        </Card>
      </div>
    </section>
  );
}
