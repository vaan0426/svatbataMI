import type { Metadata } from "next";

import { t } from "@/i18n";
import { InquiryScreen } from "@/modules/be/firmInquiries/InquiryScreen";

// Едно запитване с разговора по него — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmInquiries.pages.one"),
};

export default async function FirmInquiryPage(props: PageProps<"/moyata-firma/[firm]/zapitvania/[inquiry]">) {
  const [{ firm, inquiry }, query] = await Promise.all([props.params, props.searchParams]);
  return <InquiryScreen rawFirm={firm} rawInquiry={inquiry} query={query} />;
}
