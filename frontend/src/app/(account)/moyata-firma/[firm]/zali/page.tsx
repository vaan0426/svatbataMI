import type { Metadata } from "next";

import { t } from "@/i18n";
import { HallsScreen } from "@/modules/res/HallsScreen";

// „Зали и подредби“ на един ресторант — модул RES. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("res.pages.halls"),
};

export default async function VenueHallsPage(props: PageProps<"/moyata-firma/[firm]/zali">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <HallsScreen rawFirm={firm} query={query} />;
}
