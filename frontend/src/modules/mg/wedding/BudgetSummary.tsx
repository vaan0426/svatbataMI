import { Fragment } from "react";

import { t, tn } from "@/i18n";
import type { WeddingBudget } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { Card, Notice } from "@/ui";

import { budgetText } from "./when";

// Сборът на сметката от GET /api/weddings/<id>/budget/ — само за четене.
// Таблица с две колони: побира се и на телефон (360 px). Отделните разходи са на екрана „Разходи“;
// тук са само сборовете. Всички суми са на сървъра — сайтът не събира нищо.

/** Нулева ли е цялата сметка (нищо още не е избрано или вписано). */
export function isEmptyBudget(budget: WeddingBudget): boolean {
  // Без превръщане в число: сумата е низ като "0.00".
  return [budget.food, budget.hall, budget.services, budget.reserve, budget.total].every((value) =>
    /^-?0*(?:\.0*)?$/.test(value.trim()),
  );
}

/** Перата и общото; със `split` — под „Услуги“ колко е договорено и колко само планувано. */
export function BudgetTable({ budget, split = false }: { budget: WeddingBudget; split?: boolean }) {
  const money = (value: string | null) => formatMoney(value, budget.currency) ?? "—";
  // Скрита от ресторанта сума не се пише като „0 €“.
  const rows: Array<[string, string, string]> = [
    ["food", t("wedding.budget.food"), money(budget.food)],
    ["hall", t("wedding.budget.hall"), budget.hall_on_request ? t("wedding.budget.hallOnRequest") : money(budget.hall)],
    ["services", t("wedding.budget.services"), money(budget.services)],
    ["reserve", t("wedding.budget.reserve"), money(budget.reserve)],
  ];
  // По-стар сървър не праща разбивката: тогава под „Услуги“ няма нищо.
  const parts: Array<[string, string]> =
    split && budget.services_agreed !== undefined && budget.services_planned !== undefined
      ? [
          [t("budget.totals.agreed"), money(budget.services_agreed)],
          [t("budget.totals.planned"), money(budget.services_planned)],
        ]
      : [];
  const cell = "border-b border-line px-2.5 py-2.5";

  return (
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
        {rows.map(([key, label, value]) => (
          <Fragment key={key}>
            <tr>
              <th scope="row" className={`${cell} text-left font-bold`}>
                {label}
              </th>
              <td className={`${cell} text-right font-bold`}>{value}</td>
            </tr>
            {key === "services"
              ? parts.map(([part, amount]) => (
                  <tr key={part}>
                    <th scope="row" className="border-b border-line py-2 pr-2.5 pl-6 text-left font-normal">
                      {part}
                    </th>
                    <td className="border-b border-line px-2.5 py-2 text-right">{amount}</td>
                  </tr>
                ))
              : null}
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
  );
}

/** Изреченията под таблицата: залата при запитване, за колко гости и защо е нула. */
export function BudgetNotes({ budget }: { budget: WeddingBudget }) {
  return (
    <>
      {budget.hall_on_request ? <p className="text-14 font-semibold">{t("wedding.budget.hallOnRequestNote")}</p> : null}
      <p className="text-13 text-muted">
        {t("wedding.budget.guestCount", { guests: tn("common.count.guests", budget.guest_count) })}
      </p>
      {isEmptyBudget(budget) ? <p className="text-13 text-muted">{t("wedding.budget.zeroNote")}</p> : null}
    </>
  );
}

export function BudgetSummary({ budget }: { budget: WeddingBudget }) {
  const money = (value: string | null) => formatMoney(value, budget.currency) ?? "—";

  return (
    <Card>
      <p className="text-14 text-muted">{t("wedding.budget.lead")}</p>
      {budget.over_budget ? <Notice tone="warning">{t("wedding.budget.overBudget")}</Notice> : null}
      <BudgetTable budget={budget} />
      <dl className="grid gap-2 text-14 sm:grid-cols-3">
        <div className="rounded-control bg-tint px-3 py-2.5">
          <dt className="text-12 font-bold text-muted">{t("wedding.budget.budgetTotal")}</dt>
          <dd className="font-bold">
            {budgetText(budget.budget_from, budget.budget_total, budget.currency) ?? t("wedding.budget.budgetNotSet")}
          </dd>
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
      <BudgetNotes budget={budget} />
    </Card>
  );
}
