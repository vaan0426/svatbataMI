import type { Metadata } from "next";

import { t } from "@/i18n";
import { BusyDatesScreen } from "@/modules/be/firmPage/BusyDatesScreen";

// „Заети дни“ на една фирма — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmPage.pages.busy"),
};

export default async function FirmBusyDatesPage(props: PageProps<"/moyata-firma/[firm]/zaeti-dni">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <BusyDatesScreen rawFirm={firm} query={query} />;
}
