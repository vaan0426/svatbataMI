import { t } from "@/i18n";
import { getMapPoints } from "@/lib/api";
import { routes } from "@/lib/routes";
import { ErrorState, Skeleton } from "@/ui";

import { loadSearchLists } from "../search/lists";

import { FirmMap } from "./FirmMap";

// Разделът с картата на началната страница: точките и видовете идват от сървъра на сайта
// (пазят се около минута, общи за всички — нищо за влезлия човек).

export async function HomeMap() {
  const [{ kinds }, points] = await Promise.all([loadSearchLists(), getMapPoints()]);
  if (!points.ok) return <ErrorState retryHref={routes.home}>{t("map.failed")}</ErrorState>;
  return <FirmMap data={points.data} kinds={kinds} />;
}

export function HomeMapSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{t("states.loading")}</span>
      <Skeleton className="h-[420px] w-full rounded-panel sm:h-[640px]" />
    </div>
  );
}
