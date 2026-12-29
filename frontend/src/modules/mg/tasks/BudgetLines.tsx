import { t } from "@/i18n";
import type { WeddingBudgetWithLines } from "@/lib/api/tasks";
import type { WeddingBudget } from "@/lib/api/types";
import { formatDate, formatMoney } from "@/lib/format";

import { loadedPrice } from "./money";

// Редовете на „Услуги“ в таблицата с разходите: по един за всяка задача с избрана фирма.
// Сумата на реда е тази, с която влиза в сбора: договорената, а без нея — плануваната.

const cell = "border-b border-line py-2 pr-2.5";

export function BudgetLineRows({ budget }: { budget: WeddingBudget }) {
  const lines = (budget as WeddingBudgetWithLines).lines ?? [];
  return lines.map((line) => {
    const amount = loadedPrice(line.agreed) ?? loadedPrice(line.planned);
    const paid = loadedPrice(line.paid);
    const due = formatDate(line.due_date);
    const notes = [
      paid ? t("tasks.costs.paid", { amount: formatMoney(paid, budget.currency) ?? "" }) : null,
      due ? t("tasks.costs.due", { date: due }) : null,
      line.is_private ? t("tasks.costs.hidden") : null,
    ].filter(Boolean);
    return (
      <tr key={line.id}>
        <th scope="row" className={`${cell} pl-6 text-left font-normal [overflow-wrap:anywhere]`}>
          {line.title}
          {notes.length > 0 ? <span className="block text-12 text-muted">{notes.join(" \u00b7 ")}</span> : null}
        </th>
        <td className={`${cell} text-right align-top ${amount ? "" : "text-muted"}`}>
          {amount ? formatMoney(amount, budget.currency) : t("tasks.costs.noPrice")}
        </td>
      </tr>
    );
  });
}
