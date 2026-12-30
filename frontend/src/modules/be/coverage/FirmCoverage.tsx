import { t } from "@/i18n";
import type { BusinessDetail } from "@/lib/api/types";

import { CoverageToggle } from "./CoverageToggle";
import { coverageWords } from "./words";

// „Къде работи фирмата“ на публичната ѝ страница. Нищо за вид, който не пътува (coverage: null),
// и за по-стар сървър. Казаното е от фирмата: сайтът не обещава, че тя ще дойде.

export function FirmCoverage({ firm, mapStyleUrl }: { firm: BusinessDetail; mapStyleUrl?: string }) {
  const coverage = firm.coverage;
  if (!coverage || coverage.towns.length === 0) return null;
  const { scope, towns } = coverage;
  const own = scope === "town";
  return (
    <section aria-labelledby="firm-coverage" className="flex flex-col gap-3">
      <h2 id="firm-coverage" className="text-21">
        {t("coverage.page.title")}
      </h2>
      <p className="max-w-prose text-16 font-semibold">{coverageWords(scope, towns.map((town) => town.name))}</p>
      {scope === "towns" ? <p className="max-w-prose text-14 text-muted">{t("coverage.page.around")}</p> : null}
      {own ? null : <p className="max-w-prose text-14 text-muted">{t("coverage.page.said")}</p>}
      {firm.is_demo ? <p className="max-w-prose text-13 text-muted">{t("coverage.page.sample")}</p> : null}
      {towns.length > 1 && mapStyleUrl ? (
        <CoverageToggle styleUrl={mapStyleUrl} towns={towns} whole={scope === "country"} />
      ) : null}
    </section>
  );
}
