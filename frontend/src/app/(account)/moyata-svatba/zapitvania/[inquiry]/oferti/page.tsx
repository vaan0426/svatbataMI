import type { Metadata } from "next";

import { t } from "@/i18n";
import { OffersScreen } from "@/modules/be/inquiries/OffersScreen";

// Офертите по едно запитване една до друга. Модул: BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.offers"),
};

export default async function InquiryOffersPage(props: PageProps<"/moyata-svatba/zapitvania/[inquiry]/oferti">) {
  const [{ inquiry }, query] = await Promise.all([props.params, props.searchParams]);
  return <OffersScreen rawInquiry={inquiry} query={query} />;
}
