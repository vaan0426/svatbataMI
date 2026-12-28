import type { Metadata } from "next";

import { t } from "@/i18n";
import { InquiriesScreen } from "@/modules/be/firmInquiries/InquiriesScreen";

// Получените запитвания на една фирма — модул BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("firmInquiries.pages.list"),
};

export default async function FirmInquiriesPage(props: PageProps<"/moyata-firma/[firm]/zapitvania">) {
  const [{ firm }, query] = await Promise.all([props.params, props.searchParams]);
  return <InquiriesScreen rawFirm={firm} query={query} />;
}
