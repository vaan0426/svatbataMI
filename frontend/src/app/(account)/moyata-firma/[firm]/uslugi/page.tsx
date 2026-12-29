import type { Metadata } from "next";

import { t } from "@/i18n";
import { PackagesScreen } from "@/modules/be/firmPage/PackagesScreen";

// „Услуги и цени“ на една фирма — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmPage.pages.packages"),
};

export default async function FirmPackagesPage(props: PageProps<"/moyata-firma/[firm]/uslugi">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <PackagesScreen rawFirm={firm} query={query} />;
}
