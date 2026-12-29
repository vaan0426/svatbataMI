import type { Metadata } from "next";

import { t } from "@/i18n";
import { FirmDealsScreen } from "@/modules/be/deals/firm/FirmDealsScreen";

// „Сделки“ на една фирма — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.deals"),
};

export default async function FirmDealsPage(props: PageProps<"/moyata-firma/[firm]/sdelki">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <FirmDealsScreen rawFirm={firm} query={query} />;
}
