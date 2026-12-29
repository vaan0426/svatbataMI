import type { Metadata } from "next";

import { t } from "@/i18n";
import { FirmDealScreen } from "@/modules/be/deals/firm/FirmDealScreen";

// Картонът на една сделка на фирмата — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.deal"),
};

export default async function FirmDealPage(props: PageProps<"/moyata-firma/[firm]/sdelki/[deal]">) {
  const [{ firm, deal }, query] = await Promise.all([props.params, props.searchParams]);
  return <FirmDealScreen rawFirm={firm} rawDeal={deal} query={query} />;
}
