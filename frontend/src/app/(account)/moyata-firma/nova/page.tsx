import type { Metadata } from "next";

import { t } from "@/i18n";
import { NewFirmScreen } from "@/modules/be/firmPage/NewFirmScreen";

// „Нова фирма“ — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmPage.pages.new"),
};

export default async function NewFirmPage() {
  return <NewFirmScreen />;
}
