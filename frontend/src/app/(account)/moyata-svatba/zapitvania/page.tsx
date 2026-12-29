import type { Metadata } from "next";

import { t } from "@/i18n";
import { DONE_PARAM } from "@/lib/routes";
import { InquiriesScreen } from "@/modules/be/inquiries/InquiriesScreen";
import { SENT } from "@/modules/be/inquiries/steps";

// Запитванията на двойката. Модул: BE. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.inquiries"),
};

export default async function InquiriesPage(props: PageProps<"/moyata-svatba/zapitvania">) {
  const query = await props.searchParams;
  const page = typeof query.page === "string" && /^\d{1,4}$/.test(query.page) ? Math.max(1, Number(query.page)) : 1;
  return <InquiriesScreen sent={query[DONE_PARAM] === SENT} page={page} />;
}
