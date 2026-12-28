import type { Metadata } from "next";

import { t } from "@/i18n";
import { MenuScreen } from "@/modules/res/MenuScreen";

// Едно меню с ястията и алергените му — модул RES. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("res.pages.menu"),
};

export default async function VenueMenuPage(props: PageProps<"/moyata-firma/[firm]/menyuta/[menu]">) {
  const [{ firm, menu }, query] = await Promise.all([props.params, props.searchParams]);
  return <MenuScreen rawFirm={firm} rawMenu={menu} query={query} />;
}
