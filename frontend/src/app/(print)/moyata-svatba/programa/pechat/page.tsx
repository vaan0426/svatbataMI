import type { Metadata } from "next";

import { t } from "@/i18n";
import { PrintSheetScreen } from "@/modules/mg/programme/PrintSheetScreen";

// Листът за печат на програмата — модул MG. Групата (print) е без горна лента, меню и долна
// лента: на хартия и на екрана стои само листът. Тук няма loading.tsx — страницата пренасочва.
export const metadata: Metadata = {
  title: t("nav.pages.programmePrint"),
};

export default async function ProgrammePrintPage(props: PageProps<"/moyata-svatba/programa/pechat">) {
  return <PrintSheetScreen query={await props.searchParams} />;
}
