import { t } from "@/i18n";
import type { MeWedding, Wedding } from "@/lib/api/types";
import { formatDaysLeft } from "@/lib/format";

import { planCard } from "./plan";
import { guestsText, monthPassed, whenForm, whenPassed, whenText } from "./when";

// Горната част на „Моята сватба“: името (единственото h1), датата с оставащите дни,
// градът, броят гости и картата „Вашият план“ — без цена. Бяла карта с тънка рамка.

export function WeddingHero({
  wedding,
  me,
  cityName,
  now,
}: {
  wedding: Wedding;
  me: MeWedding | null;
  /** Името на града на български; null — още не е избран или не знаем името. */
  cityName: string | null;
  now?: Date;
}) {
  const date = whenText(wedding);
  // Оставащи дни се броят само до избран ден — не до последния ден на месец или до вариант.
  // Минал месец е минала сватба и се казва както при точна дата.
  const left =
    whenForm(wedding) === "exact" || monthPassed(wedding, now) ? formatDaysLeft(wedding.date, now) : null;
  const passed = whenPassed(wedding, now);
  const guests = guestsText(wedding);
  const plan = planCard(me?.plan);
  const role =
    me?.my_role === "partner"
      ? t("wedding.summary.rolePartner")
      : me?.my_role === "helper"
        ? t("wedding.summary.roleHelper")
        : me?.my_role === "owner"
          ? t("wedding.summary.roleOwner")
          : null;
  const chip = "rounded-full bg-tint px-3 py-1 text-14 font-semibold text-ink";

  return (
    <section
      aria-labelledby="wedding-title"
      className="flex flex-wrap items-center justify-between gap-4 rounded-panel border border-line bg-surface p-5 shadow-card sm:p-6"
    >
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-3">
        <p className="text-13 font-bold uppercase tracking-[0.12em] text-main">{t("wedding.eyebrow")}</p>
        <h1 id="wedding-title" className="text-26 [overflow-wrap:anywhere] sm:text-34">
          {wedding.title}
        </h1>
        <ul className="flex flex-wrap gap-2">
          {date ? (
            <>
              <li className={chip}>{date}</li>
              {left ? <li className={chip}>{left}</li> : null}
              {passed ? <li className={chip}>{t("wedding.ranges.passed")}</li> : null}
            </>
          ) : (
            <li className={chip}>{t("wedding.summary.dateUnknown")}</li>
          )}
          <li className={chip}>{cityName ?? t("wedding.summary.cityUnknown")}</li>
          {guests ? <li className={chip}>{guests}</li> : null}
        </ul>
        {role ? <p className="text-14 text-muted">{role}</p> : null}
      </div>
      <div className="flex flex-col gap-1 rounded-button-lg border border-line bg-surface px-[18px] py-3.5">
        <span className="text-13 font-bold text-muted">{t("wedding.planCard.label")}</span>
        <span className="font-display text-21 font-bold">{plan.name}</span>
        {plan.note ? <span className="text-13 text-muted">{plan.note}</span> : null}
      </div>
    </section>
  );
}
