import { t, type MessageKey } from "@/i18n";
import { Card, ComingHint, LockIcon, PlanMark } from "@/ui";

// „Безплатно и платено за фирмите“ — какво ще получат фирмите. Без цени: платеното
// още не се продава. Нищо от това още не е готово — всяко носи „(предстои)“.

const FREE: MessageKey[] = ["firmHome.offer.free.showcase", "firmHome.offer.free.photos", "firmHome.offer.free.chat"];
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
            {FREE.map((key) => (
              <li key={key} className="rounded-control bg-tint px-3 py-2.5 text-14 font-semibold">
                {t(key)} <ComingHint className="font-normal text-muted" />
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
