import type { Metadata } from "next";

import { t } from "@/i18n";
import { StepsScreen } from "@/modules/be/firmPage/StepsScreen";

// „Първи стъпки“ на една фирма — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmPage.pages.steps"),
};

export default async function FirmStepsPage(props: PageProps<"/moyata-firma/[firm]/stapki">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <StepsScreen rawFirm={firm} query={query} />;
}
