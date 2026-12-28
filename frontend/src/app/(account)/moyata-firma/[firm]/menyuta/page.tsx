import type { Metadata } from "next";

import { t } from "@/i18n";
import { MenusScreen } from "@/modules/res/MenusScreen";

// „Менюта“ на един ресторант — модул RES. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("res.pages.menus"),
};

export default async function VenueMenusPage(props: PageProps<"/moyata-firma/[firm]/menyuta">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <MenusScreen rawFirm={firm} query={query} />;
}
