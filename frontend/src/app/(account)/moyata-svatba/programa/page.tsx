import type { Metadata } from "next";

import { t } from "@/i18n";
import { ProgrammeScreen } from "@/modules/mg/programme/ProgrammeScreen";

// „Програма на деня“ — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.programme"),
};

export default async function ProgrammePage(props: PageProps<"/moyata-svatba/programa">) {
  return <ProgrammeScreen query={await props.searchParams} />;
}
