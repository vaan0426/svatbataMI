import type { Metadata } from "next";

import { t } from "@/i18n";
import { MyFirmScreen } from "@/modules/be/account/MyFirmScreen";

// „Моята фирма“ — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.myFirm"),
};

export default async function MyFirmPage(props: PageProps<"/moyata-firma">) {
  return <MyFirmScreen query={await props.searchParams} />;
}
