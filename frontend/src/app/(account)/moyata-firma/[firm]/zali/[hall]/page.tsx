import type { Metadata } from "next";

import { t } from "@/i18n";
import { HallScreen } from "@/modules/res/HallScreen";

// Една зала с подредбите ѝ — модул RES. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("res.pages.hall"),
};

export default async function VenueHallPage(props: PageProps<"/moyata-firma/[firm]/zali/[hall]">) {
  const [{ firm, hall }, query] = await Promise.all([props.params, props.searchParams]);
  return <HallScreen rawFirm={firm} rawHall={hall} query={query} />;
}
