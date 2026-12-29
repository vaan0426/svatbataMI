import type { ReactNode } from "react";

import { t } from "@/i18n";
import type { City } from "@/lib/api/types";
import { todayIso } from "@/lib/format";
import { Badge } from "@/ui";

import { SetupPanel } from "../home/SetupPanel";
import { WeddingBrief } from "../home/WeddingBrief";

// Мостра на /vizia: картата „Започнете със своята сватба“ в двете си широчини и картата, която
// на нейно място вижда влязла двойка. Данните са примерни; мострите не изпращат нищо и нямат
// връзки. Подредбата „на един ред“ иначе се вижда само в ден с двойка, а такъв още няма.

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

function Sample({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-14 font-bold">{label}</p>
        <Badge tone="warning">{t("look.setupSample.mark")}</Badge>
      </div>
      <div className={className}>{children}</div>
    </div>
  );
}

/** Дата около девет месеца напред, за да не „мине“ примерната сватба. */
const sampleDate = () => todayIso(new Date(Date.now() + 270 * 86_400_000));

export function SetupSample() {
  return (
    <div className="flex flex-col gap-6">
      <Sample label={t("look.setupSample.column")} className="max-w-[570px]">
        <SetupPanel cities={sampleCities()} sample={{ titleId: "setup-sample-column" }} />
      </Sample>
      <Sample label={t("look.setupSample.row")} className="max-w-[980px]">
        <SetupPanel cities={sampleCities()} sample={{ titleId: "setup-sample-row" }} />
      </Sample>
      <Sample label={t("look.setupSample.couple")} className="max-w-[570px]">
        <WeddingBrief
          wedding={{
            title: t("look.setupSample.names"),
            date: sampleDate(),
            city: "plovdiv",
            expected_guests: 100,
          }}
          me={{ my_role: "owner" }}
          cityName={t("look.setupSample.cities.plovdiv")}
          sample={{ titleId: "setup-sample-couple" }}
        />
      </Sample>
    </div>
  );
}
