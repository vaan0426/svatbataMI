import type { Metadata } from "next";

import { t } from "@/i18n";
import { PeopleScreen } from "@/modules/mg/people/PeopleScreen";

// „Гости“ — модул MG. Страницата само сглобява екрана.
export const metadata: Metadata = {
  title: t("nav.pages.people"),
};

export default async function PeoplePage(props: PageProps<"/moyata-svatba/gosti">) {
  return <PeopleScreen query={await props.searchParams} />;
}
