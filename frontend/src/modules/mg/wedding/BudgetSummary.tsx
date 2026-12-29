import { Fragment } from "react";

import { t, tn } from "@/i18n";
import type { WeddingBudget } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { Card, Notice } from "@/ui";

import { BudgetLineRows } from "../tasks/BudgetLines";

// Сборът на сметката от GET /api/weddings/<id>/budget/ — само за четене.
// Таблица с две колони: побира се и на телефон (360 px).

/** Нулева ли е цялата сметка (нищо още не е избрано или вписано). */
export function isEmptyBudget(budget: WeddingBudget): boolean {
  // Без превръщане в число: сумата е низ като "0.00".
  return [budget.food, budget.hall, budget.services, budget.reserve, budget.total].every((value) =>
    /^-?0*(?:\.0*)?$/.test(value.trim()),
  );
}

export function BudgetSummary({ budget }: { budget: WeddingBudget }) {
  const money = (value: string | null) => formatMoney(value, budget.currency) ?? "—";
  // Скрита от ресторанта сума не се пише като „0 €“.
  const rows: Array<[string, string]> = [
    [t("wedding.budget.food"), money(budget.food)],
    [t("wedding.budget.hall"), budget.hall_on_request ? t("wedding.budget.hallOnRequest") : money(budget.hall)],
    [t("wedding.budget.services"), money(budget.services)],
    [t("wedding.budget.reserve"), money(budget.reserve)],
  ];
  const cell = "border-b border-line px-2.5 py-2.5";

  return (
    <Card>
      <p className="text-14 text-muted">{t("wedding.budget.lead")}</p>
      {budget.over_budget ? <Notice tone="warning">{t("wedding.budget.overBudget")}</Notice> : null}
      <table className="w-full border-separate border-spacing-0 text-14">
        <caption className="sr-only">{t("wedding.budget.title")}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${cell} text-left text-12 font-bold text-muted`}>
              {t("wedding.budget.item")}
            </th>
            <th scope="col" className={`${cell} text-right text-12 font-bold text-muted`}>
              {t("wedding.budget.amount")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, value]) => (
            <Fragment key={label}>
              <tr>
                <th scope="row" className={`${cell} text-left font-bold`}>
                  {label}
                </th>
                <td className={`${cell} text-right font-bold`}>{value}</td>
              </tr>
              {label === t("wedding.budget.services") ? <BudgetLineRows budget={budget} /> : null}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" className="border-t border-line-strong px-2.5 py-2.5 text-left text-16 font-bold">
              {t("wedding.budget.total")}
            </th>
            <td className="border-t border-line-strong px-2.5 py-2.5 text-right text-18 font-extrabold text-main">
              {money(budget.total)}
            </td>
          </tr>
        </tfoot>
      </table>
      {budget.hall_on_request ? <p className="text-14 font-semibold">{t("wedding.budget.hallOnRequestNote")}</p> : null}
      <dl className="grid gap-2 text-14 sm:grid-cols-3">
        <div className="rounded-control bg-tint px-3 py-2.5">
          <dt className="text-12 font-bold text-muted">{t("wedding.budget.budgetTotal")}</dt>
          <dd className="font-bold">{budget.budget_total ? money(budget.budget_total) : t("wedding.budget.budgetNotSet")}</dd>
        </div>
        <div className="rounded-control bg-tint px-3 py-2.5">
          <dt className="text-12 font-bold text-muted">{t("wedding.budget.paid")}</dt>
          <dd className="font-bold">{money(budget.paid)}</dd>
        </div>
        <div className="rounded-control bg-tint px-3 py-2.5">
          <dt className="text-12 font-bold text-muted">{t("wedding.budget.remaining")}</dt>
          <dd className="font-bold">{money(budget.remaining)}</dd>
        </div>
      </dl>
      <p className="text-13 text-muted">
        {t("wedding.budget.guestCount", { guests: tn("common.count.guests", budget.guest_count) })}
      </p>
      {isEmptyBudget(budget) ? <p className="text-13 text-muted">{t("wedding.budget.zeroNote")}</p> : null}
    </Card>
  );
}
