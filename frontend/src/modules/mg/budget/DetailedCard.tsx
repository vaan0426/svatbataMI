import { t } from "@/i18n";
import { ComingSoon, PlanMark } from "@/ui";

// Платената част „Детайлни разходи“ още я няма: казва се честно, без бутон.

export function DetailedCard() {
  return (
    <ComingSoon module="MG" sign="budget" title={t("budget.detailed.title")}>
      <div className="flex flex-col gap-3">
        <p>{t("budget.detailed.text")}</p>
        <PlanMark kind="locked" label={t("budget.detailed.notForSale")} />
      </div>
    </ComingSoon>
  );
}
