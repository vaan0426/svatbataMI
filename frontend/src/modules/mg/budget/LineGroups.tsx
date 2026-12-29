import Link from "next/link";

import { t } from "@/i18n";
import type { BudgetLine } from "@/lib/api/tasks";
import type { BudgetGroup, Money } from "@/lib/api/types";
import { categoryLabel } from "@/lib/categories";
import { formatDate, formatMoney } from "@/lib/format";
import { budgetHref } from "@/lib/routes";
import { Badge, Card, Icon, KindIcon, cx } from "@/ui";

import { loadedPrice } from "../tasks/money";

// Разходите по вид — в реда на сървъра. Сборът за вида е от него; сайтът не събира нищо.
// Редовете са само тези, които гледащият вижда; чужда изненада не идва дотук.

const ROW_LINK = "inline-flex min-h-11 items-center px-1 font-bold underline";

export interface LineGroup {
  category: string;
  /** null — по-стар сървър не праща сборовете по вид. */
  amount: Money | null;
  lines: BudgetLine[];
}

/** Видовете в реда на сървъра; вид без сбор (по-стар сървър) идва след тях, по реда на редовете. */
export function groupLines(lines: readonly BudgetLine[], groups: readonly BudgetGroup[] = []): LineGroup[] {
  const kinds = [...new Set([...groups.map((group) => group.category), ...lines.map((line) => line.category)])];
  return kinds
    .map((category) => ({
      category,
      amount: groups.find((group) => group.category === category)?.amount ?? null,
      lines: lines.filter((line) => line.category === category),
    }))
    .filter((group) => group.lines.length > 0);
}

function Line({ line, currency, canWrite }: { line: BudgetLine; currency: string; canWrite: boolean }) {
  const titleId = `razhod-${line.id}`;
  const money = (value: Money) => formatMoney(loadedPrice(value), currency);
  const planned = money(line.planned);
  const agreed = money(line.agreed);
  const facts: Array<[string, string | null]> = [
    [t("budget.line.planned"), planned],
    [t("budget.line.agreed"), agreed],
    [t("budget.line.paid"), money(line.paid)],
    [t("budget.line.due"), formatDate(line.due_date)],
  ];
  const fromTask = line.task !== null;

  return (
    <li className="flex min-w-0 flex-col gap-2 border-t border-line pt-3">
      <h4 id={titleId} className="font-sans text-16 font-bold [overflow-wrap:anywhere]">
        {line.title || categoryLabel(line.category)}
      </h4>
      {fromTask || line.is_private ? (
        <p className="flex flex-wrap items-center gap-2">
          {fromTask ? <Badge tone="outline">{t("budget.line.fromTask")}</Badge> : null}
          {line.is_private ? (
            <Badge tone="outline">
              <Icon name="lock" className="size-4" />
              {t("tasks.costs.hidden")}
            </Badge>
          ) : null}
        </p>
      ) : null}
      {planned || agreed ? null : <p className="text-14 text-muted">{t("tasks.costs.noPrice")}</p>}
      {facts.some(([, value]) => value) ? (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-14">
          {facts.map(([label, value]) =>
            value ? (
              <div key={label} className="flex gap-1.5">
                <dt className="text-muted">{label}:</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      ) : null}
      {canWrite ? (
        <div className="flex flex-wrap gap-4">
          <Link
            href={budgetHref({ edit: line.id })}
            prefetch={false}
            className={ROW_LINK}
            aria-label={t("budget.line.editName", { name: line.title })}
          >
            {t("budget.line.edit")}
          </Link>
          <Link
            href={budgetHref({ remove: line.id })}
            prefetch={false}
            className={cx(ROW_LINK, "text-error hover:text-error")}
            aria-label={t("budget.line.removeName", { name: line.title })}
          >
            {t("budget.line.remove")}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

export function LineGroups({
  lines,
  groups,
  currency,
  canWrite,
}: {
  lines: readonly BudgetLine[];
  groups: readonly BudgetGroup[] | undefined;
  currency: string;
  canWrite: boolean;
}) {
  return (
    <section aria-labelledby="lines-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="lines-title" className="text-26">
          {t("budget.groups.title")}
        </h2>
        <p className="max-w-lead text-14 text-muted">{t("budget.groups.lead")}</p>
      </div>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {groupLines(lines, groups).map((group) => (
          <Card key={group.category} padding="sm">
            <div className="flex items-center gap-3">
              <KindIcon kind={group.category} />
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <h3 className="text-18 font-bold">{categoryLabel(group.category)}</h3>
                {group.amount === null ? null : (
                  <p className="text-14">
                    {t("budget.groups.subtotal")} <span className="font-bold">{formatMoney(group.amount, currency)}</span>
                  </p>
                )}
              </div>
            </div>
            <ul className="flex flex-col gap-3">
              {group.lines.map((line) => (
                <Line key={line.id} line={line} currency={currency} canWrite={canWrite} />
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </section>
  );
}
