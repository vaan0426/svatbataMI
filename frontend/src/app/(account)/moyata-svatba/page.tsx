import type { Metadata } from "next";

import { t } from "@/i18n";
import { MyWeddingScreen } from "@/modules/mg/MyWeddingScreen";

// „Моята сватба“ — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.myWedding"),
};

export default async function MyWeddingPage(props: PageProps<"/moyata-svatba">) {
  return <MyWeddingScreen query={await props.searchParams} />;
}
