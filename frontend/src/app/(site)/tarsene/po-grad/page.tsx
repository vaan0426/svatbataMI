import type { Metadata } from "next";

import { t } from "@/i18n";
import { byTownStep, byTownTitle, readTown } from "@/modules/be/search/byTown";
import { ByTownScreen } from "@/modules/be/search/ByTownScreen";
import { loadSearchLists } from "@/modules/be/search/lists";

// Търсенето по град, после по вид фирма. Модул: BE. „Зарежда се“ идва от ../loading.tsx.

export async function generateMetadata(props: PageProps<"/tarsene/po-grad">): Promise<Metadata> {
  const town = readTown((await props.searchParams).city);
  const { cities } = await loadSearchLists();
  return { title: byTownTitle(byTownStep(town, cities)), description: t("search.metaDescription") };
}

export default async function SearchByTownPage(props: PageProps<"/tarsene/po-grad">) {
  return <ByTownScreen town={readTown((await props.searchParams).city)} />;
}
