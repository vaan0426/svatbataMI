import type { Metadata } from "next";

import { t } from "@/i18n";
import { CoupleDealScreen } from "@/modules/be/deals/couple/CoupleDealScreen";

// Картонът на една сделка на двойката — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.deal"),
};

export default async function CoupleDealPage(props: PageProps<"/moyata-svatba/sdelki/[deal]">) {
  const [{ deal }, query] = await Promise.all([props.params, props.searchParams]);
  return <CoupleDealScreen rawDeal={deal} query={query} />;
}
