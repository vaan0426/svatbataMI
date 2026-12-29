import Link from "next/link";

import { t } from "@/i18n";
import type { WeddingBudget } from "@/lib/api/types";
import { formatMoney } from "@/lib/format";
import { Card, Notice, cx } from "@/ui";

import { BudgetNotes, BudgetTable } from "../wedding/BudgetSummary";
import { budgetText } from "../wedding/when";

// Горната част на „Разходи“: сметнатото спрямо бюджета и от какво се събира.
// Всички суми са на сървъра — сайтът не събира и не изважда нищо.

function Tile({ label, value, strong = false, wide = false }: { label: string; value: string; strong?: boolean; wide?: boolean }) {
  return (
    <div className={cx("rounded-control bg-tint px-3 py-2.5", wide && "sm:col-span-2")}>
      <dt className="text-12 font-bold text-muted">{label}</dt>
      <dd className={strong ? "text-21 font-extrabold text-main" : "text-16 font-bold"}>{value}</dd>
    </div>
  );
}

export function BudgetCard({ budget, changeHref }: { budget: WeddingBudget; changeHref: string | null }) {
  const money = (value: string | null) => formatMoney(value, budget.currency) ?? "—";
  const set = Boolean(budget.budget_total);
  // По-стар сървър не праща остатъка: тогава такова число няма. С него числата стават пет и
  // последното заема целия ред.
  const left = budget.budget_left ?? null;
  const over = left !== null && /^-0*[1-9]|^-0*\.0*[1-9]/.test(left);

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card>
        <h2 className="text-21">{t("budget.totals.title")}</h2>
        {budget.over_budget ? <Notice tone="warning">{t("wedding.budget.overBudget")}</Notice> : null}
        <dl className="grid gap-2 sm:grid-cols-2">
          <Tile label={t("budget.totals.total")} value={money(budget.total)} strong />
          {left === null ? null : (
            <Tile
              label={over ? t("budget.totals.over") : t("budget.totals.left")}
              value={money(over ? left.slice(1) : left)}
              strong
            />
          )}
          <Tile
            label={t("wedding.budget.budgetTotal")}
            value={budgetText(budget.budget_from, budget.budget_total, budget.currency) ?? t("wedding.budget.budgetNotSet")}
          />
          <Tile label={t("wedding.budget.paid")} value={money(budget.paid)} />
          <Tile label={t("wedding.budget.remaining")} value={money(budget.remaining)} wide={left !== null} />
        </dl>
        {set ? null : <p className="text-14 text-muted">{t("budget.totals.noBudget")}</p>}
        {changeHref ? (
          <Link href={changeHref} prefetch={false} className="inline-flex min-h-11 items-center self-start font-bold underline">
            {set ? t("budget.totals.change") : t("budget.totals.set")}
          </Link>
        ) : null}
      </Card>
      <Card>
        <h2 className="text-21">{t("budget.totals.table")}</h2>
        <BudgetTable budget={budget} split />
        <BudgetNotes budget={budget} />
      </Card>
    </div>
  );
}
