import type { Metadata } from "next";

import { t } from "@/i18n";
import { CoupleDealsScreen } from "@/modules/be/deals/couple/CoupleDealsScreen";

// „Сделки“ на двойката — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.deals"),
};

export default async function CoupleDealsPage() {
  return <CoupleDealsScreen />;
}
