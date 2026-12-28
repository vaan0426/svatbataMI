import type { Metadata } from "next";

import { t } from "@/i18n";
import { LayoutScreen } from "@/modules/res/LayoutScreen";

// Една подредба с масите ѝ — модул RES. Страницата само сглобява екрана.
// Папката е [arrangement], за да не се бърка с файла layout.tsx на Next.js.
export const metadata: Metadata = {
  title: t("res.pages.layout"),
};

export default async function VenueLayoutPage(props: PageProps<"/moyata-firma/[firm]/zali/[hall]/[arrangement]">) {
  const [{ firm, hall, arrangement }, query] = await Promise.all([props.params, props.searchParams]);
  return <LayoutScreen rawFirm={firm} rawHall={hall} rawLayout={arrangement} query={query} />;
}
