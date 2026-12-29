import type { Metadata } from "next";

import { t } from "@/i18n";
import { PageScreen } from "@/modules/be/firmPage/PageScreen";

// „Страница на фирмата“ — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmPage.pages.page"),
};

export default async function FirmOwnerPage(props: PageProps<"/moyata-firma/[firm]/stranitsa">) {
  const { firm } = await props.params;
  return <PageScreen rawFirm={firm} />;
}
