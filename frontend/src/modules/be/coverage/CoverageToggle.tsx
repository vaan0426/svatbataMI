"use client";

import { useId, useState } from "react";

import { t } from "@/i18n";
import type { CoverageTown } from "@/lib/api/types";
import { buttonClasses, Icon } from "@/ui";

import { TownsMap } from "../map/TownsMap";

// „Покажете обхвата на фирмата“: картата се прави чак след натискането (дотогава нищо не се тегли
// от доставчика ѝ), а под нея градовете са изброени и когато тя не се зареди.

export function CoverageToggle({
  styleUrl,
  towns,
  whole,
}: {
  styleUrl: string;
  /** Своят град на фирмата е първи. */
  towns: readonly CoverageTown[];
  /** Цяла България: показани са градовете на сайта, и това се казва. */
  whole: boolean;
}) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const home = towns[0]!;
  return (
    <div className="flex flex-col gap-3 noscript:hidden">
      <div>
        <button
          type="button"
          className={buttonClasses("quiet", "md", false, "cursor-pointer")}
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => setOpen((value) => !value)}
        >
          <Icon name="place" />
          {t(open ? "coverage.page.hide" : "coverage.page.show")}
        </button>
      </div>
      <div id={panel} className="flex flex-col gap-3" hidden={!open}>
        {open ? (
          <>
            <TownsMap styleUrl={styleUrl} towns={towns} home={home.slug} />
            {whole ? <p className="text-13 text-muted">{t("coverage.page.allShown")}</p> : null}
            <ul aria-label={t("coverage.page.list")} className="flex flex-wrap gap-2">
              {towns.map((town) => (
                <li key={town.slug} className="rounded-full border border-line-strong bg-surface px-4 py-2 text-14 font-semibold">
                  {town.slug === home.slug ? t("coverage.page.here", { town: town.name }) : town.name}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
