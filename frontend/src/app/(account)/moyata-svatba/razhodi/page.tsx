import type { Metadata } from "next";

import { t } from "@/i18n";
import { BudgetScreen } from "@/modules/mg/budget/BudgetScreen";

// „Разходи“ на сватбата — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.budget"),
};

export default async function BudgetPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <BudgetScreen query={await searchParams} />;
}
