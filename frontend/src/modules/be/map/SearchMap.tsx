import { t, tn } from "@/i18n";
import type { ApiResult } from "@/lib/api";
import type { MapData } from "@/lib/api/map";
import { formatNumber } from "@/lib/format";
import { searchHref } from "@/lib/routes";
import { ButtonLink, EmptyState, ErrorState } from "@/ui";

import type { SearchQuery } from "../search/filters";

import { FirmMap } from "./FirmMap";
import { placeAll } from "./points";

// „Карта“ в търсенето: същата карта като на началната страница, с намерените по филтрите фирми.
// Над нея — колко са, с верните числа: картата е само на България и фирма отвъд нея не се вижда.

export function SearchMap({
  filters,
  total,
  points,
}: {
  filters: SearchQuery;
  /** Колко фирми е намерило търсенето (същото число като над списъка). */
  total: number;
  /** getMapPoints със същите филтри. */
  points: ApiResult<MapData>;
}) {
  if (!points.ok) return <ErrorState retryHref={searchHref(filters)}>{t("map.failed")}</ErrorState>;
  const shown = placeAll(points.data).firms.length;
  if (shown === 0) {
    return (
      <EmptyState
        title={t("map.search.none.title")}
        action={<ButtonLink href={searchHref({ ...filters, view: null, page: 1 })}>{t("map.search.none.action")}</ButtonLink>}
      >
        {t("map.search.none.text")}
      </EmptyState>
    );
  }
  // key: ново търсене започва с нова карта — без останал приближен град или отворено балонче.
  return (
    <>
      <p className="text-16 font-bold" aria-live="polite">
        {shown < total
          ? t("map.search.partOf", { shown: formatNumber(shown), total: formatNumber(total) })
          : tn("search.total", shown)}
      </p>
      <FirmMap key={searchHref(filters)} data={points.data} search={{ town: filters.city }} />
    </>
  );
}
