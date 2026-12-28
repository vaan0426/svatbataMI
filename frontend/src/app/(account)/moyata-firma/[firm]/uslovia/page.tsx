import type { Metadata } from "next";

import { t } from "@/i18n";
import { TermsScreen } from "@/modules/res/TermsScreen";

// „Условия“ на един ресторант — модул RES. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("res.pages.terms"),
};

export default async function VenueTermsPage(props: PageProps<"/moyata-firma/[firm]/uslovia">) {
  const { firm } = await props.params;
  return <TermsScreen rawFirm={firm} />;
}
