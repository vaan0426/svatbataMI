import { t } from "@/i18n";
import { Notice } from "@/ui";

/** Помощник в чужда сватба: запитванията не са за него и за гледане. */
export function ListGateNote() {
  return <Notice tone="info">{t("inquiries.list.helper")}</Notice>;
}
