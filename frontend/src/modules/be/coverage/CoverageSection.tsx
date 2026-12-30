import { t } from "@/i18n";
import type { OwnerCoverage } from "@/lib/api/coverage";
import type { ApiResult } from "@/lib/api/core";
import { Card } from "@/ui";

import { Facts } from "../firmPage/parts";

import { CoverageForm } from "./CoverageForm";
import { coverageValues } from "./form";
import { coverageWords } from "./words";

// „Къде работите“ на „Страница на фирмата“. Когато обхватът не дойде, останалата страница си
// работи. Дали видът изобщо пътува, казва сървърът (can_choose).

export function CoverageSection({
  firm,
  writes,
  result,
  cities,
  nextTown,
}: {
  firm: number;
  writes: boolean;
  result: ApiResult<OwnerCoverage>;
  /** Градовете на сайта, както са дошли: в тях се избира. */
  cities: ReadonlyArray<{ slug: string; name: string }>;
  /** Новият град на фирмата, докато чака одобрение. */
  nextTown?: string;
}) {
  let body;
  if (!result.ok) {
    body = <p className="text-16 text-muted">{t("coverage.form.loadFailed")}</p>;
  } else if (!result.data.can_choose) {
    body = <p className="max-w-prose text-16">{t("coverage.form.fixed")}</p>;
  } else {
    const { scope, towns, own_town: own } = result.data;
    const others = cities.filter((city) => city.slug !== own.slug);
    if (!writes) {
      const names = [own.name, ...others.filter((city) => towns.includes(city.slug)).map((city) => city.name)];
      body = <Facts rows={[[t("coverage.form.legend"), coverageWords(scope, names)]]} />;
    } else if (others.length === 0) {
      // Списъкът с градовете не се е заредил: без него изборът би изтрил отметнатите.
      body = <p className="text-16 text-muted">{t("coverage.form.loadFailed")}</p>;
    } else {
      // Сменен свой град не започва формата наново: незаписаните отметки и бележката остават.
      body = <CoverageForm key={firm} firm={firm} initial={coverageValues(result.data)} ownTown={own.name} towns={others} />;
    }
  }
  const travels = result.ok && result.data.can_choose ? result.data : null;
  const lead = writes && travels;
  return (
    <section aria-labelledby="coverage-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="coverage-title" className="text-26">
          {t("coverage.form.title")}
        </h2>
        {lead ? <p className="max-w-prose text-14 text-muted">{t("coverage.form.lead")}</p> : null}
        {travels && nextTown ? (
          <p className="max-w-prose text-14 font-semibold">
            {t("coverage.form.townWaits", { city: travels.own_town.name, next: nextTown })}
          </p>
        ) : null}
      </div>
      <Card className="max-w-3xl">{body}</Card>
    </section>
  );
}
