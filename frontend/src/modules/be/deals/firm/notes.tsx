import { t } from "@/i18n";
import type { MeBusiness } from "@/lib/api/types";
import { Notice } from "@/ui";

// Бележките над съдържанието на двата екрана на фирмата.

/** Виждат ли двойките фирмата в момента. Сделките ѝ остават и когато не я виждат. */
function isListed(firm: MeBusiness): boolean {
  return firm.status === "approved" && firm.is_listed !== false;
}

export function FirmNotes({ firm, unverified }: { firm: MeBusiness; unverified: boolean }) {
  return (
    <>
      {unverified ? <Notice tone="warning">{t("errors.emailNotVerified")}</Notice> : null}
      {isListed(firm) ? null : <Notice>{t("deals.firm.notListed")}</Notice>}
    </>
  );
}
