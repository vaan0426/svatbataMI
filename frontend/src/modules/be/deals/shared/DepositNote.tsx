import { t } from "@/i18n";
import type { DealDetail } from "@/lib/api/deals";
import { Notice } from "@/ui";

// After a second accepted offer the instalments with marks stay as they were
// (backend/apps/deals/services.py, _plan_instalments), so the deposit above and the one below
// can differ. Both sides see why.

export function DepositNote({ deal }: { deal: Pick<DealDetail, "version" | "instalments"> }) {
  const { number, terms } = deal.version;
  const deposit = deal.instalments.find((row) => row.kind === "deposit" && row.currency === terms.offer.currency);
  if (number < 2 || !deposit || Number(deposit.amount) === Number(terms.offer.deposit_amount)) return null;
  return <Notice>{t("deals.instalments.keptDeposit")}</Notice>;
}
