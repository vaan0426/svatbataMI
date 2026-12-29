import { t } from "@/i18n";
import { getMapPoints } from "@/lib/api";
import { getEnv } from "@/lib/env";
import { routes } from "@/lib/routes";
import { ErrorState, Skeleton } from "@/ui";

import { loadSearchLists } from "../search/lists";

import { FirmMap } from "./FirmMap";

// Разделът с картата на началната страница: точките и видовете идват от сървъра на сайта
// (пазят се около минута, общи за всички — нищо за влезлия човек).

export async function HomeMap() {
  const [{ kinds }, points] = await Promise.all([loadSearchLists(), getMapPoints()]);
  if (!points.ok) return <ErrorState retryHref={routes.home}>{t("map.failed")}</ErrorState>;
  return <FirmMap data={points.data} kinds={kinds} styleUrl={getEnv().mapStyleUrl} />;
}

// Без JavaScript разделът не се дочертава и знакът за зареждане би стоял празен завинаги:
// скрива се, а на негово място стои ред с обяснение.
export function HomeMapSkeleton() {
  return (
    <>
      <div role="status" aria-live="polite" className="noscript:hidden">
        <span className="sr-only">{t("states.loading")}</span>
        <Skeleton className="h-[420px] w-full rounded-panel sm:h-[640px]" />
      </div>
      <noscript>
        <p className="rounded-panel border border-line bg-surface p-4 text-center text-14 font-semibold shadow-card sm:p-6">
          {t("map.noScriptHome")}
        </p>
      </noscript>
    </>
  );
}
