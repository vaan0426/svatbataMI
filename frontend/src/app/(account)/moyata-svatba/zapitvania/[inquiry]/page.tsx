import type { Metadata } from "next";

import { t } from "@/i18n";
import { InquiryScreen } from "@/modules/be/inquiries/InquiryScreen";

// Едно запитване с разговорите. Модул: BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.inquiry"),
};

export default async function InquiryPage(props: PageProps<"/moyata-svatba/zapitvania/[inquiry]">) {
  const [{ inquiry }, query] = await Promise.all([props.params, props.searchParams]);
  return <InquiryScreen rawInquiry={inquiry} query={query} />;
}
