import { t, tn } from "@/i18n";
import type { ApiResult } from "@/lib/api";
import type { MapData } from "@/lib/api/map";
import { getEnv } from "@/lib/env";
import { formatNumber } from "@/lib/format";
import { searchHref } from "@/lib/routes";
import { EmptyState } from "@/ui";

import { ChoiceKeepingError, ChoiceKeepingLink } from "../inquiries/SearchChoice";
import { type SearchQuery } from "../search/filters";
import { VisitingCount } from "../search/visiting";

import { FirmMap } from "./FirmMap";
import { placeAll } from "./points";

// „Карта“ в търсенето: същата карта като на началната страница, с намерените по филтрите фирми.
// Над нея — колко са, с верните числа: картата е само на България и фирма отвъд нея не се вижда.

export function SearchMap({
  filters,
  total,
  visiting = 0,
  points,
  choiceMax,
}: {
  filters: SearchQuery;
  /** Колко фирми е намерило търсенето (същото число като над списъка). */
  total: number;
  /** Колко от тях идват в търсения град отдругаде. */
  visiting?: number;
  /** getMapPoints със същите филтри. */
  points: ApiResult<MapData>;
  /** How many firms one inquiry takes; without it the bubble has no "choose" control. */
  choiceMax?: number;
}) {
  if (!points.ok) return <ChoiceKeepingError retryHref={searchHref(filters)}>{t("map.failed")}</ChoiceKeepingError>;
  const shown = placeAll(points.data).firms.length;
  const town = points.data.cities.find((city) => city.slug === filters.city)?.name;
  if (shown === 0) {
    return (
      <EmptyState
        title={t("map.search.none.title")}
        action={
          <ChoiceKeepingLink href={searchHref({ ...filters, view: null, page: 1 })}>{t("map.search.none.action")}</ChoiceKeepingLink>
        }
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
      {visiting > 0 && town ? <VisitingCount town={town} total={total} visiting={visiting} /> : null}
      <FirmMap key={searchHref(filters)} data={points.data} styleUrl={getEnv().mapStyleUrl} search={{ filters, choiceMax }} />
    </>
  );
}
