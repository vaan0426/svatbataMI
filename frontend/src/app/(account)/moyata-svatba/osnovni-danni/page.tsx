import type { Metadata } from "next";

import { t } from "@/i18n";
import { BasicsScreen } from "@/modules/mg/wedding/BasicsScreen";

// „Основни данни“ на сватбата — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("wedding.edit.title"),
};

export default async function BasicsPage(props: PageProps<"/moyata-svatba/osnovni-danni">) {
  return <BasicsScreen query={await props.searchParams} />;
}
