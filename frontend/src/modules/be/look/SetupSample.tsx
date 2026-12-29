import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { Badge } from "@/ui";

import { SetupPanel } from "../home/SetupPanel";

// Мостра на /vizia: картата „Започнете със своята сватба“ в двете си широчини. Градовете са
// примерни; мострата не изпраща нищо и няма връзки. Подредбата „на един ред“ иначе се вижда
// само в ден с двойка, а такъв още няма.

function sampleCities(): City[] {
  return (["sofia", "plovdiv", "varna"] as const).map((slug) => ({
    slug,
    name: t(`look.setupSample.cities.${slug}`),
    name_en: slug,
    country: "BG",
    latitude: 0,
    longitude: 0,
    business_count: 0,
  }));
}

function Sample({ id, label, className }: { id: string; label: string; className: string }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-14 font-bold">{label}</p>
        <Badge tone="warning">{t("look.setupSample.mark")}</Badge>
      </div>
      <div className={className}>
        <SetupPanel cities={sampleCities()} sample={{ titleId: id }} />
      </div>
    </div>
  );
}

export function SetupSample() {
  return (
    <div className="flex flex-col gap-6">
      <Sample id="setup-sample-column" label={t("look.setupSample.column")} className="max-w-[570px]" />
      <Sample id="setup-sample-row" label={t("look.setupSample.row")} className="max-w-[980px]" />
    </div>
  );
}
