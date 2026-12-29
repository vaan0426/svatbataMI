import type { Metadata } from "next";

import { t } from "@/i18n";
import { NewInquiryScreen } from "@/modules/be/inquiries/NewInquiryScreen";

// Ново запитване. Модул: BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.newInquiry"),
};

export default async function NewInquiryPage(props: PageProps<"/moyata-svatba/zapitvania/novo">) {
  return <NewInquiryScreen query={await props.searchParams} />;
}
