"use client";

import Link from "next/link";

import { t } from "@/i18n";
import { SEARCH_MAP_VIEW, searchHref } from "@/lib/routes";
import { chipClasses } from "@/ui";

import { useCarried } from "../inquiries/CarriedLinks";
import { withCarried } from "../inquiries/searchHrefs";

import type { SearchQuery } from "./filters";

// „Списък / Карта“ над резултатите: две връзки със същите филтри. Изборът стои в адреса —
// може да се прати, остава след презареждане и работи без JavaScript.

export function ViewSwitch({ filters }: { filters: SearchQuery }) {
  // The chosen firms and the task stay when the view changes.
  const carried = useCarried();
  const options = [
    { view: null, label: t("map.view.list") },
    { view: SEARCH_MAP_VIEW, label: t("map.view.map") },
  ] as const;
  return (
    <nav aria-label={t("map.view.label")} className="flex gap-2">
      {options.map((option) => {
        const current = (filters.view ?? null) === option.view;
        return (
          <Link
            key={option.label}
            href={withCarried(searchHref({ ...filters, view: option.view }), carried)}
            // Страницата остава, където е: сменя се само това под бутоните.
            scroll={false}
            prefetch={false}
            aria-current={current ? "true" : undefined}
            className={chipClasses(current, true, "min-w-[104px] justify-center")}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
