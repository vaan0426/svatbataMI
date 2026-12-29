import { t } from "@/i18n";
import type { Wedding } from "@/lib/api/types";

import { budgetText, guestsText, needsDay, whenText } from "./when";

// „Основни данни“ като редове за четене — блокът горе в „Моята сватба“ и страницата
// „Основни данни“ показват едно и също. Празното се казва с думи. Редът за бюджета го има
// само за човек с право да гледа сметката (сървърът и без това не праща сумата на другите).
// Редът е като във въпросите без регистрация: къде, бюджет, гости, кога.

export function BasicsRows({
  wedding,
  cityName,
  showBudget,
}: {
  wedding: Wedding;
  /** Името на града на български; null — още не е избран или не знаем името. */
  cityName: string | null;
  showBudget: boolean;
}) {
  const rows: Array<{ label: string; value: string | null }> = [
    { label: t("wedding.basics.rows.name"), value: wedding.title },
    {
      label: t("wedding.basics.rows.city"),
      value: cityName ?? (wedding.city ? t("wedding.basics.cityUnnamed") : null),
    },
  ];
  if (showBudget) {
    rows.push({
      label: t("wedding.basics.rows.budget"),
      value: budgetText(wedding.budget_from, wedding.budget_total, wedding.currency),
    });
  }
  rows.push(
    { label: t("wedding.basics.rows.guests"), value: guestsText(wedding) },
    { label: t("wedding.basics.rows.date"), value: whenText(wedding) },
  );

  return (
    <>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ label, value }) => (
          <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
            <dt className="text-13 font-bold text-muted">{label}</dt>
            <dd className={value ? "text-16 font-bold" : "text-16 text-muted"}>{value ?? t("wedding.basics.notSaid")}</dd>
          </div>
        ))}
      </dl>
      {needsDay(wedding) ? <p className="text-14 text-muted">{t("wedding.ranges.approximate")}</p> : null}
    </>
  );
}
