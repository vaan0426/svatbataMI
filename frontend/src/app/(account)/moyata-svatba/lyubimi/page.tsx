import type { Metadata } from "next";

import { t } from "@/i18n";
import { FavouritesScreen } from "@/modules/be/favourites/FavouritesScreen";

// „Любими“ на двойката. Модул: BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("favourites.title"),
};

export default async function FavouritesPage(props: PageProps<"/moyata-svatba/lyubimi">) {
  return <FavouritesScreen query={await props.searchParams} />;
}
