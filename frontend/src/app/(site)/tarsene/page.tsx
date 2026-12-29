import type { Metadata } from "next";

import { t } from "@/i18n";
import { parseSearchFilters } from "@/lib/routes";
import { hasVenueFilter } from "@/modules/be/search/filters";
import { SearchScreen, searchPageTitle } from "@/modules/be/search/SearchScreen";

// Търсенето на фирми. Модул: BE.

export async function generateMetadata(props: PageProps<"/tarsene">): Promise<Metadata> {
  const raw = parseSearchFilters(await props.searchParams);
  // Търсене по име, по дата, по гости и куверт, следващите страници и изгледът на картата
  // (същите фирми като списъка) не се показват в търсачките.
  const narrow = Boolean(raw.q || raw.free_on || hasVenueFilter(raw) || (raw.page ?? 1) > 1 || raw.view);
  return {
    title: await searchPageTitle(raw),
    description: t("search.metaDescription"),
    robots: narrow ? { index: false, follow: false } : undefined,
  };
}

export default async function SearchPage(props: PageProps<"/tarsene">) {
  const raw = parseSearchFilters(await props.searchParams);
  return <SearchScreen raw={raw} />;
}
